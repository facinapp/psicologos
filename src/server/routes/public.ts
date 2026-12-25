/**
 * Rotas públicas — agendamento de sessões, sem login.
 *
 * Tudo aqui é público por natureza: sessões, psicólogos, horários, pacotes
 * e o agendamento em si. O tenant vem de `?tenant=` (vitrine) ou do host.
 * Nada aqui toca dado do dono.
 *
 * Dado clínico (prontuário, evolução), observações, telefone, valores e
 * nome de paciente NUNCA saem por aqui: quem sabe o telefone E o código do
 * agendamento vê só data, hora, psicólogo e status (`agendamentoPublico`).
 * Cancelar e remarcar pedem os dois. O tipo de sessão ("Terapia de Casal")
 * só volta na resposta do próprio agendamento, para quem acabou de escolher;
 * a consulta por código não o repete. Nenhuma resposta diz se o termo foi
 * aceito: seria o jeito de saber se um telefone já é paciente.
 *
 * Código: só o formato novo, com sufixo aleatório (`codigoPublicoValido`,
 * lib/identifiers.ts). O `SES-N` antigo era sequencial: com o telefone de
 * alguém, bastava percorrer N. Quem tem código antigo fala com o consultório,
 * que vê e mexe nele pelo painel.
 *
 * Termo pelo link (`/termo`): além de código e telefone, pede a `chave` do
 * termo, que só aparece no painel (o consultório manda ao paciente pelo
 * WhatsApp dele). Quem agendou com o telefone de outra pessoa recebe o código,
 * mas nunca a chave, então não aceita o termo no lugar do paciente.
 *
 * Limites (core/limite.ts, `tentar`): agendar, LIMITE_PUBLICO por IP em cada
 * consultório, contado só depois de o pedido passar na validação (erro de
 * formulário não pesa); consultar, aceitar o termo, cancelar e remarcar,
 * LIMITE_CONSULTA por IP em cada consultório. Não há limite por telefone (com
 * ele, qualquer um travava a consulta de um paciente) nem teto global por
 * consultório (qualquer um travava a agenda). No IPv6 a chave é o bloco /64,
 * que costuma ser de um assinante só.
 */
import { Hono, type Context } from "hono";
import { get, query, run } from "../db.ts";
import { tenantId } from "../lib/tenancy.ts";
import { getSettings, horarioDoDia, isFolga, nomeDaLoja, pixDaLoja } from "../lib/settings.ts";
import { createBooking, cancelBooking } from "../lib/create-booking.ts";
import { getBookingByIdentifier, vagasOcupadas, promoverListaEspera, type BookingRow } from "../lib/bookings.ts";
import { carregarAgendamentoFila, gerarFilaParaAgendamento, limparFilaPendente } from "../lib/lembretes.ts";
import { digitsOnly, isValidPhoneBR, isValidDateBR, isValidTimeBR, minutesToTime } from "../../shared/format.ts";
import { ensureSeeded } from "../seed.ts";
import { codigoPublicoValido } from "../lib/identifiers.ts";
import { instante, visaoPlano } from "../lib/plano.ts";
import { LIMITE_CONSULTA, LIMITE_PUBLICO, ipDoPedido, tentar, mensagemBloqueio } from "../core/limite.ts";

export const publicRoutes = new Hono();

/** O que uma rota aberta pode mostrar de um agendamento: código, data, hora,
 * psicólogo e status. Nada de tipo de sessão, observações, prontuário,
 * telefone, nome ou valores do paciente, nem se o termo foi aceito (o termo
 * pendente era o sinal de que o telefone já era paciente). */
export function agendamentoPublico(b: BookingRow | null) {
  if (!b) return null;
  const r = b as unknown as Record<string, unknown>;
  return {
    identifier: String(r.identifier ?? ""),
    scheduled_date: String(r.scheduled_date ?? ""),
    start_time: String(r.start_time ?? ""),
    end_time: String(r.end_time ?? ""),
    status: String(r.status ?? ""),
    psicologo_name: String(r.psicologo_name ?? ""),
  };
}

