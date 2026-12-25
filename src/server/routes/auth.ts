/**
 * Auth de tenants — cadastro de consultórios, login e Google (Fase 3).
 *
 * Fluxos:
 *   - POST /api/auth/cadastro: cria a conta do consultório (e-mail + senha),
 *     o tenant com slug único e o seed próprio. Devolve token + tenant.
 *   - POST /api/auth/login: e-mail + senha -> token + tenant.
 *   - POST /api/auth/google: id_token do Google (GIS), conferido no Google
 *     (core/google.ts: assinatura, aud, iss, exp, e-mail verificado) ->
 *     conta por google_sub ou e-mail, cria o tenant quando é a primeira vez.
 *     Sem GOOGLE_CLIENT_ID, 503.
 *   - POST /api/auth/slug: troca o endereço do tenant uma vez só, antes do
 *     plano pago, movendo TODAS as tabelas do tenant.
 *
 * Limites (core/limite.ts, `tentar`: conta ANTES de conferir, numa
 * instrução só, então pedidos em paralelo não furam): login com 5 tentativas
 * por e-mail ou 20 por IP em 15 min bloqueia; cadastro (e-mail ou Google) no
 * máximo 5 por IP por hora. Cada bloqueio seguido dobra o anterior.
 *
 * Google: a conta existente só é achada pelo `google_sub`, e só entra se o
 * e-mail confirmado pelo Google for o da conta (id plantado pelo código
 * antigo → 409). Um e-mail já
 * cadastrado com senha e sem Google responde 409 (entre com a senha): sem
 * confirmação de e-mail, quem cadastrou o e-mail da vítima com uma senha
 * dele ficaria com o consultório que a vítima passasse a usar.
 *
 * O token é um JWT HMAC com o segredo do tenant (`owner_auth.jwt_secret`),
 * criado junto com a conta. O login por conta nunca depende do PIN. Não há
 * mais entrada pelo Cloudflare Access nem /api/auth/tenants (que criava
 * consultório com e-mail de terceiros e devolvia o tenant de qualquer e-mail).
 */
import { Hono } from "hono";
import { get, run, batch, type Instrucao } from "../db.ts";
import { tenantId, slugifyTenant, isValidTenantSlug } from "../lib/tenancy.ts";
import { signOwnerToken, hashPin, verifyPin, hashLegado, generateJwtSecret } from "../core/cripto.ts";
import { verificarIdTokenGoogle } from "../core/google.ts";
import {
  LIMITE_CONTA, LIMITE_IP, LIMITE_CADASTRO, ipDoPedido, tentar, limparTentativas, mensagemBloqueio,
} from "../core/limite.ts";
import { requireOwner } from "../lib/auth.ts";
import { lerPlano } from "../lib/plano.ts";
import { seedTenant } from "../seed.ts";
import { getSettings, nomeDaLoja } from "../lib/settings.ts";

export const authRoutes = new Hono();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Tabelas com `tenant_id` que a troca de endereço move. Precisa listar
 * TODAS, inclusive prontuários e evoluções, plano, uso do mês, fila de
 * lembretes e o acesso (owner_auth), senão o consultório perde o registro
 * clínico ou o plano na troca (seguranca.test.ts confere contra o schema).
 */
export const TABELAS_DO_TENANT = [
  "tenant_contas", "owner_auth", "configuracoes", "psicologos", "folgas_psicologo",
  "sessoes", "pacientes", "produtos", "pacotes", "pacotes_pacientes", "assinaturas",
  "assinatura_pagamentos", "agendamentos", "agendamento_produtos", "lembretes_fila",
  "mensagens_agendadas", "mensagem_envios", "tenant_plano", "uso_mensal", "uso_eventos",
  "prontuarios", "evolucoes",
];

/**
 * Tabelas que uma visita pública a um endereço sem dono podia criar sozinha
 * (plano grátis e uso do mês lidos com ?tenant=). Só elas podem ser apagadas
 * antes da troca de endereço, e só quando nenhuma outra tabela tem linha.
 */
const TABELAS_SOLTAS = ["tenant_plano", "uso_mensal"];

/**
 * Situação de um endereço: `livre` (nenhuma linha em tabela nenhuma),
 * `solto` (só linhas soltas de TABELAS_SOLTAS, com plano grátis) ou
 * `em_uso` (qualquer outra linha, em `tenants`, `owner_auth`, contas,
 * configurações, pacientes, prontuários...). Sem `.catch`: se a leitura
 * falhar, a rota falha, em vez de achar que o endereço está livre.
 */
