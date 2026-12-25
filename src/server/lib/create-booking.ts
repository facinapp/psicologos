/**
 * Criação de agendamento — a regra de negócio central do consultório.
 *
 * Valida: nome, telefone com DDD, sessão, psicólogo, data e hora e, na
 * agenda pública, o termo de consentimento marcado pelo próprio paciente
 * (gravado com data e hora). Pelo painel, o agendamento nasce com o termo
 * pendente: o consultório nunca aceita o termo no lugar do paciente.
 * Resolve o paciente pelo telefone (cria quando não
 * existe). Verifica capacidade da sessão: horário ocupado -> lista de espera.
 * Resolve o pagamento da sessão, nesta ordem: crédito de pacote válido ->
 * assinatura ativa com sessões no mês -> avulso (preço da sessão). Crédito de
 * pacote ou assinatura só sai sozinho pelo painel: pela agenda pública, quem
 * digita o telefone de um paciente gastaria o crédito dele e descobriria que
 * ele tem pacote. Lá todo agendamento é avulso, e o consultório aplica o
 * crédito depois (`usarCredito`). Pelo mesmo motivo, paciente já cadastrado
 * que agenda pela agenda pública fica com o termo pendente (o aceite seria
 * de quem digitou o telefone, não necessariamente dele). Sinal via
 * Pix conforme as configurações, na chave Pix do próprio consultório (sem
 * chave, o agendamento segue com sinal_status=isento). FACIN_PIX_* do Worker
 * só vale para o tenant piloto.
 */
import { get, query, run } from "../db.ts";
import { digitsOnly, isValidDateBR, isValidTimeBR, isValidPhoneBR, minutesToTime } from "../../shared/format.ts";
import { nextBookingIdentifier } from "./identifiers.ts";
import { getSettings, horarioDoDia, isFolga, pixDaLoja, nomeDaLoja, type Settings } from "./settings.ts";
import { vagasOcupadas } from "./bookings.ts";
import { calcularSinal, mesDe } from "./retencao.ts";
import { buildPixPayload } from "../core/pix.ts";
import { instante, podeCriarSessao } from "./plano.ts";

export interface CreateBookingInput {
  tenant: string;
  nome: string;
  telefone: string;
  email?: string;
  sessaoId: number;
  psicologoId: number;
  data: string;
  hora: string;
  observacoes?: string;
  /** O paciente marcou o termo ele mesmo (agenda pública). Pelo painel, sempre false. */
  termoAceito: boolean;
  origem?: string;
  /**
   * Chamado com o pedido já validado, logo antes de gravar (o limite da
   * agenda pública: erro de formulário não conta). Devolve 0 para seguir ou
   * os segundos de espera (o agendamento não é gravado).
   */
  antesDeGravar?: () => Promise<number>;
}

export interface CreateBookingResult {
  ok: boolean;
  error?: string;
  /** Barrado por `antesDeGravar`: segundos de espera. */
  esperaSegundos?: number;
  bookingId?: number;
  codigo?: "plano";
  identifier?: string;
  pacienteId?: number;
  listaEspera?: boolean;
  creditoOrigem?: string;
  total?: number;
  sinalValor?: number;
  sinalPix?: string;
  pixPayload?: string;
}

interface SessãoRow {
  id: number;
  name: string;
  duration: number;
  price: number;
  capacidade: number;
}

interface PsicólogoRow {
  id: number;
  name: string;
  comissao_percent: number;
}

export function isPastDateTime(dateISO: string, timeHHMM: string, now: Date): boolean {
  const [y, m, d] = dateISO.split("-").map(Number);
  const [hh, mm] = timeHHMM.split(":").map(Number);
  const slot = new Date(y, m - 1, d, hh, mm, 0, 0);
  return slot.getTime() < now.getTime();
}

/** Quantas sessoes o paciente já usou da assinatura neste mês. */
async function assinaturaUsoNoMes(tenant: string, pacienteId: number, mes: string): Promise<number> {
  const row = await get<{ count: number }>(
    `SELECT COUNT(*) as count FROM agendamentos
     WHERE tenant_id = ? AND paciente_id = ? AND credito_origem = 'assinatura'
       AND status IN ('agendado', 'confirmado', 'concluido') AND substr(scheduled_date, 1, 7) = ?`,
    [tenant, pacienteId, mes],
  );
  return row?.count ?? 0;
}

