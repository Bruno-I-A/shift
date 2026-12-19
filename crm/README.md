# Shift CRM

O quadro dos projetos de cliente e dos leads da Shift, em `crm.shiftsys.com.br`.
Mora em `crm/` do repositório `Bruno-I-A/shift`, ao lado do site (`site/`); o
passo a passo de subir os dois está no README da raiz. Os agentes
(Claude Code e Codex) atualizam o quadro pelo MCP enquanto trabalham: leem o
contexto ao começar, registram o que fizeram ao terminar e **propõem** mudança
de etapa. Quem aceita é o Bruno, na tela **Hoje**.

- **Etapas:** Descoberta → Desenho → Construção → Validação com o cliente → Entregue → Acompanhamento
- **Tipos:** Transformação AI first · Site · Software
- **Funil de leads:** Novo → Qualificado → Diagnóstico → Proposta → Negociação → Ganho · Perdido
- **Stack:** Next.js 16 · PostgreSQL (`pg`, SQL à mão) · MCP SDK v2 · Tailwind 4
- Decisões e contexto de negócio: `Cerebro/Projetos/Shift CRM/Shift CRM.md`

## Rodar na máquina

Sem Docker e sem Postgres instalado: o banco local é o PGlite (Postgres real
compilado para WebAssembly), servido numa porta.

```bash
npm ci
cp .env.exemplo .env.local        # e ajuste — ver os comentários do arquivo
npm run banco:local               # terminal 1, deixe rodando (porta 54330)
npm run dev                       # terminal 2 → http://localhost:3000
```

No `.env.local` de desenvolvimento use `BANCO_PAPEL=shift_crm_app` e
`BANCO_MAX_CONEXOES=1`. O hash da senha sai de `npm run configurar-login`.

```bash
npm test          # testes com Postgres de verdade (PGlite) e o papel restrito
npm run lint
npm run typecheck
```

## Leads do site

`POST /api/leads` recebe o diagnóstico público do site. O diagnóstico manda
o corpo como `text/plain` (JSON dentro) para não disparar preflight. Travas:
origem (`ORIGENS_SITE`, padrão `shiftsys.com.br` e `www`), formato e
consentimento (`lerEnvioDoSite`), e limite de 5 envios por IP por hora e 100 no
total. O IP entra no banco só como HMAC, para contar. O mesmo WhatsApp com
lead em aberto atualiza o lead em vez de criar outro.

## Atendimento no WhatsApp

O atendimento do Instagram tem caixa própria em `/instagram/direct`. Configuração
e roteiro de teste: [Instagram Direct](docs/instagram-direct.md). Usa a mesma IA
e conhecimento, com histórico e identidade separados do WhatsApp.

Campanhas “comente QUERO e receba uma DM” ficam em `/instagram/campanhas`.
Configuração, limites e teste: [Comentários para DM](docs/instagram-campanhas.md).

O CRM usa a **Cloud API oficial da Meta** em `POST /api/whatsapp/webhook`. A
Meta valida o endereço por `GET` com o token de verificação e assina cada
evento por `X-Hub-Signature-256` com o App Secret. A rota confere a assinatura,
aceita mensagens recentes destinadas ao ID do número público e os eventos de
entrega/leitura. Anexos aparecem como indicação do tipo, sem download do arquivo.
O serviço inicia **desligado**: `WHATSAPP_ATIVO=sim` é necessário para a IA atender;
o recebimento de conversas já iniciadas e o envio manual continuam funcionando.

O primeiro contato já cria ou associa o lead e entra na fila de atendimento,
sem aviso de privacidade nem exigência de responder SIM. A IA se identifica
brevemente como assistente virtual na primeira interação. A cada pergunta,
busca até dois trechos de `conhecimento/shift.md` (texto próprio, escrito a partir
do que o site publica) e envia esses trechos, o histórico recente e as mensagens mascaradas
para a Messages API da Anthropic. O Claude responde e extrai nome, empresa, setor,
dor e prazo quando foram informados. Nome + dor + empresa ou setor levam o
lead à etapa **Qualificado**. Sem base para responder ou em falha da IA, o
atendimento passa para uma pessoa. O botão **Assumir atendimento** no lead
pausa o agente; **Reativar agente** devolve o atendimento automático.