export async function situacaoDoSlug(slug: string): Promise<"livre" | "solto" | "em_uso"> {
  if (slug === "default") return "em_uso";
  // Endereço que um consultório já deixou: os links /p/<antigo> dos
  // pacientes e a conta do thelinkpays (que é o tenant_id) continuam
  // apontando para ele, então ninguém mais pega.
  if (await get("SELECT 1 AS x FROM _meta WHERE key = ?", [`slug_antigo:${slug}`])) return "em_uso";
  if (await get("SELECT 1 AS x FROM tenants WHERE tenant_id = ?", [slug])) return "em_uso";
  let solto = false;
  for (const table of TABELAS_DO_TENANT) {
    if (!(await get(`SELECT 1 AS x FROM ${table} WHERE tenant_id = ? LIMIT 1`, [slug]))) continue;
    if (!TABELAS_SOLTAS.includes(table)) return "em_uso";
    solto = true;
  }
  if (solto && (await get("SELECT 1 AS x FROM tenant_plano WHERE tenant_id = ? AND plano <> 'gratis'", [slug]))) {
    return "em_uso";
  }
  return solto ? "solto" : "livre";
}

async function tenantSecret(tenant: string): Promise<string> {
  const row = await get<{ jwt_secret: string }>(
    "SELECT jwt_secret FROM owner_auth WHERE tenant_id = ?", [tenant],
  ).catch(() => null);
  if (row?.jwt_secret) return row.jwt_secret;
  await run(
    "INSERT OR IGNORE INTO owner_auth (tenant_id, pin_hash, jwt_secret) VALUES (?, '', ?)",
    [tenant, generateJwtSecret()],
  );
  // Relê: se outro pedido criou a linha no meio, vale o segredo gravado.
  const again = await get<{ jwt_secret: string }>(
    "SELECT jwt_secret FROM owner_auth WHERE tenant_id = ?", [tenant],
  );
  if (!again?.jwt_secret) throw new Error("Não foi possível criar a autenticação do consultório.");
  return again.jwt_secret;
}

/** Token da conta: assina só com o jwt_secret da linha owner_auth do tenant. */
async function issueToken(tenant: string): Promise<string> {
  return signOwnerToken(await tenantSecret(tenant), tenant, 24 * 60 * 60);
}

async function findOrCreateTenantForEmail(
  email: string, nomeConsultorio: string, googleSub?: string,
): Promise<{ tenant: string; created: boolean }> {
  const existing = await get<{ tenant_id: string }>(
    "SELECT tenant_id FROM tenant_contas WHERE email = ?", [email],
  ).catch(() => null);
  if (existing?.tenant_id) return { tenant: existing.tenant_id, created: false };
  let slug = slugifyTenant(nomeConsultorio) || slugifyTenant(email.split("@")[0]);
  if (!isValidTenantSlug(slug)) slug = `psicologos-${Date.now().toString(36)}`;
  // "Livre" é não ter linha em NENHUMA tabela do tenant, não só em
  // `tenants`: um consultório antigo (do setup de PIN, antes do cadastro)
  // tem owner_auth e pacientes sem linha em `tenants`, e quem se cadastrasse
  // com o nome dele receberia um token assinado com o segredo dele.
  let candidate = slug;
  let n = 2;
  while ((await situacaoDoSlug(candidate)) !== "livre") {
    candidate = `${slug}-${n++}`;
  }
  await run("INSERT INTO tenants (tenant_id, nome, whatsapp) VALUES (?, ?, '')", [candidate, nomeConsultorio]);
  await run(
    "INSERT INTO tenant_contas (tenant_id, email, nome, senha_hash, google_sub) VALUES (?, ?, ?, '', ?)",
    [candidate, email, nomeConsultorio, googleSub ?? ""],
  );
  // A conta nasce já com a linha de acesso: ninguém "reserva" o PIN dela.
  await tenantSecret(candidate);
  await seedTenant(candidate);
  return { tenant: candidate, created: true };
}

