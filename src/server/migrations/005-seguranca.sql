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
--  - Link do termo com chave própria (`termo_chave`, só o painel mostra) e
--    a origem do aceite (`termo_origem`): quem agenda com o telefone de outra
--    pessoa recebe o código, mas não aceita o termo no lugar dela.
--  - Crédito de pacote lembra de qual pacote saiu (`credito_pacote_id`):
--    o cancelamento devolve a ele, não ao pacote mais recente.
--  - Tabela de tentativas para o limite de login, de cadastro e das rotas
--    públicas.
--  - Consultório antigo (criado pelo setup de PIN, antes do cadastro) que
--    tem owner_auth ou conta mas não tem linha em `tenants` ganha a linha:
--    assim nenhum cadastro novo nem troca de endereço toma o endereço dele,
--    e as rotas públicas continuam achando o consultório.
ALTER TABLE configuracoes ADD COLUMN pix_chave TEXT NOT NULL DEFAULT '';
ALTER TABLE configuracoes ADD COLUMN pix_nome TEXT NOT NULL DEFAULT '';
ALTER TABLE configuracoes ADD COLUMN pix_cidade TEXT NOT NULL DEFAULT '';
ALTER TABLE tenants ADD COLUMN slug_trocado_em TEXT NOT NULL DEFAULT '';
ALTER TABLE agendamentos ADD COLUMN termo_aceito_em TEXT NOT NULL DEFAULT '';
UPDATE agendamentos SET termo_aceito_em = created_at WHERE termo_aceito = 1 AND origem <> 'painel' AND termo_aceito_em = '';
UPDATE agendamentos SET termo_aceito = 0 WHERE origem = 'painel' AND termo_aceito_em = '';
ALTER TABLE agendamentos ADD COLUMN termo_origem TEXT NOT NULL DEFAULT '';
ALTER TABLE agendamentos ADD COLUMN termo_chave TEXT NOT NULL DEFAULT '';
UPDATE agendamentos SET termo_origem = 'agenda_publica' WHERE termo_aceito = 1 AND termo_origem = '';
UPDATE agendamentos SET termo_chave = lower(hex(randomblob(16))) WHERE termo_chave = '';
ALTER TABLE agendamentos ADD COLUMN credito_pacote_id INTEGER NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS tentativas_login (chave TEXT PRIMARY KEY, tentativas INTEGER NOT NULL DEFAULT 0, janela_inicio INTEGER NOT NULL DEFAULT 0, bloqueado_ate INTEGER NOT NULL DEFAULT 0);
INSERT OR IGNORE INTO tenants (tenant_id, nome, whatsapp) SELECT tenant_id, '', '' FROM owner_auth WHERE tenant_id <> 'default' AND tenant_id NOT IN (SELECT tenant_id FROM tenants);
INSERT OR IGNORE INTO tenants (tenant_id, nome, whatsapp) SELECT DISTINCT tenant_id, '', '' FROM tenant_contas WHERE tenant_id <> 'default' AND tenant_id NOT IN (SELECT tenant_id FROM tenants);
