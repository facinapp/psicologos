/**
 * Auth do dono — token por tenant, segredo guardado no D1 (`owner_auth`).
 *
 * Cada tenant tem uma linha em `owner_auth` com o segredo que assina o token
 * dele e, quando o dono usa PIN, o hash do PIN (PBKDF2, core/cripto.ts).
 * Contas de e-mail/senha ou Google têm a linha com `pin_hash` vazio.
 *
 * Não existe modo aberto: sem token válido do próprio tenant, as rotas do
 * dono respondem 401, mesmo que o consultório ainda não tenha PIN. Também não
 * existe mais Cloudflare Access nem PIN/segredo global por variável de
 * ambiente (FACIN_OWNER_PIN/FACIN_JWT_SECRET): um PIN do Worker valeria para
 * todos os consultórios, e o Access aceitava o tenant de qualquer header.
 *
 * O token só vale se foi assinado com o `jwt_secret` deste tenant e traz
 * este tenant no claim.
 */
import { get, run } from "../db.ts";
import { signOwnerToken, verifyOwnerToken, hashPin, verifyPin, hashLegado, isValidPin, isValidPinNovo, generateJwtSecret } from "../core/cripto.ts";
import { tenantId, DEFAULT_TENANT } from "./tenancy.ts";

export interface OwnerClaims {
  tenant: string;
  iss?: string;
}

/**
 * `isValidPinNovo` (núcleo): PIN NOVO de 6 a 8 dígitos, em toda rota que cria
 * ou troca PIN. O PIN é login completo do painel (prontuário incluso) só com
 * o endereço público; com 4 dígitos, 10 mil tentativas cabem em poucas
 * semanas mesmo com o limite. PIN antigo de 4 ou 5 dígitos continua entrando
 * (`isValidPin` no login) até o dono trocar em Ajustes.
 */
export { isValidPin, isValidPinNovo };

interface OwnerAuthRow {
  pin_hash: string;
  jwt_secret: string;
}

async function getOwnerAuth(tenant: string): Promise<OwnerAuthRow | null> {
  const row = await get<OwnerAuthRow>(
    "SELECT pin_hash, jwt_secret FROM owner_auth WHERE tenant_id = ?",
    [tenant],
  ).catch(() => null);
  return row ?? null;
}

/** O tenant já tem PIN? Uma linha de owner_auth com pin_hash vazio (conta
 * de e-mail/Google) NÃO conta como PIN. */
export async function ownerHasPin(_c: unknown, tenant: string): Promise<boolean> {
  const row = await getOwnerAuth(tenant);
  return row !== null && row.pin_hash !== "";
}

/** Compara dois textos sem atalho por posição (segredo do suporte). */
export function iguaisEmTempoConstante(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let diff = ea.length ^ eb.length;
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return diff === 0;
}

/** Tamanho mínimo do FACIN_SUPORTE_TOKEN: curto demais, a rota do suporte não existe. */
export const SUPORTE_TOKEN_MIN = 24;

/**
 * O pedido traz o segredo do suporte (`x-facin-suporte: <FACIN_SUPORTE_TOKEN>`)?
 * Sem o segredo configurado no Worker (ou curto demais), nunca.
 */
export function pedidoDoSuporte(
  c: { env?: Record<string, unknown>; req?: { header?: (name: string) => string | undefined } },
): boolean {
  const segredo = String(c.env?.FACIN_SUPORTE_TOKEN ?? "");
  if (segredo.length < SUPORTE_TOKEN_MIN) return false;
  const enviado = String(c.req?.header?.("x-facin-suporte") ?? "");
  return !!enviado && iguaisEmTempoConstante(enviado, segredo);
}

/**
 * Primeiro PIN do tenant piloto (`default`), só numa instalação nova, quando
 * ainda não existe nenhuma linha em `owner_auth`, e só pelo suporte (header
 * `x-facin-suporte`): num banco novo, sem isso, o primeiro anônimo criaria o
 * PIN do piloto. Consultórios de verdade nascem no cadastro já com a linha
 * criada, então nunca passam por aqui, e ninguém "reserva" ou toma um
 * consultório criando um PIN para ele.
 */
