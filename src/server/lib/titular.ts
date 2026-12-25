/**
 * Direitos do titular (LGPD art. 18) — exportar e apagar os dados de UM
 * paciente. Só o dono do consultório chama (rotas em routes/owner.ts, atrás
 * do token do tenant). Toda query filtra por `tenant_id`: um id de paciente
 * de outro consultório não exporta nem apaga nada.
 */
import { get, query, batch, type Instrucao } from "../db.ts";

export interface ExportacaoPaciente {
  formato: "facin-psicologos/paciente";
  versao: 1;
  gerado_em: string;
  consultorio: string;
  paciente: Record<string, unknown>;
  prontuario: Record<string, unknown> | null;
  evolucoes: Record<string, unknown>[];
  agendamentos: Record<string, unknown>[];
  produtos_vendidos: Record<string, unknown>[];
  pacotes: Record<string, unknown>[];
  assinaturas: Record<string, unknown>[];
  assinatura_pagamentos: Record<string, unknown>[];
  lembretes: Record<string, unknown>[];
  mensagens: Record<string, unknown>[];
}

/** Todos os dados do paciente no consultório, ou null se ele não é deste tenant. */
export async function exportarPaciente(tenant: string, pacienteId: number): Promise<ExportacaoPaciente | null> {
  const paciente = await get<Record<string, unknown>>(
    "SELECT * FROM pacientes WHERE id = ? AND tenant_id = ?", [pacienteId, tenant],
  );
  if (!paciente) return null;
  const doPaciente = (tabela: string, ordem = "id") =>
    query<Record<string, unknown>>(
      `SELECT * FROM ${tabela} WHERE tenant_id = ? AND paciente_id = ? ORDER BY ${ordem}`,
      [tenant, pacienteId],
    );
  const dosAgendamentos = (tabela: string) =>
    query<Record<string, unknown>>(
      `SELECT x.* FROM ${tabela} x
       JOIN agendamentos a ON a.id = x.agendamento_id AND a.tenant_id = x.tenant_id
       WHERE x.tenant_id = ? AND a.paciente_id = ? ORDER BY x.id`,
      [tenant, pacienteId],
    );
  return {
    formato: "facin-psicologos/paciente",
    versao: 1,
    gerado_em: new Date().toISOString(),
    consultorio: tenant,
    paciente,
    prontuario: await get<Record<string, unknown>>(
      "SELECT * FROM prontuarios WHERE tenant_id = ? AND paciente_id = ?", [tenant, pacienteId],
    ),
    evolucoes: await doPaciente("evolucoes", "data, id"),
    agendamentos: await doPaciente("agendamentos", "scheduled_date, start_time, id"),
    produtos_vendidos: await dosAgendamentos("agendamento_produtos"),
    pacotes: await doPaciente("pacotes_pacientes"),
    assinaturas: await doPaciente("assinaturas"),
    assinatura_pagamentos: await doPaciente("assinatura_pagamentos"),
    lembretes: await dosAgendamentos("lembretes_fila"),
    mensagens: await doPaciente("mensagem_envios"),
  };
}

/**
 * Apaga o paciente e TODOS os registros dele: prontuário, evoluções,
 * agendamentos (com produtos e lembretes), pacotes, assinaturas e envios de
 * mensagem. Não depende de ON DELETE CASCADE (agendamentos nem tem FK).
 * Devolve false quando o paciente não é deste consultório.
 */
export async function apagarPaciente(tenant: string, pacienteId: number): Promise<boolean> {
  const paciente = await get<{ id: number }>(
    "SELECT id FROM pacientes WHERE id = ? AND tenant_id = ?", [pacienteId, tenant],
  );
  if (!paciente) return false;
  // Numa transação só: uma falha no meio não deixa prontuário sem paciente.
  const agendamentosDele = "SELECT id FROM agendamentos WHERE tenant_id = ? AND paciente_id = ?";
  const instrucoes: Instrucao[] = [];
  for (const tabela of ["lembretes_fila", "agendamento_produtos", "uso_eventos"]) {
    instrucoes.push({
      sql: `DELETE FROM ${tabela} WHERE tenant_id = ? AND agendamento_id IN (${agendamentosDele})`,
      params: [tenant, tenant, pacienteId],
    });
  }
  for (const tabela of [
    "evolucoes", "prontuarios", "agendamentos", "pacotes_pacientes",
    "assinatura_pagamentos", "assinaturas", "mensagem_envios",
  ]) {
    instrucoes.push({ sql: `DELETE FROM ${tabela} WHERE tenant_id = ? AND paciente_id = ?`, params: [tenant, pacienteId] });
  }
  instrucoes.push({ sql: "DELETE FROM pacientes WHERE id = ? AND tenant_id = ?", params: [pacienteId, tenant] });
  await batch(instrucoes);
  return true;
}