authRoutes.post("/api/auth/cadastro", async (c) => {
  const espera = await tentar([[`comecar:${ipDoPedido(c)}`, LIMITE_CADASTRO]]);
  if (espera > 0) return c.json({ error: mensagemBloqueio(espera) }, 429);
  const body = await c.req.json().catch(() => null) as {
    email?: string; senha?: string; nome?: string; nome_psicologos?: string; nome_consultorio?: string;
  } | null;
  const email = String(body?.email ?? "").trim().toLowerCase();
  const senha = String(body?.senha ?? "");
  const nomeConsultorio = String(body?.nome_consultorio ?? body?.nome_psicologos ?? body?.nome ?? "").trim();
  if (!EMAIL_RE.test(email)) return c.json({ error: "E-mail inválido." }, 400);
  if (senha.length < 6) return c.json({ error: "A senha precisa de pelo menos 6 caracteres." }, 400);
  if (nomeConsultorio.length < 2) return c.json({ error: "Informe o nome do consultório." }, 400);
  const dupe = await get<{ email: string }>(
    "SELECT email FROM tenant_contas WHERE email = ?", [email],
  ).catch(() => null);
  if (dupe) return c.json({ error: "Este e-mail já tem conta." }, 409);
  // Dois cadastros ao mesmo tempo com o mesmo e-mail: só quem criou a conta
  // grava a senha e recebe o token (o outro não troca a senha do primeiro).
  const { tenant, created } = await findOrCreateTenantForEmail(email, nomeConsultorio);
  if (!created) return c.json({ error: "Este e-mail já tem conta." }, 409);
  const senhaHash = await hashPin(senha);
  const gravada = await run("UPDATE tenant_contas SET senha_hash = ? WHERE email = ? AND senha_hash = ''", [senhaHash, email]);
  if (!gravada.changes) return c.json({ error: "Este e-mail já tem conta." }, 409);
  const token = await issueToken(tenant);
  return c.json({ ok: true, token, tenant }, 201);
});

authRoutes.post("/api/auth/login", async (c) => {
  const body = await c.req.json().catch(() => null) as { email?: string; senha?: string } | null;
  const email = String(body?.email ?? "").trim().toLowerCase();
  const senha = String(body?.senha ?? "");
  if (!EMAIL_RE.test(email) || !senha) return c.json({ error: "E-mail ou senha inválidos." }, 400);
  const chaveConta = `senha:${email}`;
  const espera = await tentar([[chaveConta, LIMITE_CONTA], [`ip:${ipDoPedido(c)}`, LIMITE_IP]]);
  if (espera > 0) return c.json({ error: mensagemBloqueio(espera) }, 429);
  const conta = await get<{ tenant_id: string; senha_hash: string }>(
    "SELECT tenant_id, senha_hash FROM tenant_contas WHERE email = ?", [email],
  ).catch(() => null);
  if (!conta || !conta.senha_hash || !(await verifyPin(senha, conta.senha_hash))) {
    return c.json({ error: "E-mail ou senha incorretos." }, 401);
  }
  await limparTentativas(chaveConta);
  if (hashLegado(conta.senha_hash)) {
    await run("UPDATE tenant_contas SET senha_hash = ? WHERE email = ?", [await hashPin(senha), email]);
  }
  const token = await issueToken(conta.tenant_id);
  return c.json({ ok: true, token, tenant: conta.tenant_id });
});

authRoutes.post("/api/auth/google", async (c) => {
  const clientId = (c.env as Record<string, unknown> | undefined)?.GOOGLE_CLIENT_ID;
  if (typeof clientId !== "string" || !clientId) {
    return c.json({ error: "O login com Google ainda não foi configurado — entre com e-mail e senha." }, 503);
  }
  const body = await c.req.json().catch(() => null) as {
    id_token?: string; nome_psicologos?: string; nome_consultorio?: string;
  } | null;
  const claims = await verificarIdTokenGoogle(clientId, String(body?.id_token ?? ""));
  if (!claims) return c.json({ error: "Não consegui confirmar sua conta Google — tente de novo." }, 401);
  const conta = await get<{ tenant_id: string; email: string }>(
    "SELECT tenant_id, email FROM tenant_contas WHERE google_sub = ?", [claims.sub],
  );
  if (conta) {
    // O código antigo gravava o `google_sub` de um token sem assinatura em
    // qualquer conta: quem plantou o próprio id na conta da vítima entraria
    // com o Google verdadeiro dele. O e-mail confirmado pelo Google tem de
    // ser o da conta.
    if (String(conta.email ?? "").trim().toLowerCase() !== String(claims.email ?? "").trim().toLowerCase()) {
      return c.json({ error: "Esta conta Google não é a do consultório. Entre com o e-mail e a senha." }, 409);
    }
    const token = await issueToken(conta.tenant_id);
    return c.json({ ok: true, token, tenant: conta.tenant_id });
  }
  const porEmail = await get<{ tenant_id: string; senha_hash: string; google_sub: string }>(
    "SELECT tenant_id, senha_hash, google_sub FROM tenant_contas WHERE email = ?", [claims.email],
  );
  if (porEmail) {
    // E-mail com senha (ou ligado a outro Google): não entra nem liga. O
    // cadastro por e-mail não confirma o e-mail, então a senha pode ser de
    // quem cadastrou o e-mail de outra pessoa.
    if (porEmail.senha_hash || porEmail.google_sub) {
      return c.json({ error: "Este e-mail já tem conta com senha. Entre com o e-mail e a senha." }, 409);
    }
    // Conta sem senha e sem Google (criada pelo antigo Cloudflare Access,
    // que confirmava o e-mail): liga o Google na primeira vez.
    await run("UPDATE tenant_contas SET google_sub = ? WHERE email = ? AND google_sub = '' AND senha_hash = ''", [claims.sub, claims.email]);
    const token = await issueToken(porEmail.tenant_id);
    return c.json({ ok: true, token, tenant: porEmail.tenant_id });
  }
  // Primeira entrada pelo Google cria o consultório: conta como cadastro.
  const espera = await tentar([[`comecar:${ipDoPedido(c)}`, LIMITE_CADASTRO]]);
  if (espera > 0) return c.json({ error: mensagemBloqueio(espera) }, 429);
  const nomeConsultorio = String(body?.nome_consultorio ?? body?.nome_psicologos ?? claims.nome ?? "").trim() || "Meu consultório";
  const { tenant, created } = await findOrCreateTenantForEmail(claims.email, nomeConsultorio, claims.sub);
  const token = await issueToken(tenant);
  return c.json({ ok: true, token, tenant, created }, created ? 201 : 200);
});