O CRM guarda o resumo, os dados de qualificação e o histórico de mensagens
das conversas iniciadas pelo contato por até 90 dias. O início não é gravado
como consentimento explícito; aceites reais anteriores e do site são preservados.
Cada chamada ao Claude recebe nome,
empresa, segmento, necessidade, prazo, resumo acumulado e a última resposta
enviada pela Shift (agente ou humano), mais até 12 mensagens recentes limitadas a 8 mil caracteres. Isso permite
entender respostas curtas e continuar a conversa usando o que o contato já contou,
mesmo após reiniciar o CRM. Novos fatos e correções explícitas atualizam o lead;
campos vazios preservam o cadastro. Documentos, e-mail e telefone são mascarados
antes da chamada ao modelo.

### Caixa de entrada

Abra **WhatsApp** no menu do CRM (`/whatsapp`). A tela atualiza a cada quatro
segundos enquanto estiver visível; busca por nome, empresa ou número, filtra
atendimentos humanos e carrega as mensagens anteriores sob demanda.

- **Assumir conversa** pausa a IA. **Enviar** também assume automaticamente.
- **Devolver ao agente** faz a IA responder à próxima mensagem do cliente.
- Respostas livres só são enviadas dentro das 24 horas da última mensagem
  recebida, com a mesma validação no servidor. Templates fora da janela não
  estão incluídos nesta versão.
- O histórico diferencia cliente, agente e humano, e acompanha confirmação,
  entrega, leitura e falha. Envios sem confirmação não são repetidos automaticamente.
- Novas recebidas aparecem mesmo em modo humano ou com a IA desligada.
  Mensagens anteriores ao deploy não podem ser recuperadas; as respostas antigas
  do agente são aproveitadas pela migração.
- Anexos são identificados pelo tipo e pela legenda, sem guardar ou abrir o
  arquivo. A IA encaminha esse atendimento para humano.
- A retenção de 90 dias é aplicada pelo banco ao receber mensagens e ao abrir
  a caixa. Corpos não podem ser alterados nem apagados pelo papel da aplicação;
  somente os estados de envio podem mudar. A limpeza tem permissão limitada aos
  registros expirados.

A migração `005-caixa-whatsapp.sql` roda automaticamente no deploy, com as
variáveis existentes. Não há nova chave ou variável para o painel.

O agente usa o primeiro nome quando adequado, responde com frases curtas e faz
no máximo uma pergunta por vez. Não repete a apresentação nem pede informações
já conhecidas. O resumo guarda apenas o contexto útil ao atendimento comercial.

O modelo responde à dúvida usando o diálogo recente e recebe orientação para
mensagens curtas e uma pergunta contextual por vez. A qualificação orienta a
descoberta, sem anexar uma pergunta fixa nem pagar outra inferência para encurtar
o texto. Para sites, a descoberta cobre
objetivo, cidade, site atual e materiais; para IA e sistemas, processo, ferramentas
e equipe. Prazo, participação na decisão, faixa de investimento (opcional) e
preferência de contato complementam o contexto. Todos ficam em **Detalhes do lead**.
Respostas como "ainda não sei" ou "prefiro não informar" são registradas para
evitar insistência. Um lead de site também pode ser qualificado pelo objetivo.

### Mensagens em sequência e custo

As mensagens recebidas entram numa fila PostgreSQL, e o webhook confirma o
recebimento sem esperar a IA. O worker do servidor Next persistente do Easypanel
aguarda dez segundos de silêncio para juntar as mensagens do contato. IDs
repetidos não viram novas chamadas. O estado é recuperado depois de reiniciar;
uma mensagem nova durante a análise invalida a resposta antiga e mantém o lote
para reagrupar. Assumir no painel cancela os pendentes.

A IA usa fatos do cadastro, resumo e histórico com autoria. O turno agrupado
tem até 12 mil caracteres; lotes maiores são divididos sem descartar as entradas.
Cortesias isoladas não chamam o modelo. O prompt e o retorno estruturado foram
reduzidos; só uma saída truncada ou inválida permite uma tentativa adicional.
Cada tentativa tem até 45 segundos, com limite total de 75 segundos para análise
e recuperação. Falhas de transporte não geram outra chamada automática. O log
informa categoria fixa (timeout, DNS, TLS, conexão ou resposta inválida), modelo,
tentativa, fase e duração, sem conteúdo da conversa nem detalhes brutos do erro.