/** Pacote válido do paciente com créditos (o mais antigo primeiro). */
async function pacoteComCredito(tenant: string, pacienteId: number, hojeISO: string): Promise<{ id: number; creditos_restantes: number } | null> {
  const rows = await query<{ id: number; creditos_restantes: number }>(
    `SELECT id, creditos_restantes FROM pacotes_pacientes
     WHERE tenant_id = ? AND paciente_id = ? AND creditos_restantes > 0 AND valido_ate >= ?
     ORDER BY comprado_em ASC, id ASC LIMIT 1`,
    [tenant, pacienteId, hojeISO],
  );
  return rows[0] ?? null;
}

/** Assinatura ativa do paciente com sessoes restantes no mês. */
async function assinaturaComSessões(tenant: string, pacienteId: number, mes: string): Promise<{ id: number; sessoes_mes: number } | null> {
  const rows = await query<{ id: number; sessoes_mes: number }>(
    `SELECT id, sessoes_mes FROM assinaturas
     WHERE tenant_id = ? AND paciente_id = ? AND ativa = 1 ORDER BY inicio DESC LIMIT 1`,
    [tenant, pacienteId],
  );
  const assinatura = rows[0];
  if (!assinatura) return null;
  if (assinatura.sessoes_mes === 0) return assinatura;
  const usados = await assinaturaUsoNoMes(tenant, pacienteId, mes);
  return usados < assinatura.sessoes_mes ? assinatura : null;
}

