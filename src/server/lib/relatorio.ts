/**
 * Leitura do mês para o plano pago: sessões, receita, cancelamentos.
 * Só consulta. Não altera agendamento nem prontuário.
 */
import { query } from "../db.ts";

export interface LinhaRelatorio {
  id: number;
  nome: string;
  concluidas: number;
  receita: number;
  canceladas: number;
  na_agenda: number;
}

export interface RelatorioMes {
  mes: string;
  inicio: string;
  fim: string;
  concluidas: number;
  receita: number;
  canceladas: number;
  na_agenda: number;
  taxa_cancelamento: number;
  por_psicologo: LinhaRelatorio[];
  por_sessao: LinhaRelatorio[];
}

function diasDoMes(mes: string): { inicio: string; fim: string } | null {
  if (!/^\d{4}-\d{2}$/.test(mes)) return null;
  const [ano, m] = mes.split("-").map(Number);
  const ultimo = new Date(ano, m, 0).getDate();
  return { inicio: `${mes}-01`, fim: `${mes}-${String(ultimo).padStart(2, "0")}` };
}

export async function relatorioDoMes(tenant: string, mes: string): Promise<RelatorioMes | null> {
  const periodo = diasDoMes(mes);
  if (!periodo) return null;
  const porPsicologo = await query<LinhaRelatorio>(
    `SELECT st.id as id, COALESCE(st.name, 'Sem psicólogo') as nome,
            SUM(CASE WHEN b.status = 'concluido' THEN 1 ELSE 0 END) as concluidas,
            SUM(CASE WHEN b.status = 'concluido' THEN b.total ELSE 0 END) as receita,
            SUM(CASE WHEN b.status = 'cancelado' THEN 1 ELSE 0 END) as canceladas,
            SUM(CASE WHEN b.status IN ('agendado', 'confirmado', 'concluido') THEN 1 ELSE 0 END) as na_agenda
     FROM agendamentos b
     LEFT JOIN psicologos st ON st.id = b.psicologo_id AND st.tenant_id = b.tenant_id
     WHERE b.tenant_id = ? AND b.scheduled_date >= ? AND b.scheduled_date <= ?
     GROUP BY st.id
     ORDER BY concluidas DESC, nome`,
    [tenant, periodo.inicio, periodo.fim],
  );
  const porSessao = await query<LinhaRelatorio>(
    `SELECT s.id as id, COALESCE(s.name, 'Sem sessão') as nome,
            SUM(CASE WHEN b.status = 'concluido' THEN 1 ELSE 0 END) as concluidas,
            SUM(CASE WHEN b.status = 'concluido' THEN b.total ELSE 0 END) as receita,
            SUM(CASE WHEN b.status = 'cancelado' THEN 1 ELSE 0 END) as canceladas,
            SUM(CASE WHEN b.status IN ('agendado', 'confirmado', 'concluido') THEN 1 ELSE 0 END) as na_agenda
     FROM agendamentos b
     LEFT JOIN sessoes s ON s.id = b.sessao_id AND s.tenant_id = b.tenant_id
     WHERE b.tenant_id = ? AND b.scheduled_date >= ? AND b.scheduled_date <= ?
     GROUP BY s.id
     ORDER BY concluidas DESC, nome`,
    [tenant, periodo.inicio, periodo.fim],
  );
  const soma = (linhas: LinhaRelatorio[], campo: keyof LinhaRelatorio) =>
    linhas.reduce((acc, linha) => acc + Number(linha[campo] ?? 0), 0);
  const concluidas = soma(porPsicologo, "concluidas");
  const canceladas = soma(porPsicologo, "canceladas");
  const base = concluidas + canceladas;
  return {
    mes,
    inicio: periodo.inicio,
    fim: periodo.fim,
    concluidas,
    receita: Math.round(soma(porPsicologo, "receita") * 100) / 100,
    canceladas,
    na_agenda: soma(porPsicologo, "na_agenda"),
    taxa_cancelamento: base === 0 ? 0 : Math.round((canceladas / base) * 1000) / 10,
    por_psicologo: porPsicologo,
    por_sessao: porSessao,
  };
}

