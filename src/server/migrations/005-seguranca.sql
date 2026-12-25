-- Segurança antes da venda no thelinkpays (25/12/2026).
-- Em bancos novos, schema.sql já traz tudo. Em bancos existentes, aplicar
-- ANTES do deploy:
--   npx wrangler d1 execute db-psicologos --remote --file=src/server/migrations/005-seguranca.sql
-- O erro "duplicate column name" num ALTER significa que ele já foi
-- aplicado; a tabela usa IF NOT EXISTS.
--
-- O que muda:
--  - Pix por consultório (antes vinha de FACIN_PIX_* do Worker, igual para
--    todos). O tenant piloto `default` continua com o Pix do Worker até
--    cadastrar o próprio; os outros consultórios cadastram o deles em Ajustes.
--  - Troca de endereço registrada (só uma vez, antes do plano pago).
--  - Termo de consentimento com data e hora em que o próprio paciente
--    aceitou. Os agendamentos antigos criados pelo painel (termo_aceito=1
--    gravado sem o paciente marcar) passam a "termo pendente".
--  - Tabela de tentativas para o limite de login e de cadastro.
ALTER TABLE configuracoes ADD COLUMN pix_chave TEXT NOT NULL DEFAULT '';
ALTER TABLE configuracoes ADD COLUMN pix_nome TEXT NOT NULL DEFAULT '';
ALTER TABLE configuracoes ADD COLUMN pix_cidade TEXT NOT NULL DEFAULT '';
ALTER TABLE tenants ADD COLUMN slug_trocado_em TEXT NOT NULL DEFAULT '';
ALTER TABLE agendamentos ADD COLUMN termo_aceito_em TEXT NOT NULL DEFAULT '';
UPDATE agendamentos SET termo_aceito_em = created_at WHERE termo_aceito = 1 AND origem <> 'painel' AND termo_aceito_em = '';
UPDATE agendamentos SET termo_aceito = 0 WHERE origem = 'painel' AND termo_aceito_em = '';
CREATE TABLE IF NOT EXISTS tentativas_login (chave TEXT PRIMARY KEY, tentativas INTEGER NOT NULL DEFAULT 0, janela_inicio INTEGER NOT NULL DEFAULT 0, bloqueado_ate INTEGER NOT NULL DEFAULT 0);