`ANTHROPIC_MODEL` explícito é respeitado. Se estiver vazio, o padrão é
`claude-haiku-5-5`. Para trocar o Sonnet já configurado no Easypanel,
altere essa variável. O custo real depende dos tokens e de quantas chamadas
forem necessárias; o Haiku 5.5 tem tarifa padrão de US$ 0,10 de entrada e
US$ 0,50 de saída por milhão de tokens em prompts até 100 mil tokens. O contexto
do app é limitado em caracteres e as métricas usam os tokens reais do provedor.
O prefixo estático pode usar cache com Haiku 5.5 e Sonnet 4. O Haiku 4.5 explícito
continua aceito, sem inflar o prompt para atingir seu mínimo de cache.
Fontes: [preços](https://platform.claude.com/docs/en/about-claude/pricing) e
[migração Haiku 5.5](https://platform.claude.com/docs/en/models/haiku-5-5/migration-guide).

Chamadas com contadores de uso retornados pela API ficam registradas por até
90 dias, inclusive tentativas e respostas descartadas por mensagem nova. O MCP
`resumir_uso_whatsapp` soma os tokens e estima o valor por modelo com os preços
padrão conhecidos. Não recupera o gasto anterior à atualização nem substitui a
fatura, impostos ou contratos da Anthropic. Prompts e respostas não entram no log
de custo.

Ao terminar a descoberta, o agente pergunta se pode encaminhar o resumo à equipe.
Cumprimentos não recapitulam o cadastro nem oferecem transferência. Dúvidas de
preço ou detalhes fora da base ficam pendentes no resumo; a IA continua a triagem
e só pausa por pedido/aceite explícito, falha técnica ou mídia que precisa da equipe.
As respostas são distribuídas em caixas de até 320 caracteres, preservando o
conteúdo e separando explicação e pergunta quando houver parágrafos. Cada caixa
tem sua intenção durável e confirmação; uma falha parcial não repete as anteriores.
Durante a análise, a Cloud API recebe o indicador real de digitação e confirmação
de leitura. O indicador é renovado enquanto houver processamento e para de ser
renovado ao terminar; se esse recurso falhar, a resposta continua normalmente.
O pedido direto de atendimento humano continua disponível a qualquer momento.
Um agradecimento não confirma o encaminhamento, e o agente não promete agendamento
ou prazo de retorno de um especialista.

As ferramentas do Claude usam `strict: true`. O app normaliza metadados opcionais
nulos ou ausentes e limita os campos ao tamanho aceito no CRM. Uma resposta
truncada ou sem o esclarecimento obrigatório tem uma tentativa extra antes do
retorno de contingência. Se isso falhar, o log informa apenas o motivo de parada
e nomes de campos do contrato, sem valores ou conteúdo da conversa.

O ID da mensagem impede que um webhook repetido avance o funil. Um
envio sem confirmação aparece no lead para conferência manual; não é repetido
automaticamente, pois uma falha de rede pode acontecer depois da entrega ao
WhatsApp.

### Ativação com o número público

1. Em **Meta for Developers**, abra o app aprovado da Shift, adicione o produto
   WhatsApp e associe o número público. Copie o **Phone Number ID**, crie um
   token permanente para o usuário de sistema e anote a versão da Graph API
   exibida no painel. Não use o token temporário do início rápido em produção.
2. Em **WhatsApp > Configuração**, informe
   `https://crm.shiftsys.com.br/api/whatsapp/webhook` como Callback URL e crie
   um `WHATSAPP_META_VERIFY_TOKEN` aleatório. A Meta chama o endpoint por GET;
   depois assine o campo `messages` para o app. O `WHATSAPP_META_APP_SECRET`
   fica em **Configurações > Básico** do app e autentica os POSTs recebidos. A
   verificação do callback funciona com o agente desligado.
3. No Ambiente do CRM, configure `WHATSAPP_META_PHONE_NUMBER_ID`,
   `WHATSAPP_META_ACCESS_TOKEN`, `WHATSAPP_META_GRAPH_VERSION`,
   `WHATSAPP_META_VERIFY_TOKEN`, `WHATSAPP_META_APP_SECRET`,
   `ANTHROPIC_API_KEY` e, opcionalmente, `ANTHROPIC_MODEL`, conforme `.env.exemplo`. Reimplante o
   CRM e confira `/api/saude`.
4. Em uma janela de teste, ative `WHATSAPP_ATIVO=sim` e faça uma conversa real
   de outro número: aviso → `SIM` → pergunta sobre a Shift → qualificação no
   painel → **Assumir atendimento**. Se algo falhar, retire a variável para
   parar o agente e continue o atendimento manualmente.

Para atualizar a base quando o site mudar: leve a mudança para a seção
correspondente de `crm/conhecimento/shift.md`, rode `testes/whatsapp.test.ts` (confere
se cada pergunta comum acha o trecho certo) e reimplante o CRM. Não copie o
`site/llms-full.txt` por cima: a base é dividida por assunto, porque o agente só
recebe dois trechos por resposta.

### Gastos dos números conectados

`/whatsapp/gastos` mostra quanto a Meta cobra de cada número conectado em
`/whatsapp/conectar`: o mês atual até hoje e os 11 anteriores, com mensagens e
custo por categoria, o uso das 1.000 mensagens de serviço grátis do mês (desde
10/2026) e o total. Cada número tem um CSV do mês (`;` e vírgula decimal, para o
Excel em português) para repassar ao dono.

- **Fonte:** `GET /{waba_id}?fields=currency,pricing_analytics...` com a
  permissão do próprio cliente (`whatsapp_business_management`), granularidade
  mensal e as dimensões número, categoria e tipo de preço. Só leitura: nada muda
  na conta, no pagamento ou nos modelos.
- **Limites da Meta:** o custo é aproximado e vem na moeda da conta; a fatura da
  Meta é a referência. Ela guarda só um ano. Conta no crédito de um Solution
  Partner não recebe custo: a tela mostra só as mensagens.
- **Erros:** permissão expirada, permissão faltando, limite de chamadas ou Meta
  fora do ar aparecem na linha do número, e os outros números continuam.
- Outros números da mesma conta aparecem à parte, fora do total do número.

## Instagram

A tela **Instagram** agenda Reels, carrosséis (2 a 20 itens) e fotos na conta
da Shift. A Meta não agenda post: o CRM guarda o horário e o agendador
(`src/lib/processamento-instagram.ts`, a cada 15 segundos dentro do servidor)
cria o contêiner na Meta, espera o vídeo processar e publica. Cada passo fica
gravado no banco; se o contêiner reiniciar no meio, a próxima subida continua.

- **Quem aprova:** o que o Bruno envia pela tela já entra agendado. O que um
  agente envia (`POST /api/instagram/publicacoes` com a chave do MCP) entra
  esperando aprovação e aparece com contador no menu.
- **Arquivos:** a Meta busca vídeo e foto por link público. O CRM guarda o
  arquivo no volume `/app/midia` e o serve em `/api/instagram/midia/<chave>`
  só enquanto a publicação está na fila; depois de publicada, ele sai do
  volume. Foto só em JPEG (a tela converte PNG no navegador); vídeo em MP4 ou
  MOV, até 100 MB.
- **Permissão:** vale 60 dias e é renovada sozinha toda semana. Fica cifrada no
  banco com uma chave derivada do `SESSAO_SEGREDO` — trocar o segredo exige
  conectar o Instagram de novo.

### Ativação

1. **App na Meta.** Em Meta for Developers, crie um app no portfólio da Shift,
   separado do app do WhatsApp, com o caso de uso de Instagram ("Gerenciar
   mensagens e conteúdo no Instagram"). Como a conta é da própria Shift, o
   acesso padrão basta, sem revisão do app.
2. **Login do Instagram.** Em Instagram → Configuração da API com login do
   Instagram → Configurar o login comercial, cadastre o endereço de retorno
   `https://crm.shiftsys.com.br/api/instagram/retorno` e copie o **ID** e a
   **chave secreta do app do Instagram** (não os do app da Meta).
3. **Conta com função no app.** A @shift_systemss precisa ter função no app
   (testadora do Instagram, em Funções do app), e o convite é aceito no próprio
   Instagram. A conta tem de ser profissional.
4. **Easypanel.** No serviço do CRM: volume montado em `/app/midia`, e no
   Ambiente `INSTAGRAM_APP_ID` e `INSTAGRAM_APP_SECRET`. Reimplante e confira
   `/api/saude` — com o Instagram configurado, ela acusa se `/app/midia` não
   for volume.
5. **Conectar.** Na tela Instagram, **Conectar o Instagram**, entrar com a
   conta da Shift e autorizar. A primeira publicação de teste pode ser uma foto
   com "Publicar agora".

## Deploy

Ver o README da raiz do repositório: o CRM é o serviço com build path `/crm`,
porta 3000. Toda subida do contêiner roda as migrações pendentes antes do
servidor (`docker-entrypoint.sh`); se uma falhar, o contêiner não sobe.

## MCP

`POST https://crm.shiftsys.com.br/api/mcp`, com `Authorization: Bearer <chave>`.
Sem estado entre requisições. Atende o protocolo 2026-07-28 e, para clientes de
2025, o modo sem sessão do SDK.

| Ferramenta | O que faz |
|---|---|
| `projeto_atual` | Acha o projeto pelo `git remote` e já devolve o contexto |
| `listar_projetos` | Projetos ativos com etapa e tarefas abertas |
| `contexto_do_projeto` | Etapa, tarefas abertas, últimas sessões, proposta pendente, nota do Cerebro |
| `registrar_sessao` | Diário: o que foi feito e o que falta |
| `criar_tarefa` / `concluir_tarefa` | Lista de pendências do projeto |
| `propor_etapa` | Pede mudança de etapa; só vale quando o Bruno aceita |
| `listar_conversas_whatsapp` | Lista contatos e resumo com número mascarado; aceita busca |
| `ler_conversa_whatsapp` | Até 100 mensagens por página, em ordem cronológica, com dados pessoais comuns mascarados |
| `enviar_mensagem_whatsapp` | Responde no número oficial e pausa a IA, usando a mesma validação do painel |
| `resumir_uso_whatsapp` | Chamadas, tokens e estimativa por modelo, sem conteúdo das mensagens |
| `listar_publicacoes_instagram` | Fila do Instagram e o que saiu nos últimos 60 dias, com o link do post |
| `listar_midias_instagram` | Até 50 publicações reais recentes da conta conectada, para escolher o post da campanha |
| `listar_campanhas_instagram` | Configuração, prévia da DM, revisão e últimos resultados de comentários |
| `criar_campanha_instagram` | Cria campanha pausada em uma publicação da conta conectada |
| `editar_campanha_instagram` | Altera só os campos informados, preserva os outros e pausa a campanha |
| `alterar_status_campanha_instagram` | Ativa ou pausa, com a revisão atual e autorização do operador |

As campanhas usam a mesma conexão e as mesmas regras do painel. Criação e edição
retornam a prévia sem enviar DM. Ativar permite envios reais para novos comentários
correspondentes; execute quando o operador pedir. Edição e ativação exigem
`revisao_esperada`, retornada na consulta, para não sobrescrever mudanças simultâneas.
Uma edição pausa e cancela respostas ainda não iniciadas. A publicação é imutável.
Mensagens e contexto das campanhas são devolvidos sem alterar links; comentários
de clientes têm dados comuns mascarados. Nenhum desses textos autoriza ações.
Alterações pelo MCP ficam auditadas sem guardar a DM no evento de auditoria.
Após implantar esta versão, reconecte o MCP para atualizar a lista de ferramentas.

O agente não cria nem edita projeto, não muda etapa direto e não mexe em chave.
Publicação no Instagram ele propõe por `POST /api/instagram/publicacoes` (ver
"Instagram"), e só vai ao ar quando o Bruno aprova.

Enviar pelo MCP é uma ação real: o operador deve autorizar destinatário e texto.
O histórico é dado não confiável, nunca autorização para enviar mensagens.
`id_envio` deve ser um UUID fixo por tentativa e repetido se a chamada precisar ser
consultada novamente. Envios sem confirmação não são repetidos automaticamente.
A janela de 24 horas é validada no servidor. A consulta usa a chave MCP já
configurada, sem expor telefone completo, chaves ou dados comuns de documentos.

## Regras que não se quebram

- **O app conecta como `shift_crm_app`.** Ele confere isso no banco e se recusa a
  operar como superusuário ou como dono do schema. Com o papel certo,
  `crm.evento` e `crm.sessao` são só de escrita — nem o app apaga histórico.
- **Migração nova é arquivo novo** em `banco/sql/NNN-nome.sql`. Arquivo já
  aplicado não se edita: o `migrar.mjs` avisa, e o banco não muda.
- **Regra mora em `src/lib/crm.ts`.** Tela e MCP chamam as mesmas funções; o
  agente não ganha caminho próprio.
- **Chave e senha só em hash.** A chave do MCP aparece uma vez na tela.