/**
 * Troca o endereço (slug) do consultório. Uma vez só, e antes do plano pago:
 * depois disso o endereço já está em cartão, anúncio e na conta do
 * thelinkpays (que é o tenant_id), e quem troca é o suporte. Move TODAS as
 * tabelas do tenant, inclusive plano, uso do mês e configurações.
 */
authRoutes.post("/api/auth/slug", async (c) => {
  const tenant = tenantId(c);
  if (!(await requireOwner(c as never))) return c.json({ error: "Login necessário." }, 401);
  const body = await c.req.json().catch(() => null) as { slug?: string } | null;
  const slug = String(body?.slug ?? "").trim().toLowerCase();
  if (!isValidTenantSlug(slug)) return c.json({ error: "Slug inválido. Use letras minúsculas, números e hífen." }, 400);
  if (slug === tenant) return c.json({ error: "Este já é o endereço do consultório." }, 400);
  const atual = await get<{ slug_trocado_em: string }>(
    "SELECT slug_trocado_em FROM tenants WHERE tenant_id = ?", [tenant],
  );
  if (!atual || atual.slug_trocado_em) {
    return c.json({ error: "O endereço já foi trocado uma vez. Para trocar de novo, fale com o suporte." }, 403);
  }
  if ((await lerPlano(tenant)).plano === "pago") {
    return c.json({ error: "Com o plano pago ativo, a troca de endereço é feita pelo suporte." }, 403);
  }
  // Em uso é ter linha em QUALQUER tabela do tenant (não só em `tenants`):
  // nunca apagar dado de outro consultório para liberar o endereço.
  const situacao = await situacaoDoSlug(slug);
  if (situacao === "em_uso") return c.json({ error: "Este endereço já está em uso." }, 409);
  // Tudo numa transação: uma falha no meio não deixa prontuário no
  // endereço antigo nem a troca marcada como feita.
  const instrucoes: Instrucao[] = [];
  if (situacao === "solto") {
    // Só plano grátis e uso do mês criados por uma visita à vitrine com
    // ?tenant=: bateriam na chave primária no meio da troca.
    for (const table of TABELAS_SOLTAS) {
      instrucoes.push({ sql: `DELETE FROM ${table} WHERE tenant_id = ?`, params: [slug] });
    }
  }
  instrucoes.push({ sql: "UPDATE tenants SET tenant_id = ?, slug_trocado_em = datetime('now') WHERE tenant_id = ?", params: [slug, tenant] });
  instrucoes.push({ sql: "INSERT OR REPLACE INTO _meta (key, value) VALUES (?, ?)", params: [`slug_antigo:${tenant}`, slug] });
  for (const table of TABELAS_DO_TENANT) {
    instrucoes.push({ sql: `UPDATE ${table} SET tenant_id = ? WHERE tenant_id = ?`, params: [slug, tenant] });
  }
  await batch(instrucoes);
  const token = await issueToken(slug);
  return c.json({ ok: true, tenant: slug, token });
});

authRoutes.get("/api/auth/me", async (c) => {
  const tenant = tenantId(c);
  const settings = await getSettings(tenant);
  return c.json({ tenant, consultorioNome: await nomeDaLoja(tenant, settings, c.env as Record<string, unknown> | undefined) });
});
