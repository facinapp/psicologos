/**
 * Prontuário por paciente + evolução de sessões — rotas do dono.
 *
 * Dados de saúde: isolados por tenant, só o dono vê (guarda do index.ts),
 * nunca públicos. Um prontuário por paciente (upsert); a evolução é uma
 * anotação por sessão, ligada ao agendamento quando houver.
 */
import { Hono } from "hono";
import { get, query, run } from "../db.ts";
import { tenantId } from "../lib/tenancy.ts";
import { requireOwner } from "../lib/auth.ts";

export const prontuarioRoutes = new Hono();

async function guard(c: Parameters<typeof requireOwner>[0]) {
  const owner = await requireOwner(c);
  if (!owner) return null;
  return owner;
}

async function pacienteExiste(tenant: string, pacienteId: number): Promise<boolean> {
  const row = await get<{ id: number }>(
    "SELECT id FROM pacientes WHERE id = ? AND tenant_id = ?", [pacienteId, tenant],
  );
  return Boolean(row);
}

prontuarioRoutes.get("/api/owner/pacientes/:id/prontuario", async (c) => {
  if (!(await guard(c))) return c.json({ error: "Login necessário." }, 401);
  const tenant = tenantId(c);
  const pacienteId = Number(c.req.param("id"));
  if (!await pacienteExiste(tenant, pacienteId)) {
    return c.json({ error: "Paciente não encontrado." }, 404);
  }
  const row = await get(
    "SELECT * FROM prontuarios WHERE tenant_id = ? AND paciente_id = ?",
    [tenant, pacienteId],
  );
  return c.json({ prontuario: row ?? null });
});

prontuarioRoutes.put("/api/owner/pacientes/:id/prontuario", async (c) => {
  if (!(await guard(c))) return c.json({ error: "Login necessário." }, 401);
  const tenant = tenantId(c);
  const pacienteId = Number(c.req.param("id"));
  const body = await c.req.json().catch(() => null) as {
    queixa_principal?: string; historico?: string; observacoes?: string;
  } | null;
  if (!body) return c.json({ error: "Dados inválidos." }, 400);
  if (!await pacienteExiste(tenant, pacienteId)) {
    return c.json({ error: "Paciente não encontrado." }, 404);
  }
  const queixa = String(body.queixa_principal ?? "");
  const historico = String(body.historico ?? "");
  const observacoes = String(body.observacoes ?? "");
  await run(
    `INSERT INTO prontuarios (tenant_id, paciente_id, queixa_principal, historico, observacoes, atualizado_em)
     VALUES (?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(paciente_id) DO UPDATE SET
       queixa_principal = excluded.queixa_principal,
       historico = excluded.historico,
       observacoes = excluded.observacoes,
       atualizado_em = datetime('now')`,
    [tenant, pacienteId, queixa, historico, observacoes],
  );
  const row = await get(
    "SELECT * FROM prontuarios WHERE tenant_id = ? AND paciente_id = ?",
    [tenant, pacienteId],
  );
  return c.json({ ok: true, prontuario: row });
});

prontuarioRoutes.get("/api/owner/pacientes/:id/evolucoes", async (c) => {
  if (!(await guard(c))) return c.json({ error: "Login necessário." }, 401);
  const tenant = tenantId(c);
  const pacienteId = Number(c.req.param("id"));
  if (!await pacienteExiste(tenant, pacienteId)) {
    return c.json({ error: "Paciente não encontrado." }, 404);
  }
  const rows = await query(
    `SELECT e.*, p.name as psicologo_name, s.name as sessao_name
     FROM evolucoes e
     LEFT JOIN psicologos p ON p.id = e.psicologo_id AND p.tenant_id = e.tenant_id
     LEFT JOIN agendamentos b ON b.id = e.agendamento_id AND b.tenant_id = e.tenant_id
     LEFT JOIN sessoes s ON s.id = b.sessao_id AND s.tenant_id = b.tenant_id
     WHERE e.tenant_id = ? AND e.paciente_id = ? ORDER BY e.data DESC, e.id DESC`,
    [tenant, pacienteId],
  );
  return c.json({ evolucoes: rows });
});

prontuarioRoutes.post("/api/owner/pacientes/:id/evolucoes", async (c) => {
  if (!(await guard(c))) return c.json({ error: "Login necessário." }, 401);
  const tenant = tenantId(c);
  const pacienteId = Number(c.req.param("id"));
  const body = await c.req.json().catch(() => null) as {
    agendamento_id?: number; data?: string; anotacao?: string;
  } | null;
  if (!body) return c.json({ error: "Dados inválidos." }, 400);
  const anotacao = String(body.anotacao ?? "").trim();
  if (!anotacao) return c.json({ error: "Escreva a evolução da sessão." }, 400);
  if (!await pacienteExiste(tenant, pacienteId)) {
    return c.json({ error: "Paciente não encontrado." }, 404);
  }
  const data = String(body.data ?? "").trim() || new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return c.json({ error: "Data inválida." }, 400);
  const agendamentoId = Number(body.agendamento_id ?? 0) || null;
  let psicologoId: number | null = null;
  if (agendamentoId) {
    const apt = await get<{ psicologo_id: number; paciente_id: number }>(
      "SELECT psicologo_id, paciente_id FROM agendamentos WHERE id = ? AND tenant_id = ?",
      [agendamentoId, tenant],
    );
    if (!apt || apt.paciente_id !== pacienteId) {
      return c.json({ error: "Agendamento não encontrado para este paciente." }, 404);
    }
    psicologoId = apt.psicologo_id;
  }
  const res = await run(
    "INSERT INTO evolucoes (tenant_id, paciente_id, agendamento_id, psicologo_id, data, anotacao) VALUES (?, ?, ?, ?, ?, ?)",
    [tenant, pacienteId, agendamentoId, psicologoId, data, anotacao],
  );
  return c.json({ ok: true, id: Number(res.lastInsertRowid) }, 201);
});