export async function createBooking(
  input: CreateBookingInput,
  env: Record<string, unknown>,
  now: Date = new Date(),
): Promise<CreateBookingResult> {
  const agora = instante(env, now);
  const tenant = input.tenant;
  const trava = await podeCriarSessao(tenant, agora);
  if (!trava.ok) return { ok: false, codigo: "plano", error: trava.error };
  const nome = (input.nome ?? "").trim();
  const telefone = digitsOnly(input.telefone ?? "");
  if (nome.length < 2) return { ok: false, error: "Informe o nome completo." };
  if (!isValidPhoneBR(telefone)) return { ok: false, error: "Informe o telefone com DDD." };
  const peloPainel = input.origem === "painel";
  if (!peloPainel && !input.termoAceito) return { ok: false, error: "É preciso aceitar o termo de consentimento." };
  const termoAceito = !peloPainel && input.termoAceito === true;
  if (!Number.isInteger(input.sessaoId) || input.sessaoId <= 0) return { ok: false, error: "Escolha a sessao." };
  if (!Number.isInteger(input.psicologoId) || input.psicologoId <= 0) return { ok: false, error: "Escolha o psicólogo." };
  if (!isValidDateBR(input.data)) return { ok: false, error: "Data inválida." };
  if (!isValidTimeBR(input.hora)) return { ok: false, error: "Hora inválida." };

  const sessao = await get<SessãoRow>(
    "SELECT id, name, duration, price, capacidade FROM sessoes WHERE id = ? AND tenant_id = ?",
    [input.sessaoId, tenant],
  );
  if (!sessao) return { ok: false, error: "Sessão não encontrada." };
  const psicologo = await get<PsicólogoRow>(
    "SELECT id, name, comissao_percent FROM psicologos WHERE id = ? AND tenant_id = ?",
    [input.psicologoId, tenant],
  );
  if (!psicologo) return { ok: false, error: "Psicólogo não encontrado." };

  const settings: Settings = await getSettings(tenant);
  const dia = horarioDoDia(settings, input.data);
  if (!dia) return { ok: false, error: "O consultório não abre neste dia." };
  if (input.hora < dia.inicio || input.hora >= dia.fim) {
    return { ok: false, error: `Horário fora do funcionamento (${dia.inicio} às ${dia.fim}).` };
  }
  const fimHora = minutesToTime(
    Number(input.hora.slice(0, 2)) * 60 + Number(input.hora.slice(3, 5)) + sessao.duration,
  );
  if (fimHora > dia.fim) return { ok: false, error: "A sessao termina depois do fechamento." };
  if (await isFolga(tenant, psicologo.id, input.data)) {
    return { ok: false, error: "O psicologo não atende neste dia." };
  }
  if (isPastDateTime(input.data, input.hora, agora)) {
    return { ok: false, error: "Escolha um horário no futuro." };
  }
  const antecedenciaMs = settings.antecedencia_minima_min * 60 * 1000;
  const [y, m, d] = input.data.split("-").map(Number);
  const [hh, mm] = input.hora.split(":").map(Number);
  const slot = new Date(y, m - 1, d, hh, mm, 0, 0);
  if (slot.getTime() - agora.getTime() < antecedenciaMs) {
    return { ok: false, error: `Agende com pelo menos ${settings.antecedencia_minima_min} min de antecedência.` };
  }

  if (input.antesDeGravar) {
    const espera = await input.antesDeGravar();
    if (espera > 0) return { ok: false, esperaSegundos: espera, error: "Muitas tentativas." };
  }

  let paciente = await get<{ id: number; name: string; assinante: number }>(
    "SELECT id, name, assinante FROM pacientes WHERE tenant_id = ? AND phone = ?",
    [tenant, telefone],
  );
  const pacienteJaCadastrado = paciente !== null;
  if (!paciente) {
    const res = await run(
      "INSERT INTO pacientes (tenant_id, name, email, phone) VALUES (?, ?, ?, ?)",
      [tenant, nome, (input.email ?? "").trim(), telefone],
    );
    paciente = { id: Number(res.lastInsertRowid), name: nome, assinante: 0 };
  } else if (paciente.name !== nome && peloPainel) {
    // Só o consultório corrige o nome de um paciente já cadastrado. Pela
    // agenda pública, quem digita o telefone de outra pessoa não troca o nome dela.
    await run("UPDATE pacientes SET name = ? WHERE id = ? AND tenant_id = ?", [nome, paciente.id, tenant]);
  }

  const ocupadas = await vagasOcupadas(tenant, sessao.id, psicologo.id, input.data, input.hora);
  const listaEspera = ocupadas >= sessao.capacidade;

  const hojeISO = agora.toISOString().slice(0, 10);
  const mes = mesDe(input.data);
  let creditoOrigem = "avulso";
  let total = sessao.price;
  let pacoteUsado: { id: number; creditos_restantes: number } | null = null;
  if (!listaEspera && peloPainel) {
    pacoteUsado = await pacoteComCredito(tenant, paciente.id, hojeISO);
    if (pacoteUsado) {
      creditoOrigem = "pacote";
      total = 0;
    } else {
      const assinatura = await assinaturaComSessões(tenant, paciente.id, mes);
      if (assinatura) {
        creditoOrigem = "assinatura";
        total = 0;
      }
    }
  }

  const sinalValor = total > 0 ? calcularSinal(settings.sinal_tipo, settings.sinal_valor, total) : 0;
  const pix = sinalValor > 0 ? pixDaLoja(settings, tenant, env, await nomeDaLoja(tenant, settings, env)) : null;
  let sinalPix = "";
  let pixPayload = "";
  if (pix) {
    pixPayload = buildPixPayload({ chave: pix.chave, nome: pix.nome, cidade: pix.cidade, valor: sinalValor });
    sinalPix = pixPayload;
  }
  const sinalStatus = sinalValor <= 0 ? "isento" : pixPayload ? "pendente" : "isento";

  // Termo da agenda pública só vale para paciente novo: num telefone já
  // cadastrado, o aceite fica pendente até o paciente aceitar pelo link do
  // consultório (que leva a `termo_chave`, nunca mostrada a quem agendou).
  // A resposta pública não diz qual dos dois aconteceu.
  const termoGravado = termoAceito && !pacienteJaCadastrado;
  const identifier = await nextBookingIdentifier();
  const statusPlanejado = listaEspera ? "lista_espera" : "agendado";
  // A vaga é conferida de novo na própria instrução que grava: dois pedidos
  // ao mesmo tempo para a última vaga não passam os dois (o segundo vai para
  // a lista de espera).
  const res = await run(
    `INSERT INTO agendamentos (tenant_id, identifier, paciente_id, sessao_id, psicologo_id, scheduled_date, start_time, end_time, status, origem, observacoes, termo_aceito, termo_aceito_em, termo_origem, termo_chave, total, credito_origem, sinal_valor, sinal_status, sinal_pix)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?,
       CASE WHEN (SELECT COUNT(*) FROM agendamentos
                  WHERE tenant_id = ? AND sessao_id = ? AND psicologo_id = ? AND scheduled_date = ? AND start_time = ?
                    AND status IN ('agendado', 'confirmado', 'concluido')) >= ? THEN 'lista_espera' ELSE 'agendado' END,
       ?, ?, ?, CASE WHEN ? = 1 THEN datetime('now') ELSE '' END, ?, lower(hex(randomblob(16))), ?, ?, ?, ?, ?`,
    [tenant, identifier, paciente.id, sessao.id, psicologo.id, input.data, input.hora, fimHora,
     tenant, sessao.id, psicologo.id, input.data, input.hora, sessao.capacidade,
     input.origem ?? "agendamento_publico", (input.observacoes ?? "").trim(), termoGravado ? 1 : 0, termoGravado ? 1 : 0,
     termoGravado ? "agenda_publica" : "",
     total, creditoOrigem,
     sinalValor, sinalStatus, sinalPix],
  );
  const bookingId = Number(res.lastInsertRowid);
  const gravado = await get<{ status: string }>(
    "SELECT status FROM agendamentos WHERE id = ? AND tenant_id = ?", [bookingId, tenant],
  );
  const status = gravado?.status ?? statusPlanejado;
  const final = { listaEspera: status === "lista_espera", creditoOrigem, total, sinalValor, sinalPix, pixPayload };
  // Crédito só sai do pacote se a vaga ficou e se ainda havia crédito na
  // hora de gastar (`creditos_restantes > 0` na mesma instrução).
  let creditoGasto = false;
  if (pacoteUsado && status !== "lista_espera") {
    const gasto = await run(
      "UPDATE pacotes_pacientes SET creditos_restantes = creditos_restantes - 1 WHERE id = ? AND tenant_id = ? AND creditos_restantes > 0",
      [pacoteUsado.id, tenant],
    );
    creditoGasto = (gasto.changes ?? 0) > 0;
    if (creditoGasto) {
      await run("UPDATE agendamentos SET credito_pacote_id = ? WHERE id = ? AND tenant_id = ?", [pacoteUsado.id, bookingId, tenant]);
    }
  }
  if (creditoOrigem !== "avulso" && (status === "lista_espera" || (pacoteUsado && !creditoGasto))) {
    // A vaga ou o crédito foram para outro pedido no meio do caminho: a
    // sessão fica avulsa, e o consultório cobra ou aplica o crédito depois.
    await run(
      `UPDATE agendamentos SET credito_origem = 'avulso', total = ?, sinal_valor = 0, sinal_status = 'isento', sinal_pix = ''
       WHERE id = ? AND tenant_id = ?`,
      [sessao.price, bookingId, tenant],
    );
    Object.assign(final, { creditoOrigem: "avulso", total: sessao.price, sinalValor: 0, sinalPix: "", pixPayload: "" });
  }
  return {
    ok: true,
    bookingId,
    identifier,
    pacienteId: paciente.id,
    ...final,
  };
}