export async function podeCriarPrimeiroPin(tenant: string): Promise<boolean> {
  if (tenant !== DEFAULT_TENANT) return false;
  const any = await get<{ count: number }>("SELECT COUNT(*) as count FROM owner_auth").catch(() => null);
  return (any?.count ?? 0) === 0;
}

/**
 * Cria o PIN do dono do piloto, pelo suporte. `status` 404 sem o segredo do
 * suporte ou quando o tenant não pode criar PIN por aqui, 409 quando já existe acesso, 400 quando o PIN é inválido.
 * Nunca sobrescreve uma linha existente de `owner_auth`.
 */
export async function setupOwnerPin(
  c: Parameters<typeof pedidoDoSuporte>[0],
  tenant: string,
  pin: string,
): Promise<{ ok: boolean; status?: 400 | 404 | 409; error?: string }> {
  if (!pedidoDoSuporte(c)) return { ok: false, status: 404, error: "Não encontrado." };
  if (await getOwnerAuth(tenant)) return { ok: false, status: 409, error: "O acesso deste consultório já está criado — entre com o PIN ou com a conta." };
  if (!(await podeCriarPrimeiroPin(tenant))) {
    return { ok: false, status: 404, error: "Consultório não encontrado. Para criar o seu, faça o cadastro com e-mail e senha." };
  }
  if (!isValidPinNovo(pin)) return { ok: false, status: 400, error: "PIN inválido. Use de 6 a 8 dígitos." };
  const res = await run(
    "INSERT OR IGNORE INTO owner_auth (tenant_id, pin_hash, jwt_secret) VALUES (?, ?, ?)",
    [tenant, await hashPin(pin), generateJwtSecret()],
  );
  if (!res.changes) return { ok: false, status: 409, error: "O acesso deste consultório já está criado — entre com o PIN ou com a conta." };
  return { ok: true };
}

/** Valida o PIN e devolve o token de sessão (24h). Hash antigo é refeito em PBKDF2. */
export async function loginOwnerPin(
  _c: unknown,
  tenant: string,
  pin: string,
): Promise<{ ok: boolean; token?: string; error?: string }> {
  if (!isValidPin(pin)) return { ok: false, error: "PIN inválido." };
  const row = await getOwnerAuth(tenant);
  if (!row || !row.pin_hash) return { ok: false, error: "Nenhum PIN criado para este consultório." };
  if (!(await verifyPin(pin, row.pin_hash))) {
    return { ok: false, error: "PIN incorreto." };
  }
  if (hashLegado(row.pin_hash)) {
    await run("UPDATE owner_auth SET pin_hash = ?, updated_at = datetime('now') WHERE tenant_id = ?", [await hashPin(pin), tenant])
      .catch(() => undefined);
  }
  return { ok: true, token: await signOwnerToken(row.jwt_secret, tenant, 24 * 60 * 60) };
}

/**
 * Valida o token do dono de um pedido. Devolve os claims ou null.
 * Só o Bearer assinado com o segredo do tenant do pedido passa.
 */
