/**
 * Ajuda dos testes: entra como dono do tenant do pedido.
 *
 * Não existe mais modo piloto aberto, então as rotas do dono exigem token.
 * `comoDono` acrescenta o `Authorization` do tenant do pedido (header
 * `x-facin-tenant`, `?tenant=` ou `default`), criando a linha `owner_auth`
 * quando o teste ainda não criou. Um teste que quer o pedido SEM token passa
 * `authorization: ""`; quem passa um token próprio fica com o dele.
 *
 * Rotas abertas (setup/login/status do dono, /api/public, as entradas de
 * /api/auth, /api/suporte e páginas) seguem sem token, para não mexer no
 * que testam.
 */
import { signOwnerToken } from "./core/cripto.ts";

/** O pedaço do DatabaseSync (node:sqlite) que a ajuda usa. */
interface BancoDeTeste {
  prepare(sql: string): { get(...params: unknown[]): unknown; run(...params: unknown[]): unknown };
}

const ABERTAS = [
  /^\/api\/owner\/(setup|login|status)\b/,
  /^\/api\/public\//,
  /^\/api\/auth\/(login|cadastro|google|recuperar)\b/,
  /^\/api\/suporte\//,
  /^\/api\/health\b/,
];

export async function comoDono(
  db: BancoDeTeste, path: string, headers: Record<string, string> = {},
): Promise<Record<string, string>> {
  const chaves = Object.keys(headers).map((k) => k.toLowerCase());
  if (chaves.includes("authorization")) {
    const out = { ...headers };
    for (const k of Object.keys(out)) if (k.toLowerCase() === "authorization" && !out[k]) delete out[k];
    return out;
  }
  const url = new URL(path, "https://teste.local");
  if (!url.pathname.startsWith("/api/") || ABERTAS.some((re) => re.test(url.pathname))) return headers;
  const tenant = url.searchParams.get("tenant") ?? headers["x-facin-tenant"] ?? "default";
  let row = db.prepare("SELECT jwt_secret FROM owner_auth WHERE tenant_id = ?").get(tenant) as { jwt_secret: string } | undefined;
  if (!row) {
    db.prepare("INSERT INTO owner_auth (tenant_id, pin_hash, jwt_secret) VALUES (?, '', ?)").run(tenant, `segredo-teste-${tenant}`);
    row = { jwt_secret: `segredo-teste-${tenant}` };
  }
  return { ...headers, authorization: `Bearer ${await signOwnerToken(row.jwt_secret, tenant)}` };
}

/** O agendamento como o dono vê no banco. A resposta pública não traz mais
 * id, paciente_id nem dado do paciente, então os testes buscam aqui. */
export async function agendamentoNoBanco(
  db: { get<T>(sql: string, params?: unknown[]): Promise<T | null> },
  identifier: string,
  tenant = "default",
): Promise<{ id: number; paciente_id: number; sinal_status: string; total: number }> {
  const row = await db.get<{ id: number; paciente_id: number; sinal_status: string; total: number }>(
    "SELECT id, paciente_id, sinal_status, total FROM agendamentos WHERE identifier = ? AND tenant_id = ?",
    [identifier, tenant],
  );
  if (!row) throw new Error(`Agendamento ${identifier} não encontrado no tenant ${tenant}.`);
  return row;
}

let bancoAtual: BancoDeTeste | null = null;

/** Liga o banco do teste em curso para `agendamentoPorCodigo` (os harnesses
 * chamam em cada `setup`). */
export function usarBanco(db: BancoDeTeste): void {
  bancoAtual = db;
}

/** Linha do agendamento pelo código (SES-N, único no D1 inteiro), direto no
 * banco do teste em curso: a resposta pública só traz o mínimo. */
export function agendamentoPorCodigo(identifier: string): { id: number; paciente_id: number; sinal_status: string; total: number; termo_aceito: number; termo_aceito_em: string } {
  if (!bancoAtual) throw new Error("usarBanco(sqlite) não foi chamado no setup do teste.");
  const row = bancoAtual.prepare(
    "SELECT id, paciente_id, sinal_status, total, termo_aceito, termo_aceito_em FROM agendamentos WHERE identifier = ?",
  ).get(identifier) as ReturnType<typeof agendamentoPorCodigo> | undefined;
  if (!row) throw new Error(`Agendamento ${identifier} não encontrado.`);
  return row;
}

/** Plano pago gravado direto no banco do teste, como o thelinkpays (ou o
 * suporte) grava: o dono não marca mais o pago pelo painel. */
export function planoPagoNoBanco(tenant = "default"): void {
  if (!bancoAtual) throw new Error("usarBanco(sqlite) não foi chamado no setup do teste.");
  bancoAtual.prepare(
    `INSERT INTO tenant_plano (tenant_id, plano, ativado_em, origem) VALUES (?, 'pago', datetime('now'), 'thelinkpays')
     ON CONFLICT(tenant_id) DO UPDATE SET plano = 'pago', origem = 'thelinkpays'`,
  ).run(tenant);
}