export interface Lancamento {
  id: number;
  identifier: string;
  scheduled_date: string;
  start_time: string;
  paciente_name: string;
  sessao_name: string;
  psicologo_name: string;
  forma_pagamento: string;
  total: number;
  comissao_valor: number;
}

export async function fechamentoDoPeriodo(tenant: string, mes: string): Promise<{
  mes: string;
  total: number;
  comissao: number;
  por_forma: Record<string, number>;
  por_psicologo: Array<{ nome: string; atendimentos: number; receita: number; comissao: number }>;
  lancamentos: Lancamento[];
} | null> {
  const periodo = /^\d{4}-\d{2}$/.test(mes) ? mes : "";
  if (!periodo) return null;
  const [ano, m] = periodo.split("-").map(Number);
  const ultimo = new Date(ano, m, 0).getDate();
  const inicio = `${periodo}-01`;
  const fim = `${periodo}-${String(ultimo).padStart(2, "0")}`;
  const lancamentos = await query<Lancamento>(
    `SELECT b.id, b.identifier, b.scheduled_date, b.start_time,
            COALESCE(c.name, '') as paciente_name,
            COALESCE(s.name, '') as sessao_name,
            COALESCE(st.name, '') as psicologo_name,
            COALESCE(b.forma_pagamento, '') as forma_pagamento,
            b.total, b.comissao_valor
     FROM agendamentos b
     LEFT JOIN pacientes c ON c.id = b.paciente_id AND c.tenant_id = b.tenant_id
     LEFT JOIN sessoes s ON s.id = b.sessao_id AND s.tenant_id = b.tenant_id
     LEFT JOIN psicologos st ON st.id = b.psicologo_id AND st.tenant_id = b.tenant_id
     WHERE b.tenant_id = ? AND b.status = 'concluido'
       AND b.scheduled_date >= ? AND b.scheduled_date <= ?
     ORDER BY b.scheduled_date, b.start_time`,
    [tenant, inicio, fim],
  );
  const porForma: Record<string, number> = {};
  const porPsi = new Map<string, { nome: string; atendimentos: number; receita: number; comissao: number }>();
  let total = 0;
  let comissao = 0;
  for (const item of lancamentos) {
    total += Number(item.total) || 0;
    comissao += Number(item.comissao_valor) || 0;
    const forma = item.forma_pagamento || "sem forma";
    porForma[forma] = Math.round(((porForma[forma] ?? 0) + Number(item.total)) * 100) / 100;
    const atual = porPsi.get(item.psicologo_name) ?? {
      nome: item.psicologo_name || "Sem psicólogo",
      atendimentos: 0,
      receita: 0,
      comissao: 0,
    };
    atual.atendimentos += 1;
    atual.receita = Math.round((atual.receita + Number(item.total)) * 100) / 100;
    atual.comissao = Math.round((atual.comissao + Number(item.comissao_valor)) * 100) / 100;
    porPsi.set(item.psicologo_name, atual);
  }
  return {
    mes: periodo,
    total: Math.round(total * 100) / 100,
    comissao: Math.round(comissao * 100) / 100,
    por_forma: porForma,
    por_psicologo: [...porPsi.values()],
    lancamentos,
  };
}

/**
 * Célula de CSV segura: aspas dobradas ("") e, quando o texto começa com
 * = + - @ tab ou CR, um apóstrofo na frente. O nome do paciente vem da
 * agenda pública: `=HYPERLINK(...)` viraria fórmula no Excel/Sheets do dono.
 */
export function celulaCsv(campo: unknown): string {
  let texto = String(campo ?? "");
  if (typeof campo !== "number" && /^[=+\-@\t\r]/.test(texto)) texto = `'${texto}`;
  return `"${texto.replace(/"/g, '""')}"`;
}

export function fechamentoCsv(linhas: Lancamento[]): string {
  const cabecalho = "data,hora,codigo,paciente,sessao,psicologo,pagamento,valor,comissao";
  const corpo = linhas.map((item) =>
    [item.scheduled_date, item.start_time, item.identifier, item.paciente_name, item.sessao_name, item.psicologo_name, item.forma_pagamento, item.total, item.comissao_valor]
      .map(celulaCsv)
      .join(","),
  );
  return [cabecalho, ...corpo].join("\n");
}