/**
 * IP para as chaves de limite: no IPv6, o bloco /64 (um assinante costuma
 * receber o /64 inteiro e trocaria de endereço a cada pedido).
 */
export function ipDoLimite(c: Context): string {
  const ip = ipDoPedido(c).toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];
  if (!ip.includes(":")) return ip;
  const [cabeca, cauda] = ip.split("::");
  const inicio = cabeca ? cabeca.split(":") : [];
  const fim = cauda ? cauda.split(":") : [];
  const grupos = cauda === undefined
    ? inicio
    : [...inicio, ...Array(Math.max(0, 8 - inicio.length - fim.length)).fill("0"), ...fim];
  return `${grupos.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

/**
 * Conta a consulta por IP em cada consultório ANTES de conferir o código.
 * Devolve a resposta 429 quando passou do limite, ou null para seguir.
 */
async function limiteDeConsulta(c: Context, tenant: string) {
  const espera = await tentar([[`consulta:${tenant}:${ipDoLimite(c)}`, LIMITE_CONSULTA]]);
  return espera > 0 ? c.json({ error: mensagemBloqueio(espera) }, 429) : null;
}

const MSG_CODIGO_ANTIGO =
  "Este código é do formato antigo e não vale mais por aqui. Fale com o consultório para consultar, cancelar ou remarcar a sessão.";

/** Código antigo (sem o sufixo aleatório) não passa nas rotas públicas. */
function codigoAntigo(c: Context, identifier: string) {
  return codigoPublicoValido(identifier.trim().toUpperCase())
    ? null
    : c.json({ error: MSG_CODIGO_ANTIGO, codigo_antigo: true }, 400);
}

/** O agendamento só é do pedido quando o código (formato novo) E o telefone batem. */
async function agendamentoDoPaciente(tenant: string, identifier: string, telefone: string): Promise<BookingRow | null> {
  identifier = identifier.trim().toUpperCase();
  if (!codigoPublicoValido(identifier) || !isValidPhoneBR(telefone)) return null;
  const booking = await getBookingByIdentifier(tenant, identifier);
  if (!booking || booking.paciente_phone !== telefone) return null;
  return booking;
}

/** Compara a chave do termo sem atalho por posição. */
function mesmaChave(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

publicRoutes.get("/api/public/consultorio", async (c) => {
  await ensureSeeded();
  const tenant = tenantId(c);
  const settings = await getSettings(tenant);
  const consultorioNome = await nomeDaLoja(tenant, settings, c.env as Record<string, unknown> | undefined);
  const plano = await visaoPlano(tenant, instante(c.env));
  return c.json({
    tenant,
    nome: consultorioNome,
    whatsapp: settings.whatsapp,
    endereco: settings.endereco,
    horarios: settings.horarios,
    mostrar_marca: plano.mostrar_marca,
    marca: plano.mostrar_marca ? plano.marca : "",
    aceita_novas_sessoes: plano.aceita_novas_sessoes,
    pix: {
      configurado: pixDaLoja(settings, tenant, c.env as Record<string, unknown> | undefined, consultorioNome) !== null,
    },
  });
});

publicRoutes.get("/api/public/sessoes", async (c) => {
  await ensureSeeded();
  const tenant = tenantId(c);
  const rows = await query(
    "SELECT id, name, description, duration, price, capacidade, color, category FROM sessoes WHERE tenant_id = ? ORDER BY name",
    [tenant],
  );
  return c.json({ sessoes: rows });
});

publicRoutes.get("/api/public/psicologos", async (c) => {
  await ensureSeeded();
  const tenant = tenantId(c);
  const rows = await query(
    "SELECT id, name, title, crp, color FROM psicologos WHERE tenant_id = ? ORDER BY name",
    [tenant],
  );
  return c.json({ psicologos: rows });
});

publicRoutes.get("/api/public/pacotes", async (c) => {
  await ensureSeeded();
  const tenant = tenantId(c);
  const rows = await query(
    "SELECT id, nome, sessoes_inclusas, preco, validade_dias FROM pacotes WHERE tenant_id = ? AND ativo = 1 ORDER BY preco",
    [tenant],
  );
  return c.json({ pacotes: rows });
});

/**
 * Horários livres de um dia, para uma sessão e um psicólogo.
 * `psicologo_id=0` = qualquer psicólogo: o slot vale quando algum
 * psicólogo tem vaga. Cada slot traz vagas_restantes e psicologos livres.
 */
publicRoutes.get("/api/public/disponibilidade", async (c) => {
  await ensureSeeded();
  const tenant = tenantId(c);
  const sessaoId = Number(c.req.query("sessao_id") ?? 0);
  const psicologoId = Number(c.req.query("psicologo_id") ?? 0);
  const data = c.req.query("data") ?? "";
  if (!Number.isInteger(sessaoId) || sessaoId <= 0) return c.json({ error: "Escolha a sessão." }, 400);
  if (!isValidDateBR(data)) return c.json({ error: "Data inválida." }, 400);
  const sessao = await get<{ id: number; name: string; duration: number; price: number; capacidade: number }>(
    "SELECT id, name, duration, price, capacidade FROM sessoes WHERE id = ? AND tenant_id = ?",
    [sessaoId, tenant],
  );
  if (!sessao) return c.json({ error: "Sessão não encontrada." }, 404);
  const settings = await getSettings(tenant);
  const dia = horarioDoDia(settings, data);
  if (!dia) return c.json({ sessao, data, horarios: [] });
  const psicologos = psicologoId > 0
    ? await query<{ id: number; name: string }>(
        "SELECT id, name FROM psicologos WHERE id = ? AND tenant_id = ?", [psicologoId, tenant],
      )
    : await query<{ id: number; name: string }>(
        "SELECT id, name FROM psicologos WHERE tenant_id = ? ORDER BY name", [tenant],
      );
  if (psicologos.length === 0) return c.json({ error: "Psicólogo não encontrado." }, 404);
  const now = new Date();
  const antecedenciaMs = settings.antecedencia_minima_min * 60 * 1000;
  const inicioMin = Number(dia.inicio.slice(0, 2)) * 60 + Number(dia.inicio.slice(3, 5));
  const fimMin = Number(dia.fim.slice(0, 2)) * 60 + Number(dia.fim.slice(3, 5));
  const passo = Math.max(15, settings.intervalo_min);
  const horarios: Array<{ hora: string; vagas_restantes: number; psicologos: Array<{ id: number; name: string }> }> = [];
  for (let start = inicioMin; start + sessao.duration <= fimMin; start += passo) {
    const hora = minutesToTime(start);
    const [y, m, d] = data.split("-").map(Number);
    const [hh, mm] = hora.split(":").map(Number);
    const slot = new Date(y, m - 1, d, hh, mm, 0, 0);
    if (slot.getTime() - now.getTime() < antecedenciaMs) continue;
    const livres: Array<{ id: number; name: string }> = [];
    let vagas = 0;
    for (const prof of psicologos) {
      if (await isFolga(tenant, prof.id, data)) continue;
      const ocupadas = await vagasOcupadas(tenant, sessao.id, prof.id, data, hora);
      if (ocupadas < sessao.capacidade) {
        livres.push(prof);
        vagas = Math.max(vagas, sessao.capacidade - ocupadas);
      }
    }
    if (livres.length > 0) horarios.push({ hora, vagas_restantes: vagas, psicologos: livres });
  }
  return c.json({ sessao, data, horarios });
});

publicRoutes.post("/api/public/agendamentos", async (c) => {
  await ensureSeeded();
  const tenant = tenantId(c);
  const body = await c.req.json().catch(() => null) as {
    nome?: string; telefone?: string; email?: string; sessao_id?: number;
    psicologo_id?: number; data?: string; hora?: string; observacoes?: string;
    termo_aceito?: boolean;
  } | null;
  if (!body) return c.json({ error: "Dados inválidos." }, 400);
  let psicologoId = Number(body.psicologo_id ?? 0);
  if (psicologoId === 0) {
    const sessao = await get<{ capacidade: number }>(
      "SELECT capacidade FROM sessoes WHERE id = ? AND tenant_id = ?", [Number(body.sessao_id ?? 0), tenant],
    );
    if (!sessao) return c.json({ error: "Escolha a sessão." }, 400);
    const psicologos = await query<{ id: number }>(
      "SELECT id FROM psicologos WHERE tenant_id = ? ORDER BY id", [tenant],
    );
    let escolhido = 0;
    for (const prof of psicologos) {
      if (await isFolga(tenant, prof.id, String(body.data ?? ""))) continue;
      const ocupadas = await vagasOcupadas(tenant, Number(body.sessao_id), prof.id, String(body.data ?? ""), String(body.hora ?? ""));
      if (ocupadas < sessao.capacidade) { escolhido = prof.id; break; }
    }
    if (!escolhido) return c.json({ error: "Sem vaga neste horário." }, 409);
    psicologoId = escolhido;
  }
  const result = await createBooking(
    {
      tenant,
      nome: body.nome ?? "",
      telefone: body.telefone ?? "",
      email: body.email ?? "",
      sessaoId: Number(body.sessao_id ?? 0),
      psicologoId,
      data: String(body.data ?? ""),
      hora: String(body.hora ?? ""),
      observacoes: body.observacoes ?? "",
      termoAceito: body.termo_aceito === true,
      origem: "agendamento_publico",
      // Por IP em cada consultório, contado só com o pedido já validado e
      // antes de gravar; sem teto global por consultório (que deixaria
      // qualquer um de fora travar a agenda de um consultório).
      antesDeGravar: () => tentar([[`pub:${tenant}:${ipDoLimite(c)}`, LIMITE_PUBLICO]]),
    },
    (c.env ?? {}) as Record<string, unknown>,
  );
  if (!result.ok) {
    if (result.esperaSegundos) return c.json({ error: mensagemBloqueio(result.esperaSegundos) }, 429);
    return c.json({ error: result.error }, result.codigo === "plano" ? 403 : 400);
  }
  const settings = await getSettings(tenant);
  const consultorioNome = await nomeDaLoja(tenant, settings, c.env as Record<string, unknown> | undefined);
  const apt = await carregarAgendamentoFila(tenant, result.bookingId!);
  if (apt) await gerarFilaParaAgendamento(tenant, consultorioNome, apt, settings.lembrete_janelas);
  const booking = await getBookingByIdentifier(tenant, result.identifier!);
  const plano = await visaoPlano(tenant, instante(c.env));
  return c.json({
    ok: true,
    identifier: result.identifier,
    mostrar_marca: plano.mostrar_marca,
    marca: plano.mostrar_marca ? plano.marca : "",
    lista_espera: result.listaEspera,
    // Sempre "avulso" pela agenda pública (o crédito é aplicado pelo
    // consultório): a resposta não diz se o telefone tem pacote.
    credito_origem: result.creditoOrigem,
    total: result.total,
    sinal_valor: result.sinalValor,
    sinal_pix: result.sinalPix ?? "",
    pix_payload: result.pixPayload ?? "",
    // Só aqui volta o tipo de sessão: quem agendou acabou de escolher. Sem
    // o estado do termo: a resposta é igual para telefone novo ou de paciente.
    booking: booking ? { ...agendamentoPublico(booking), sessao_name: booking.sessao_name } : null,
  }, 201);
});

// Consulta do próprio agendamento: telefone E código (SES-N-XXXXXXX). Só com o
// telefone, qualquer pessoa descobriria que alguém é paciente de psicologia.
publicRoutes.get("/api/public/meus-agendamentos", async (c) => {
  await ensureSeeded();
  const tenant = tenantId(c);
  const telefone = digitsOnly(c.req.query("telefone") ?? "");
  const codigo = String(c.req.query("codigo") ?? "").trim().toUpperCase();
  if (!isValidPhoneBR(telefone)) return c.json({ error: "Informe o telefone com DDD." }, 400);
  if (!codigo) return c.json({ error: "Informe o código do agendamento." }, 400);
  const antigo = codigoAntigo(c, codigo);
  if (antigo) return antigo;
  const barrado = await limiteDeConsulta(c, tenant);
  if (barrado) return barrado;
  const booking = await agendamentoDoPaciente(tenant, codigo, telefone);
  if (!booking) return c.json({ agendamentos: [] });
  return c.json({ agendamentos: [agendamentoPublico(booking)] });
});

/**
 * Termo de consentimento dado pelo próprio paciente, pelo link que o
 * consultório manda a ele (agendamento do painel, ou da agenda pública com
 * telefone que já era paciente: nos dois o termo nasce pendente). Exige
 * código, telefone, a `chave` do termo (só o painel mostra) e
 * `termo_aceito: true`; grava data, hora e a origem do aceite.
 */
publicRoutes.post("/api/public/agendamentos/:id/termo", async (c) => {
  await ensureSeeded();
  const tenant = tenantId(c as never);
  const body = await c.req.json().catch(() => null) as { telefone?: string; termo_aceito?: boolean; chave?: string } | null;
  const telefone = digitsOnly(body?.telefone ?? "");
  const chave = String(body?.chave ?? "").trim().toLowerCase();
  if (!isValidPhoneBR(telefone)) return c.json({ error: "Informe o telefone com DDD." }, 400);
  if (body?.termo_aceito !== true) return c.json({ error: "Marque o termo de consentimento para aceitar." }, 400);
  if (!chave) return c.json({ error: "Abra o link do termo que o consultório enviou." }, 400);
  const barrado = await limiteDeConsulta(c, tenant);
  if (barrado) return barrado;
  // Aqui o código antigo vale: o segredo é a chave, não o número.
  const booking = await getBookingByIdentifier(tenant, c.req.param("id").trim().toUpperCase());
  const naoAchado = () => c.json({ error: "Agendamento não encontrado. Confira o link que o consultório enviou." }, 404);
  if (!booking || booking.paciente_phone !== telefone) return naoAchado();
  const guardada = await get<{ termo_chave: string }>(
    "SELECT termo_chave FROM agendamentos WHERE id = ? AND tenant_id = ?", [booking.id, tenant],
  );
  if (!mesmaChave(chave, guardada?.termo_chave ?? "")) return naoAchado();
  await run(
    `UPDATE agendamentos SET termo_aceito = 1, termo_aceito_em = datetime('now'), termo_origem = 'link_do_consultorio',
       updated_at = datetime('now')
     WHERE id = ? AND tenant_id = ? AND termo_aceito = 0`,
    [booking.id, tenant],
  );
  return c.json({ ok: true, booking: agendamentoPublico(await getBookingByIdentifier(tenant, booking.identifier)) });
});

publicRoutes.post("/api/public/agendamentos/:id/cancelar", async (c) => {
  await ensureSeeded();
  const tenant = tenantId(c);
  const identifier = c.req.param("id");
  const body = await c.req.json().catch(() => null) as { telefone?: string } | null;
  const telefone = digitsOnly(body?.telefone ?? "");
  if (!isValidPhoneBR(telefone)) return c.json({ error: "Informe o telefone com DDD." }, 400);
  const antigo = codigoAntigo(c, identifier);
  if (antigo) return antigo;
  const barrado = await limiteDeConsulta(c, tenant);
  if (barrado) return barrado;
  const booking = await agendamentoDoPaciente(tenant, identifier, telefone);
  if (!booking) return c.json({ error: "Agendamento não encontrado." }, 404);
  if (booking.status === "concluido" || booking.status === "cancelado") {
    return c.json({ error: "Este agendamento não pode ser cancelado." }, 400);
  }
  await cancelBooking(tenant, booking.id);
  await promoverListaEspera(tenant, booking.sessao_id, booking.psicologo_id, booking.scheduled_date, booking.start_time);
  return c.json({ ok: true });
});

publicRoutes.post("/api/public/agendamentos/:id/remarcar", async (c) => {
  await ensureSeeded();
  const tenant = tenantId(c);
  const identifier = c.req.param("id");
  const body = await c.req.json().catch(() => null) as {
    telefone?: string; data?: string; hora?: string; psicologo_id?: number;
  } | null;
  const telefone = digitsOnly(body?.telefone ?? "");
  if (!isValidPhoneBR(telefone)) return c.json({ error: "Informe o telefone com DDD." }, 400);
  if (!isValidDateBR(String(body?.data ?? ""))) return c.json({ error: "Data inválida." }, 400);
  const antigo = codigoAntigo(c, identifier);
  if (antigo) return antigo;
  const barrado = await limiteDeConsulta(c, tenant);
  if (barrado) return barrado;
  const booking = await agendamentoDoPaciente(tenant, identifier, telefone);
  if (!booking) return c.json({ error: "Agendamento não encontrado." }, 404);
  if (booking.status === "concluido" || booking.status === "cancelado") {
    return c.json({ error: "Este agendamento não pode ser remarcado." }, 400);
  }
  const psicologoId = Number(body?.psicologo_id ?? booking.psicologo_id);
  // O psicólogo do corpo tem de ser deste consultório.
  const psicologo = await get<{ id: number }>(
    "SELECT id FROM psicologos WHERE id = ? AND tenant_id = ?", [psicologoId, tenant],
  );
  if (!psicologo) return c.json({ error: "Psicólogo não encontrado." }, 400);
  if (!isValidTimeBR(String(body?.hora ?? ""))) return c.json({ error: "Hora inválida." }, 400);
  const sessao = await get<{ duration: number; capacidade: number }>(
    "SELECT duration, capacidade FROM sessoes WHERE id = ? AND tenant_id = ?", [booking.sessao_id, tenant],
  );
  if (!sessao) return c.json({ error: "Sessão não encontrada." }, 404);
  const settings = await getSettings(tenant);
  const dia = horarioDoDia(settings, String(body!.data));
  if (!dia) return c.json({ error: "O consultório não abre neste dia." }, 400);
  const hora = String(body!.hora ?? "");
  if (hora < dia.inicio || hora >= dia.fim) return c.json({ error: "Horário fora do funcionamento." }, 400);
  const fimHora = minutesToTime(Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3, 5)) + sessao.duration);
  if (fimHora > dia.fim) return c.json({ error: "A sessão termina depois do fechamento." }, 400);
  if (await isFolga(tenant, psicologoId, String(body!.data))) {
    return c.json({ error: "O psicólogo não atende neste dia." }, 400);
  }
  const ocupadas = await vagasOcupadas(tenant, booking.sessao_id, psicologoId, String(body!.data), hora);
  if (ocupadas >= sessao.capacidade) return c.json({ error: "Sem vaga neste horário." }, 409);
  const old = { sessao_id: booking.sessao_id, psicologo_id: booking.psicologo_id, date: booking.scheduled_date, time: booking.start_time };
  await run(
    "UPDATE agendamentos SET scheduled_date = ?, start_time = ?, end_time = ?, psicologo_id = ?, updated_at = datetime('now') WHERE id = ? AND tenant_id = ?",
    [String(body!.data), hora, fimHora, psicologoId, booking.id, tenant],
  );
  await limparFilaPendente(tenant, booking.id);
  const apt = await carregarAgendamentoFila(tenant, booking.id);
  if (apt) await gerarFilaParaAgendamento(tenant, await nomeDaLoja(tenant, settings, c.env as Record<string, unknown> | undefined), apt, settings.lembrete_janelas);
  await promoverListaEspera(tenant, old.sessao_id, old.psicologo_id, old.date, old.time);
  const updated = await getBookingByIdentifier(tenant, booking.identifier);
  return c.json({ ok: true, booking: agendamentoPublico(updated) });
});

publicRoutes.get("/api/public/auth-config", async (c) => {
  const tenant = tenantId(c);
  const settings = await getSettings(tenant);
  return c.json({
    tenant,
    google: true,
    emailSenha: true,
    pin: true,
    consultorioNome: await nomeDaLoja(tenant, settings, c.env as Record<string, unknown> | undefined),
  });
});

publicRoutes.get("/api/public/tenant", async (c) => {
  const tenant = tenantId(c);
  const row = await get<{ nome: string; whatsapp: string }>(
    "SELECT nome, whatsapp FROM tenants WHERE tenant_id = ?", [tenant],
  ).catch(() => null);
  return c.json({ tenant, nome: row?.nome ?? "", whatsapp: row?.whatsapp ?? "" });
});
