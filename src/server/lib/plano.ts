/**
 * Plano do consultório e contador de sessões concluídas no mês.
 *
 * O mês é o de America/Sao_Paulo. O contador sobe só quando a sessão
 * é concluída (fechada no caixa), uma vez por agendamento. Cancelamento
 * não conta. Plano pago não tem teto.
 *
 * Ao chegar no teto do grátis, abre carência de 72 horas: tudo segue,
 * inclusive sessão nova. Depois da carência, só a criação de sessão
 * nova pausa. Concluir o que já está na agenda, ler o caixa e abrir
 * prontuário nunca pausam.
 */
import { get, run } from "../db.ts";
import { PLG, limiteAviso } from "./plg-config.ts";

export type PlanoNome = "gratis" | "pago";
export type EstadoMes = "ok" | "perto" | "carencia" | "pausado" | "pago";

export interface PlanoRow {
  plano: PlanoNome;
  ativado_em: string;
  origem: string;
  usuarios_extras: number;
}

export interface UsoRow {
  sessoes_concluidas: number;
  carencia_inicio: string;
  carencia_ate: string;
}

export interface VisaoPlano {
  plano: PlanoNome;
  origem: string;
  ativado_em: string;
  mes: string;
  uso: number;
  teto: number | null;
  aviso_a_partir_de: number;
  estado: EstadoMes;
  carencia_ate: string;
  aceita_novas_sessoes: boolean;
  mostrar_marca: boolean;
  usuarios_inclusos: number;
  usuarios_extras: number;
  recursos: {
    relatorios: boolean;
    caixa_periodo: boolean;
    retorno: boolean;
  };
  proposta: {
    plano_mensal: number;
    psicologo_extra: number;
    cobranca: false;
  };
  mensagem: string;
  marca: string;
}

export function instante(env?: Record<string, unknown>, fallback = new Date()): Date {
  const raw = env?.FACIN_AGORA;
  if (typeof raw === "string" && raw) {
    const d = new Date(raw);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return fallback;
}

/** AAAA-MM no fuso America/Sao_Paulo. */
export function mesEmSaoPaulo(agora: Date): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(agora);
  const ano = parts.find((p) => p.type === "year")?.value ?? "1970";
  const mes = parts.find((p) => p.type === "month")?.value ?? "01";
  return `${ano}-${mes}`;
}

