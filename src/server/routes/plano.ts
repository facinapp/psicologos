/**
 * Plano do consultório: uso do mês, registro manual e leituras do pago.
 * Sem cobrança, sem gateway e sem webhook.
 */
import { Hono } from "hono";
import { tenantId } from "../lib/tenancy.ts";
import { instante, salvarPlanoManual, visaoPlano, type PlanoNome } from "../lib/plano.ts";
import { textoProposta } from "../lib/plano.ts";
import { fechamentoCsv, fechamentoDoPeriodo, relatorioDoMes } from "../lib/relatorio.ts";

export const planoRoutes = new Hono();

function mesPedido(valor: string | undefined, agora: Date): string {
  if (valor && /^\d{4}-\d{2}$/.test(valor)) return valor;
  const partes = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(agora);
  const ano = partes.find((p) => p.type === "year")?.value ?? "1970";
  const mes = partes.find((p) => p.type === "month")?.value ?? "01";
  return `${ano}-${mes}`;
}

planoRoutes.get("/api/owner/plano", async (c) => {
  const tenant = tenantId(c);
  const visao = await visaoPlano(tenant, instante(c.env));
  return c.json({ ...visao, proposta_texto: textoProposta() });
});

planoRoutes.post("/api/owner/plano", async (c) => {
  const tenant = tenantId(c);
  const body = await c.req.json().catch(() => null) as { plano?: string; usuarios_extras?: number } | null;
  const plano = body?.plano === "pago" ? "pago" : body?.plano === "gratis" ? "gratis" : "";
  if (!plano) return c.json({ error: "Informe o plano: grátis ou pago. O registro é manual e não cobra." }, 400);
  const extras = Number(body?.usuarios_extras ?? 0);
  if (!Number.isFinite(extras) || extras < 0) return c.json({ error: "Quantidade de psicólogos extras inválida." }, 400);
  const visao = await salvarPlanoManual(tenant, plano as PlanoNome, extras, instante(c.env));
  return c.json({ ok: true, ...visao, proposta_texto: textoProposta() });
});

planoRoutes.get("/api/owner/relatorios", async (c) => {
  const tenant = tenantId(c);
  const agora = instante(c.env);
  const visao = await visaoPlano(tenant, agora);
  if (!visao.recursos.relatorios) {
    return c.json({
      error: "Relatórios entram no plano pago. O consultório grátis segue com a agenda, o caixa do dia e o prontuário.",
      proposta_texto: textoProposta(),
    }, 403);
  }
  const relatorio = await relatorioDoMes(tenant, mesPedido(c.req.query("mes"), agora));
  if (!relatorio) return c.json({ error: "Mês inválido. Use AAAA-MM." }, 400);
  return c.json(relatorio);
});

planoRoutes.get("/api/owner/caixa-periodo", async (c) => {
  const tenant = tenantId(c);
  const agora = instante(c.env);
  const visao = await visaoPlano(tenant, agora);
  if (!visao.recursos.caixa_periodo) {
    return c.json({
      error: "O fechamento do período entra no plano pago. O caixa de hoje continua aberto.",
      proposta_texto: textoProposta(),
    }, 403);
  }
  const fechamento = await fechamentoDoPeriodo(tenant, mesPedido(c.req.query("mes"), agora));
  if (!fechamento) return c.json({ error: "Mês inválido. Use AAAA-MM." }, 400);
  return c.json({ ...fechamento, csv: fechamentoCsv(fechamento.lancamentos) });
});