export async function verifyOwner(
  c: { env?: Record<string, unknown>; req?: { header?: (name: string) => string | undefined } },
): Promise<OwnerClaims | null> {
  const tenant = tenantId(c);
  const auth = c.req?.header?.("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token) return null;
  const row = await getOwnerAuth(tenant);
  if (!row?.jwt_secret) return null;
  if (!(await verifyOwnerToken(token, row.jwt_secret, tenant))) return null;
  return { tenant, iss: "facin" };
}

/** Guarda de rota do dono: sem login válido, null (a rota responde 401). */
export async function requireOwner(
  c: { env?: Record<string, unknown>; req?: { header?: (name: string) => string | undefined } },
): Promise<OwnerClaims | null> {
  return verifyOwner(c);
}

/** Guarda das rotas `/api/owner/*`. Mesma regra de `requireOwner`. */
export async function requireOwnerStrict(
  c: { env?: Record<string, unknown>; req?: { header?: (name: string) => string | undefined } },
): Promise<OwnerClaims | null> {
  return verifyOwner(c);
}

/**
 * PIN de um consultório que entrou pela conta (e-mail/Google): só com o token do
 * dono, e só quando ainda não há PIN. Trocar um PIN existente é com
 * `trocarPin` (pede o PIN atual ou a senha da conta).
 */
export async function criarPinDaConta(
  tenant: string,
  pin: string,
): Promise<{ ok: boolean; status?: 400 | 409; error?: string }> {
  if (!isValidPinNovo(pin)) return { ok: false, status: 400, error: "PIN inválido. Use de 6 a 8 dígitos." };
  const res = await run(
    "UPDATE owner_auth SET pin_hash = ?, updated_at = datetime('now') WHERE tenant_id = ? AND pin_hash = ''",
    [await hashPin(pin), tenant],
  );
  if (!res.changes) return { ok: false, status: 409, error: "PIN já criado para este consultório." };
  return { ok: true };
}

/**
 * Troca (ou cria) o PIN do dono já logado. Havendo PIN, pede o PIN atual ou
 * a senha da conta do consultório: um token roubado sozinho não troca o PIN
 * nem tira o dono. Troca também o `jwt_secret`: todo token anterior deixa de
 * valer, e a resposta traz um token novo.
 */
export async function trocarPin(
  tenant: string,
  pinNovo: string,
  prova: { pinAtual?: string; senha?: string },
): Promise<{ ok: true; token: string } | { ok: false; status: 400 | 401 | 404; error: string }> {
  if (!isValidPinNovo(pinNovo)) return { ok: false, status: 400, error: "PIN inválido. Use de 6 a 8 dígitos." };
  const row = await getOwnerAuth(tenant);
  if (!row) return { ok: false, status: 404, error: "Consultório não encontrado." };
  if (row.pin_hash) {
    const pinAtual = String(prova.pinAtual ?? "");
    const senha = String(prova.senha ?? "");
    let confere = false;
    if (pinAtual && isValidPin(pinAtual)) confere = await verifyPin(pinAtual, row.pin_hash);
    if (!confere && senha) {
      const conta = await get<{ senha_hash: string }>(
        "SELECT senha_hash FROM tenant_contas WHERE tenant_id = ? AND senha_hash <> '' LIMIT 1", [tenant],
      );
      confere = !!conta && (await verifyPin(senha, conta.senha_hash));
    }
    if (!confere) return { ok: false, status: 401, error: "Confirme com o PIN atual ou com a senha da conta." };
  }
  const segredo = generateJwtSecret();
  await run(
    "UPDATE owner_auth SET pin_hash = ?, jwt_secret = ?, updated_at = datetime('now') WHERE tenant_id = ?",
    [await hashPin(pinNovo), segredo, tenant],
  );
  return { ok: true, token: await signOwnerToken(segredo, tenant, 24 * 60 * 60) };
}

/**
 * O suporte cria ou troca o PIN de um consultório (o piloto `default`, ou
 * quem ficou sem entrar). Troca também o `jwt_secret`. Só pela rota
 * /api/suporte/acesso, com FACIN_SUPORTE_TOKEN.
 */
export async function definirAcessoPeloSuporte(
  tenant: string,
  pin: string,
): Promise<{ ok: boolean; status?: 400; error?: string }> {
  if (!isValidPinNovo(pin)) return { ok: false, status: 400, error: "PIN inválido. Use de 6 a 8 dígitos." };
  await run(
    `INSERT INTO owner_auth (tenant_id, pin_hash, jwt_secret) VALUES (?, ?, ?)
     ON CONFLICT(tenant_id) DO UPDATE SET pin_hash = excluded.pin_hash, jwt_secret = excluded.jwt_secret, updated_at = datetime('now')`,
    [tenant, await hashPin(pin), generateJwtSecret()],
  );
  return { ok: true };
}

/** Decodifica o token (sem verificar) só para ler o tenant do claim. O
 * middleware usa isso para achar o tenant do pedido; quem decide se o token
 * vale é `verifyOwner`, que confere a assinatura com o segredo desse tenant. */
export function parseOwnerToken(token: string): { tenant?: string } | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const padded = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(
      new TextDecoder().decode(
        Uint8Array.from(atob(padded + "=".repeat((4 - (padded.length % 4)) % 4)), (ch) => ch.charCodeAt(0)),
      ),
    ) as { tenant?: string };
    return payload;
  } catch {
    return null;
  }
}