/**
 * O consultório aplica o crédito de pacote ou assinatura do paciente a um
 * agendamento avulso (feito pela agenda pública). Gasta 1 crédito do pacote
 * mais antigo válido ou conta na assinatura do mês; o total vira 0 e um sinal
 * ainda pendente deixa de ser cobrado.
 */
export async function usarCredito(
  tenant: string, bookingId: number, agora: Date = new Date(),
): Promise<{ ok: true; creditoOrigem: "pacote" | "assinatura" } | { ok: false; error: string }> {
  const booking = await get<{ id: number; status: string; credito_origem: string; paciente_id: number; scheduled_date: string; sinal_status: string; total: number }>(
    "SELECT id, status, credito_origem, paciente_id, scheduled_date, sinal_status, total FROM agendamentos WHERE id = ? AND tenant_id = ?",
    [bookingId, tenant],
  );
  if (!booking) return { ok: false, error: "Agendamento não encontrado." };
  if (booking.status !== "agendado" && booking.status !== "confirmado") {
    return { ok: false, error: "Só dá para usar crédito em agendamento ativo." };
  }
  if (booking.credito_origem !== "avulso") return { ok: false, error: "Este agendamento já usa crédito." };
  const sinal = booking.sinal_status === "pendente" ? ", sinal_status = 'isento', sinal_valor = 0, sinal_pix = ''" : "";
  // Primeiro marca o agendamento, só se ainda está avulso e ativo (numa
  // instrução): dois cliques ao mesmo tempo não gastam dois créditos.
  const marcar = (origem: "pacote" | "assinatura") => run(
    `UPDATE agendamentos SET credito_origem = ?, total = 0${sinal}, updated_at = datetime('now')
     WHERE id = ? AND tenant_id = ? AND credito_origem = 'avulso' AND status IN ('agendado', 'confirmado')`,
    [origem, booking.id, tenant],
  );
  const desfazer = () => run(
    `UPDATE agendamentos SET credito_origem = 'avulso', total = ?, updated_at = datetime('now') WHERE id = ? AND tenant_id = ?`,
    [booking.total, booking.id, tenant],
  );
  const pacote = await pacoteComCredito(tenant, booking.paciente_id, agora.toISOString().slice(0, 10));
  if (pacote) {
    if (!(await marcar("pacote")).changes) return { ok: false, error: "Este agendamento já usa crédito." };
    const gasto = await run(
      "UPDATE pacotes_pacientes SET creditos_restantes = creditos_restantes - 1 WHERE id = ? AND tenant_id = ? AND creditos_restantes > 0",
      [pacote.id, tenant],
    );
    if (gasto.changes) {
      await run("UPDATE agendamentos SET credito_pacote_id = ? WHERE id = ? AND tenant_id = ?", [pacote.id, booking.id, tenant]);
      return { ok: true, creditoOrigem: "pacote" };
    }
    await desfazer();
  }
  const assinatura = await assinaturaComSessões(tenant, booking.paciente_id, mesDe(booking.scheduled_date));
  if (!assinatura) return { ok: false, error: "O paciente não tem pacote nem assinatura com sessões disponíveis." };
  if (!(await marcar("assinatura")).changes) return { ok: false, error: "Este agendamento já usa crédito." };
  return { ok: true, creditoOrigem: "assinatura" };
}

