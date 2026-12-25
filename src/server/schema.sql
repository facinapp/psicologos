-- Schema do piloto consultório (facin.app) — Hono + D1.
--
-- Domínio (da base OpenPsychologist, Apache-2.0, adaptado): agenda de
-- sessões 1:1 (capacidade 1) com lista de espera, pacotes de sessões
-- (créditos), assinaturas (ilimitado ou N sessões/mês), psicólogos com CRP,
-- pacientes com prontuário e evolução de sessões, produtos. Um agendamento
-- reserva UMA sessão (tipo) num horário, com um psicólogo.
--
-- Todo tenant (consultório) vive no mesmo D1 do produto; TODA tabela carrega
-- tenant_id e TODA query filtra por ele. Ver lib/tenancy.ts.
--
-- Status do agendamento:
--   agendado -> confirmado -> concluido
--   agendado -> lista_espera -> agendado (vaga abriu, promoção automática)
--   agendado/confirmado/lista_espera -> cancelado
-- Concluir exige forma de pagamento e trava a comissão do psicólogo.
CREATE TABLE IF NOT EXISTS _meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS tenants (
  tenant_id TEXT PRIMARY KEY,
  nome TEXT NOT NULL DEFAULT '',
  whatsapp TEXT NOT NULL DEFAULT '',
  -- Troca de endereço: uma vez só, antes do plano pago.
  slug_trocado_em TEXT NOT NULL DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS tenant_contas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  nome TEXT NOT NULL DEFAULT '',
  senha_hash TEXT NOT NULL DEFAULT '',
  google_sub TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_tenant_contas_tenant ON tenant_contas(tenant_id);
CREATE INDEX IF NOT EXISTS idx_tenant_contas_google ON tenant_contas(google_sub);
CREATE TABLE IF NOT EXISTS owner_auth (
  tenant_id TEXT PRIMARY KEY,
  pin_hash TEXT NOT NULL,
  jwt_secret TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS configuracoes (
  tenant_id TEXT PRIMARY KEY,
  nome TEXT NOT NULL DEFAULT '',
  whatsapp TEXT NOT NULL DEFAULT '',
  endereco TEXT NOT NULL DEFAULT '',
  antecedencia_minima_min INTEGER NOT NULL DEFAULT 60,
  intervalo_min INTEGER NOT NULL DEFAULT 30,
  horarios TEXT NOT NULL DEFAULT '{}',
  lembrete_janelas TEXT NOT NULL DEFAULT '[1440,120]',
  retorno_dias INTEGER NOT NULL DEFAULT 30,
  sinal_tipo TEXT NOT NULL DEFAULT 'nenhum',
  sinal_valor REAL NOT NULL DEFAULT 0,
  assinatura_nome TEXT NOT NULL DEFAULT '',
  assinatura_preco REAL NOT NULL DEFAULT 0,
  assinatura_sessoes_mes INTEGER NOT NULL DEFAULT 0,
  assinatura_ativo INTEGER NOT NULL DEFAULT 0,
  -- Pix do próprio consultório (sem chave, a agenda não mostra Pix).
  pix_chave TEXT NOT NULL DEFAULT '',
  pix_nome TEXT NOT NULL DEFAULT '',
  pix_cidade TEXT NOT NULL DEFAULT '',
  updated_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_configuracoes_tenant ON configuracoes(tenant_id);
CREATE TABLE IF NOT EXISTS psicologos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL DEFAULT 'default',
  name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT '#12663D',
  comissao_percent REAL NOT NULL DEFAULT 0,
  crp TEXT NOT NULL DEFAULT '',
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_psicologos_tenant ON psicologos(tenant_id);
CREATE TABLE IF NOT EXISTS folgas_psicologo (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL DEFAULT 'default',
  psicologo_id INTEGER NOT NULL REFERENCES psicologos(id) ON DELETE CASCADE,
  dia_semana INTEGER NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_folgas_tenant_psicologo ON folgas_psicologo(tenant_id, psicologo_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_folgas_unica ON folgas_psicologo(tenant_id, psicologo_id, dia_semana);
CREATE TABLE IF NOT EXISTS sessoes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL DEFAULT 'default',
  name TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  duration INTEGER NOT NULL DEFAULT 60,
  price REAL NOT NULL DEFAULT 0,
  capacidade INTEGER NOT NULL DEFAULT 1, -- atendimento 1:1
  color TEXT NOT NULL DEFAULT '#12663D',
  category TEXT NOT NULL DEFAULT 'sessao',
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_sessoes_tenant ON sessoes(tenant_id);
CREATE TABLE IF NOT EXISTS pacientes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL DEFAULT 'default',
  name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  nao_receber_whatsapp INTEGER NOT NULL DEFAULT 0,
  assinante INTEGER NOT NULL DEFAULT 0,
  assinatura_desde TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_pacientes_tenant ON pacientes(tenant_id);
CREATE INDEX IF NOT EXISTS idx_pacientes_tenant_phone ON pacientes(tenant_id, phone);
CREATE TABLE IF NOT EXISTS produtos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL DEFAULT 'default',
  name TEXT NOT NULL DEFAULT '',
  brand TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT '',
  price REAL NOT NULL DEFAULT 0,
  cost REAL NOT NULL DEFAULT 0,
  stock INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_produtos_tenant ON produtos(tenant_id);
CREATE TABLE IF NOT EXISTS pacotes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL DEFAULT 'default',
  nome TEXT NOT NULL DEFAULT '',
  sessoes_inclusas INTEGER NOT NULL DEFAULT 0,
  preco REAL NOT NULL DEFAULT 0,
  validade_dias INTEGER NOT NULL DEFAULT 30,
  ativo INTEGER NOT NULL DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_pacotes_tenant ON pacotes(tenant_id);
CREATE TABLE IF NOT EXISTS pacotes_pacientes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL DEFAULT 'default',
  paciente_id INTEGER NOT NULL REFERENCES pacientes(id) ON DELETE CASCADE,
  pacote_id INTEGER NOT NULL REFERENCES pacotes(id) ON DELETE CASCADE,
  creditos_restantes INTEGER NOT NULL DEFAULT 0,
  comprado_em TEXT NOT NULL DEFAULT (date('now')),
  valido_ate TEXT NOT NULL DEFAULT '',
  forma_pagamento TEXT NOT NULL DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_pacotes_pacientes_tenant ON pacotes_pacientes(tenant_id, paciente_id);
CREATE TABLE IF NOT EXISTS assinaturas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL DEFAULT 'default',
  paciente_id INTEGER NOT NULL REFERENCES pacientes(id) ON DELETE CASCADE,
  sessoes_mes INTEGER NOT NULL DEFAULT 0,
  preco_mensal REAL NOT NULL DEFAULT 0,
  inicio TEXT NOT NULL DEFAULT (date('now')),
  ativa INTEGER NOT NULL DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_assinaturas_tenant ON assinaturas(tenant_id, paciente_id);
CREATE TABLE IF NOT EXISTS assinatura_pagamentos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL DEFAULT 'default',
  paciente_id INTEGER NOT NULL REFERENCES pacientes(id) ON DELETE CASCADE,
  mes TEXT NOT NULL DEFAULT '',
  valor REAL NOT NULL DEFAULT 0,
  forma_pagamento TEXT NOT NULL DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_assinatura_pagamentos_tenant ON assinatura_pagamentos(tenant_id, paciente_id);
CREATE TABLE IF NOT EXISTS agendamentos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL DEFAULT 'default',
  identifier TEXT NOT NULL DEFAULT '',
  paciente_id INTEGER NOT NULL DEFAULT 0,
  sessao_id INTEGER NOT NULL DEFAULT 0,
  psicologo_id INTEGER NOT NULL DEFAULT 0,
  scheduled_date TEXT NOT NULL DEFAULT '',
  start_time TEXT NOT NULL DEFAULT '',
  end_time TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'agendado',
  origem TEXT NOT NULL DEFAULT 'agendamento_publico',
  observacoes TEXT NOT NULL DEFAULT '',
  termo_aceito INTEGER NOT NULL DEFAULT 0,
  -- Quando o próprio paciente marcou o termo (vazio = ainda não aceitou).
  termo_aceito_em TEXT NOT NULL DEFAULT '',
  -- Como o termo foi aceito: 'agenda_publica' (marcado por quem agendou,
  -- telefone não confirmado) ou 'link_do_consultorio' (pelo link com a chave).
  termo_origem TEXT NOT NULL DEFAULT '',
  -- Segredo do link do termo: só o painel mostra; quem agenda não recebe.
  termo_chave TEXT NOT NULL DEFAULT '',
  total REAL NOT NULL DEFAULT 0,
  forma_pagamento TEXT DEFAULT '',
  comissao_valor REAL NOT NULL DEFAULT 0,
  credito_origem TEXT NOT NULL DEFAULT 'avulso',
  -- De qual pacote saiu o crédito (o cancelamento devolve a ele).
  credito_pacote_id INTEGER NOT NULL DEFAULT 0,
  sinal_valor REAL NOT NULL DEFAULT 0,
  sinal_status TEXT NOT NULL DEFAULT '',
  sinal_pix TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_agendamentos_tenant ON agendamentos(tenant_id);
CREATE INDEX IF NOT EXISTS idx_agendamentos_tenant_date ON agendamentos(tenant_id, scheduled_date);
CREATE UNIQUE INDEX IF NOT EXISTS idx_agendamentos_tenant_identifier ON agendamentos(tenant_id, identifier);
CREATE TABLE IF NOT EXISTS agendamento_produtos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL DEFAULT 'default',
  agendamento_id INTEGER NOT NULL REFERENCES agendamentos(id) ON DELETE CASCADE,
  produto_id INTEGER NOT NULL REFERENCES produtos(id) ON DELETE CASCADE,
  quantidade INTEGER NOT NULL DEFAULT 1,
  preco_unitario REAL NOT NULL DEFAULT 0,
  forma_pagamento TEXT NOT NULL DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_agendamento_produtos_tenant ON agendamento_produtos(tenant_id, agendamento_id);
CREATE TABLE IF NOT EXISTS lembretes_fila (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL DEFAULT 'default',
  agendamento_id INTEGER NOT NULL REFERENCES agendamentos(id) ON DELETE CASCADE,
  tipo TEXT NOT NULL DEFAULT 'lembrete',
  janela_min INTEGER,
  mensagem TEXT NOT NULL DEFAULT '',
  enviar_apos TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pendente',
  enviado_em TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_lembretes_fila_unico
  ON lembretes_fila(tenant_id, agendamento_id, tipo, janela_min);
CREATE INDEX IF NOT EXISTS idx_lembretes_fila_tenant ON lembretes_fila(tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_lembretes_fila_apt ON lembretes_fila(agendamento_id);
CREATE TABLE IF NOT EXISTS mensagens_agendadas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL DEFAULT 'default',
  titulo TEXT NOT NULL DEFAULT '',
  mensagem TEXT NOT NULL DEFAULT '',
  tipo TEXT NOT NULL DEFAULT 'manual',
  enviar_apos TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'agendada',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS mensagem_envios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL DEFAULT 'default',
  mensagem_id INTEGER NOT NULL REFERENCES mensagens_agendadas(id) ON DELETE CASCADE,
  paciente_id INTEGER NOT NULL REFERENCES pacientes(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pendente',
  enviado_em TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_mensagem_envios_tenant ON mensagem_envios(tenant_id, mensagem_id);

-- Plano do consultório (PLG). Grátis ou pago, registro manual.
-- O contador do mês sobe só na conclusão da sessão, uma vez por agendamento.
CREATE TABLE IF NOT EXISTS tenant_plano (
  tenant_id TEXT PRIMARY KEY,
  plano TEXT NOT NULL DEFAULT 'gratis',
  ativado_em TEXT NOT NULL DEFAULT '',
  origem TEXT NOT NULL DEFAULT 'manual',
  usuarios_extras INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS uso_mensal (
  tenant_id TEXT NOT NULL,
  mes TEXT NOT NULL,
  sessoes_concluidas INTEGER NOT NULL DEFAULT 0,
  carencia_inicio TEXT NOT NULL DEFAULT '',
  carencia_ate TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (tenant_id, mes)
);
CREATE TABLE IF NOT EXISTS uso_eventos (
  tenant_id TEXT NOT NULL,
  agendamento_id INTEGER NOT NULL,
  mes TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (tenant_id, agendamento_id)
);
CREATE INDEX IF NOT EXISTS idx_uso_eventos_tenant_mes ON uso_eventos(tenant_id, mes);

-- Prontuário por paciente (1 por paciente) + evolução por sessão.
-- Dados de saúde: isolados por tenant, só o dono vê, nunca públicos.
CREATE TABLE IF NOT EXISTS prontuarios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL DEFAULT 'default',
  paciente_id INTEGER NOT NULL UNIQUE REFERENCES pacientes(id) ON DELETE CASCADE,
  queixa_principal TEXT NOT NULL DEFAULT '',
  historico TEXT NOT NULL DEFAULT '',
  observacoes TEXT NOT NULL DEFAULT '',
  atualizado_em TEXT DEFAULT (datetime('now')),
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_prontuarios_tenant ON prontuarios(tenant_id, paciente_id);
CREATE TABLE IF NOT EXISTS evolucoes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL DEFAULT 'default',
  paciente_id INTEGER NOT NULL REFERENCES pacientes(id) ON DELETE CASCADE,
  agendamento_id INTEGER REFERENCES agendamentos(id) ON DELETE SET NULL,
  psicologo_id INTEGER REFERENCES psicologos(id) ON DELETE SET NULL,
  data TEXT NOT NULL DEFAULT (date('now')),
  anotacao TEXT NOT NULL DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_evolucoes_tenant ON evolucoes(tenant_id, paciente_id, data);
-- Limite de tentativas de login e cadastro (core/limite.ts).
CREATE TABLE IF NOT EXISTS tentativas_login (
  chave TEXT PRIMARY KEY,
  tentativas INTEGER NOT NULL DEFAULT 0,
  janela_inicio INTEGER NOT NULL DEFAULT 0,
  bloqueado_ate INTEGER NOT NULL DEFAULT 0
);
