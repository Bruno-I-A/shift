-- =============================================================================
-- Extrato bancário (OFX) no financeiro.
--
-- O arquivo é lido no navegador: aqui só chega o que o Bruno marcou. A
-- `banco_chave` é o hash da linha do extrato. Serve para o mesmo extrato (ou
-- dois que se sobrepõem) não lançar duas vezes. Excluir o lançamento libera a
-- linha para ser importada de novo.
-- =============================================================================

alter table crm.lancamento
  add column banco_chave text check (banco_chave is null or banco_chave ~ '^[0-9a-f]{64}$');

create unique index lancamento_banco_chave on crm.lancamento (banco_chave)
  where banco_chave is not null and excluido_em is null;

alter table crm.lancamento drop constraint lancamento_origem_check;
alter table crm.lancamento add constraint lancamento_origem_check
  check (origem in ('whatsapp', 'painel', 'agente', 'extrato'));

grant update (banco_chave) on crm.lancamento to shift_crm_app;