/** Cancela um agendamento e devolve o crédito (ao pacote de onde ele saiu). */
export async function cancelBooking(tenant: string, bookingId: number): Promise<boolean> {
  const booking = await get<{ id: number; status: string; credito_origem: string; credito_pacote_id: number; paciente_id: number; sessao_id: number; psicologo_id: number; scheduled_date: string; start_time: string }>(
    "SELECT id, status, credito_origem, credito_pacote_id, paciente_id, sessao_id, psicologo_id, scheduled_date, start_time FROM agendamentos WHERE id = ? AND tenant_id = ?",
    [bookingId, tenant],
  );
  if (!booking || booking.status === "concluido" || booking.status === "cancelado") return false;
  // Só quem de fato mudou o status devolve o crédito: dois cancelamentos ao
  // mesmo tempo não devolvem dois.
  const mudou = await run(
    "UPDATE agendamentos SET status = 'cancelado', updated_at = datetime('now') WHERE id = ? AND tenant_id = ? AND status NOT IN ('concluido', 'cancelado')",
    [bookingId, tenant],
  );
  if (!mudou.changes) return false;
  if (booking.credito_origem === "pacote") {
    // O crédito volta ao pacote de onde saiu; agendamento antigo (sem o
    // registro) devolve ao pacote mais recente, como antes.
    const pacote = await get<{ id: number }>(
      Number(booking.credito_pacote_id) > 0
        ? "SELECT id FROM pacotes_pacientes WHERE tenant_id = ? AND paciente_id = ? AND id = ?"
        : `SELECT id FROM pacotes_pacientes WHERE tenant_id = ? AND paciente_id = ?
           ORDER BY comprado_em DESC, id DESC LIMIT 1`,
      Number(booking.credito_pacote_id) > 0 ? [tenant, booking.paciente_id, booking.credito_pacote_id] : [tenant, booking.paciente_id],
    );
    if (pacote) {
      await run(
        "UPDATE pacotes_pacientes SET creditos_restantes = creditos_restantes + 1 WHERE id = ? AND tenant_id = ?",
        [pacote.id, tenant],
      );
    }
  }
  return true;
}
