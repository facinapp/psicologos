/**
 * Retenção — rotas do dono: quem não aparece há um tempo ("Hora de
 * voltar"), com a mensagem pronta de retorno via wa.me.
 */
import { Hono } from "hono";
import { tenantId } from "../lib/tenancy.ts";
import { requireOwner } from "../lib/auth.ts";
import { getSettings, nomeDaLoja } from "../lib/settings.ts";
import { listarRetorno } from "../lib/retencao.ts";
import { retornoMessage, waMeLink } from "../../shared/mensagens.ts";
import { instante, textoProposta, visaoPlano } from "../lib/plano.ts";

export const retencaoRoutes = new Hono();

async function guard(c: Parameters<typeof requireOwner>[0]) {
  return (await requireOwner(c)) !== null;
}

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

retencaoRoutes.get("/api/retencao/retorno", async (c) => {
  if (!(await guard(c))) return c.json({ error: "Login necessário." }, 401);
  const tenant = tenantId(c);
  const plano = await visaoPlano(tenant, instante(c.env));
  if (!plano.recursos.retorno) {
    return c.json({
      error: "A lista de quem parou de vir entra no plano pago. O prontuário e a agenda continuam abertos.",
      proposta_texto: textoProposta(),
    }, 403);
  }
  const settings = await getSettings(tenant);
  const consultorioNome = await nomeDaLoja(tenant, settings, c.env as Record<string, unknown> | undefined);
  const rows = await listarRetorno(tenant, settings.retorno_dias, todayISO());
  const lista = rows.map((r) => {
    const mensagem = retornoMessage({
      consultorioNome,
      clientName: r.paciente_name,
      diasSemVisita: r.dias_sem_visita,
    });
    return { ...r, mensagem, whatsapp_link: waMeLink(r.paciente_phone, mensagem) };
  });
  return c.json({ retorno_dias: settings.retorno_dias, lista });
});