export function formatarQuando(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

function reais(valor: number): string {
  return valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export async function lerPlano(tenant: string): Promise<PlanoRow> {
  const row = await get<PlanoRow>(
    "SELECT plano, ativado_em, origem, usuarios_extras FROM tenant_plano WHERE tenant_id = ?",
    [tenant],
  ).catch(() => null);
  if (!row || (row.plano !== "gratis" && row.plano !== "pago")) {
    return { plano: "gratis", ativado_em: "", origem: "manual", usuarios_extras: 0 };
  }
  return {
    plano: row.plano,
    ativado_em: row.ativado_em ?? "",
    origem: row.origem || "manual",
    usuarios_extras: Number(row.usuarios_extras) || 0,
  };
}

export async function lerUso(tenant: string, mes: string): Promise<UsoRow> {
  const row = await get<UsoRow>(
    "SELECT sessoes_concluidas, carencia_inicio, carencia_ate FROM uso_mensal WHERE tenant_id = ? AND mes = ?",
    [tenant, mes],
  ).catch(() => null);
  return {
    sessoes_concluidas: Number(row?.sessoes_concluidas) || 0,
    carencia_inicio: row?.carencia_inicio ?? "",
    carencia_ate: row?.carencia_ate ?? "",
  };
}

export function estadoDoMes(plano: PlanoNome, uso: UsoRow, agora: Date): EstadoMes {
  if (plano === "pago") return "pago";
  if (uso.sessoes_concluidas >= PLG.tetoSessoesGratis) {
    const fim = uso.carencia_ate ? Date.parse(uso.carencia_ate) : NaN;
    if (!Number.isNaN(fim) && agora.getTime() >= fim) return "pausado";
    return "carencia";
  }
  if (uso.sessoes_concluidas >= limiteAviso()) return "perto";
  return "ok";
}

function mensagemDoEstado(visao: Pick<VisaoPlano, "estado" | "uso" | "teto" | "carencia_ate" | "ativado_em">): string {
  const teto = visao.teto ?? PLG.tetoSessoesGratis;
  if (visao.estado === "pago") {
    const quando = visao.ativado_em ? ` Registrado em ${formatarQuando(visao.ativado_em)}.` : "";
    return `Plano pago registrado. Sessões concluídas neste mês: ${visao.uso}. Sem limite.${quando}`;
  }
  if (visao.estado === "perto") {
    return `Você já concluiu ${visao.uso} de ${teto} sessões neste mês. Ao chegar em ${teto}, o consultório segue mais ${PLG.carenciaHoras} horas marcando sessão nova.`;
  }
  if (visao.estado === "carencia") {
    const ate = formatarQuando(visao.carencia_ate);
    return `As ${teto} sessões do mês foram concluídas. Até ${ate} você continua marcando. Depois disso, sessão nova pausa. As que já estão na agenda seguem.`;
  }
  if (visao.estado === "pausado") {
    return `As ${PLG.carenciaHoras} horas depois do teto terminaram. Sessão nova fica pausada até o mês virar ou o plano pago ser registrado. Agenda, caixa e prontuário continuam abertos.`;
  }
  return `${visao.uso} de ${teto} sessões concluídas neste mês. O consultório grátis acompanha até ${teto}.`;
}

export async function visaoPlano(tenant: string, agora: Date): Promise<VisaoPlano> {
  const plano = await lerPlano(tenant);
  const mes = mesEmSaoPaulo(agora);
  const uso = await lerUso(tenant, mes);
  const estado = estadoDoMes(plano.plano, uso, agora);
  const pago = plano.plano === "pago";
  const visao: VisaoPlano = {
    plano: plano.plano,
    origem: plano.origem,
    ativado_em: plano.ativado_em,
    mes,
    uso: uso.sessoes_concluidas,
    teto: pago ? null : PLG.tetoSessoesGratis,
    aviso_a_partir_de: limiteAviso(),
    estado,
    carencia_ate: uso.carencia_ate,
    aceita_novas_sessoes: estado !== "pausado",
    mostrar_marca: !pago,
    usuarios_inclusos: PLG.usuariosInclusos,
    usuarios_extras: plano.usuarios_extras,
    recursos: {
      relatorios: pago,
      caixa_periodo: pago,
      retorno: pago,
    },
    proposta: {
      plano_mensal: PLG.propostaPlanoMensal,
      psicologo_extra: PLG.propostaPsicologoExtra,
      cobranca: false,
    },
    mensagem: "",
    marca: PLG.marca,
  };
  visao.mensagem = mensagemDoEstado(visao);
  return visao;
}

export async function podeCriarSessao(tenant: string, agora: Date): Promise<{ ok: true } | { ok: false; error: string }> {
  const visao = await visaoPlano(tenant, agora);
  if (visao.aceita_novas_sessoes) return { ok: true };
  return { ok: false, error: visao.mensagem };
}

/**
 * Conta a sessão concluída uma única vez. Não mexe no status do
 * agendamento. Plano pago também conta, só não trava.
 */
export async function registrarConclusao(tenant: string, agendamentoId: number, agora: Date): Promise<VisaoPlano> {
  const mes = mesEmSaoPaulo(agora);
  const inserido = await run(
    "INSERT INTO uso_eventos (tenant_id, agendamento_id, mes) VALUES (?, ?, ?) ON CONFLICT(tenant_id, agendamento_id) DO NOTHING",
    [tenant, agendamentoId, mes],
  );
  const novo = Number(inserido.changes ?? 0) > 0;
  if (novo) {
    await run(
      `INSERT INTO uso_mensal (tenant_id, mes, sessoes_concluidas, carencia_inicio, carencia_ate)
       VALUES (?, ?, 1, '', '')
       ON CONFLICT(tenant_id, mes) DO UPDATE SET sessoes_concluidas = sessoes_concluidas + 1`,
      [tenant, mes],
    );
    const plano = await lerPlano(tenant);
    const uso = await lerUso(tenant, mes);
    if (plano.plano === "gratis" && uso.sessoes_concluidas >= PLG.tetoSessoesGratis && !uso.carencia_ate) {
      const inicio = agora.toISOString();
      const fim = new Date(agora.getTime() + PLG.carenciaHoras * 60 * 60 * 1000).toISOString();
      await run(
        "UPDATE uso_mensal SET carencia_inicio = ?, carencia_ate = ? WHERE tenant_id = ? AND mes = ? AND carencia_ate = ''",
        [inicio, fim, tenant, mes],
      );
    }
  }
  return visaoPlano(tenant, agora);
}

export async function salvarPlanoManual(
  tenant: string,
  plano: PlanoNome,
  usuariosExtras: number,
  agora: Date,
): Promise<VisaoPlano> {
  const atual = await lerPlano(tenant);
  const extras = Math.max(0, Math.min(30, Math.floor(usuariosExtras)));
  const ativado = plano === "pago" ? (atual.ativado_em || agora.toISOString()) : "";
  await run(
    `INSERT INTO tenant_plano (tenant_id, plano, ativado_em, origem, usuarios_extras, updated_at)
     VALUES (?, ?, ?, 'manual', ?, datetime('now'))
     ON CONFLICT(tenant_id) DO UPDATE SET
       plano = excluded.plano,
       ativado_em = excluded.ativado_em,
       origem = 'manual',
       usuarios_extras = excluded.usuarios_extras,
       updated_at = datetime('now')`,
    [tenant, plano, ativado, extras],
  );
  if (plano === "gratis") {
    const mes = mesEmSaoPaulo(agora);
    const uso = await lerUso(tenant, mes);
    if (uso.sessoes_concluidas >= PLG.tetoSessoesGratis && !uso.carencia_ate) {
      const inicio = agora.toISOString();
      const fim = new Date(agora.getTime() + PLG.carenciaHoras * 60 * 60 * 1000).toISOString();
      await run(
        `INSERT INTO uso_mensal (tenant_id, mes, sessoes_concluidas, carencia_inicio, carencia_ate)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(tenant_id, mes) DO UPDATE SET
           carencia_inicio = excluded.carencia_inicio,
           carencia_ate = excluded.carencia_ate
         WHERE carencia_ate = ''`,
        [tenant, mes, uso.sessoes_concluidas, inicio, fim],
      );
    }
  }
  return visaoPlano(tenant, agora);
}

export function textoProposta(): string {
  return `Proposta, ainda sem cobrança: plano pago ${reais(PLG.propostaPlanoMensal)} por mês. Psicólogo extra na clínica ${reais(PLG.propostaPsicologoExtra)} por mês.`;
}
