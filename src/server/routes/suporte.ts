/**
 * Rotas do suporte do facin — acesso de um consultório sem entrada.
 *
 * Guarda própria: header `x-facin-suporte: <FACIN_SUPORTE_TOKEN>` (segredo
 * do Worker, `wrangler secret put FACIN_SUPORTE_TOKEN`, 24 caracteres ou
 * mais). Sem o segredo configurado, a rota não existe (404). O login do
 * consultório nunca abre esta rota.
 *
 * PUT /api/suporte/acesso/:tenant { pin }: cria ou troca o PIN (6 a 8
 * dígitos) do piloto `default` ou de um consultório que ficou sem entrar
 * (o modo aberto antigo não tinha PIN nem conta), e troca o segredo dele:
 * todo token anterior deixa de valer.
 */
import { Hono, type Context, type Next } from "hono";
import { get } from "../db.ts";
import { DEFAULT_TENANT } from "../lib/tenancy.ts";
import { definirAcessoPeloSuporte, pedidoDoSuporte, SUPORTE_TOKEN_MIN } from "../lib/auth.ts";

export const suporteRoutes = new Hono();

const TENANT_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;

async function guardaSuporte(c: Context, next: Next) {
  const segredo = String((c.env as Record<string, unknown> | undefined)?.FACIN_SUPORTE_TOKEN ?? "");
  if (segredo.length < SUPORTE_TOKEN_MIN) return c.json({ error: "Não encontrado." }, 404);
  if (!pedidoDoSuporte(c as never)) return c.json({ error: "Acesso negado." }, 401);
  await next();
}

suporteRoutes.use("/api/suporte/*", guardaSuporte);

suporteRoutes.put("/api/suporte/acesso/:tenant", async (c) => {
  const tenant = c.req.param("tenant");
  const existe = tenant === DEFAULT_TENANT
    || (TENANT_RE.test(tenant) && !!(await get("SELECT 1 AS x FROM tenants WHERE tenant_id = ?", [tenant])));
  if (!existe) return c.json({ error: "Consultório não encontrado." }, 404);
  const body = await c.req.json().catch(() => null) as { pin?: string } | null;
  const result = await definirAcessoPeloSuporte(tenant, String(body?.pin ?? ""));
  if (!result.ok) return c.json({ error: result.error }, result.status ?? 400);
  return c.json({ ok: true, tenant });
});
