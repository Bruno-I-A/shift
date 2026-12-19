# SHIFT — agentes de IA para WhatsApp

A SHIFT conecta o atendimento no WhatsApp ao CRM, à agenda, ao financeiro, às tarefas e às planilhas da empresa. A equipe define as regras e assume as exceções. Sites são uma solução complementar.

## Páginas

- index.html demonstra o agente no WhatsApp com quatro exemplos locais e apresenta os sete projetos. Sem JavaScript, o exemplo imobiliário fica visível por inteiro.
- solucoes.html detalha as integrações e os limites do agente.
- segmentos.html traz exemplos de imobiliária, clínica e lanchonete.
- processo.html descreve diagnóstico, piloto e operação contínua.
- cases.html, sites.html e contato.html reúnem o portfólio, o serviço complementar e os contatos.
- diagnostico.html mantém as quatro perguntas adaptativas e o consentimento antes de qualquer envio ao CRM.
- privacidade.html, termos.html e 404.html completam as onze rotas.

## Desenvolvimento

```bash
npm ci
npm run build
npm run dev
node scripts/check.mjs
```

`npm run build` compila o Tailwind e gera `dist/`. A configuração de hospedagem publica essa pasta.

Depois do build, `npm run test:journey` percorre as onze páginas em Chromium e testa o diagnóstico com um CRM simulado. Use `npx playwright-core install chromium` ou indique um Chrome instalado em `CHROMIUM_PATH`. O teste não envia leads nem abre o WhatsApp.

Na triagem, “Ainda não medimos” deixa tanto o tempo quanto a prioridade a confirmar. Não se presume um número mínimo de horas para esse caso.

## Identidade e acessibilidade

- Paleta aprovada em 19/12/2026: preto `#191918`, branco `#FFFFFF` e âmbar `#FFB21E`. Ela substitui o Linho no site.
- O âmbar (`--action`) fica só em botões de ação. O verde fica só na conversa simulada.
- A classe `.light` inverte as variáveis para seções de fundo branco.
- Onça contínua junto ao nome SHIFT; assinatura estática, com versões para o site e favicon.
- `assets/brand-linho.css` centraliza os tokens e as superfícies da nova identidade.
- Fontes locais Geist, Geist Mono e Cormorant Garamond.
- Conteúdo acessível sem JavaScript e sem depender das animações de entrada.
- `prefers-reduced-motion` e o botão “Pausar movimento” são respeitados.
- Menu móvel usa foco controlado, `Escape`, `inert` e alvos de toque.
- A arte principal é recomposta para telas estreitas em vez de simplesmente desaparecer.

## Diagnóstico e dados

A terceira pergunta depende da área escolhida. O tempo é o esforço semanal declarado pela equipe multiplicado por quatro, sem promessa de economia. A triagem soma tempo (1–4), forma de controle (1–4), prazo (0–3) e equipe (0–3): abaixo de 6 é exploratória; de 6 a 8, relevante; a partir de 9, alta. A prioridade é enviada em respostas, não no campo histórico de maturidade.

O diagnóstico mantém as respostas no navegador. Nome, empresa e WhatsApp são opcionais. O `CRM_ENDPOINT` já está configurado para `https://crm.shiftsys.com.br/api/leads`; nenhum POST é feito sem consentimento explícito. O resultado e o WhatsApp funcionam mesmo quando o CRM não existe ou falha.

Nunca coloque segredo, token ou chave no endpoint ou no JavaScript do site: todo código enviado ao navegador é público.

## Contatos publicados

- WhatsApp: `+55 54 98418-4808`
- Instagram: `@shift.grupo`
- E-mail: `hello@shift.systems`

O e-mail e o domínio devem ser confirmados antes de eventual troca para `contato@shiftsys.com.br`.
