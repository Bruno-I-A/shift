-- =============================================================================
-- Financeiro da Shift.
--
-- Cada lançamento é uma entrada ou saída, em centavos. `competencia` é o mês a
-- que o valor pertence (mensalidade de dezembro paga em janeiro conta em
-- dezembro); `data` é quando o dinheiro entrou ou saiu, ou quando deve entrar,
-- se ainda é previsto. Nada é apagado: "desfazer" e excluir marcam
-- `excluido_em`, e o lançamento some das contas.
--
-- `mensagem_financeira` guarda as mensagens do WhatsApp do Bruno que pedem um
-- lançamento. A chave é o id da mensagem na Meta: se a Meta reenviar o aviso,
-- o insert não acontece de novo e nada é lançado duas vezes. O texto fica só
-- até a mensagem ser processada.
-- =============================================================================

create table crm.lancamento (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('entrada', 'saida')),
  valor_centavos bigint not null check (valor_centavos > 0 and valor_centavos <= 100000000000),
  descricao text not null check (length(descricao) between 1 and 200),
  cliente text check (cliente is null or length(cliente) between 1 and 120),
  categoria text not null default 'outros' check (length(categoria) between 1 and 60),
  recorrente boolean not null default false,
  competencia date not null check (extract(day from competencia) = 1),
  data date not null,
  situacao text not null default 'realizado' check (situacao in ('realizado', 'previsto')),
  origem text not null check (origem in ('whatsapp', 'painel', 'agente')),
  criado_por text not null check (length(criado_por) between 1 and 100),
  criado_em timestamptz not null default now(),
  excluido_em timestamptz
);
create index lancamento_competencia on crm.lancamento (competencia) where excluido_em is null;
create index lancamento_criado on crm.lancamento (criado_em desc) where excluido_em is null;

grant select, insert on crm.lancamento to shift_crm_app;
grant update (situacao, data, excluido_em) on crm.lancamento to shift_crm_app;

create table crm.mensagem_financeira (
  id text primary key check (length(id) between 1 and 200),
  texto text check (texto is null or length(texto) <= 4000),
  estado text not null default 'pendente' check (estado in ('pendente', 'processada', 'falhou')),
  recebida_em timestamptz not null default now(),
  processada_em timestamptz
);
grant select, insert on crm.mensagem_financeira to shift_crm_app;
grant update (texto, estado, processada_em) on crm.mensagem_financeira to shift_crm_app;
