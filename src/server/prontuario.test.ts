import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "./index.ts";
import { makeTestDb } from "./test-db.ts";
import { comoDono, usarBanco, agendamentoPorCodigo } from "./test-helpers.ts";

function isoOf(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Próximo dia útil (seg–sáb) a partir de amanhã. */
function nextWorkday(): string {
  const d = new Date();
  do { d.setDate(d.getDate() + 1); } while (d.getDay() === 0);
  return isoOf(d);
}

function setup() {
  const { db, sqlite } = makeTestDb();
  usarBanco(sqlite);
  const app = createApp();
  const env = { DB: db as never };
  const req = async (path: string, init?: RequestInit, headers?: Record<string, string>) => {
    const comToken = await comoDono(sqlite, path, { "content-type": "application/json", ...(headers ?? {}) });
    const res = await app.request(path, { ...init, headers: comToken }, env);
    const body = await res.json().catch(() => ({}));
    return { res, body: body as Record<string, any> };
  };
  return { req };
}

test("prontuario: vazio no início; PUT cria e atualiza; GET devolve", async () => {
  const { req } = setup();
  const vazio = await req("/api/owner/pacientes/1/prontuario");
  assert.equal(vazio.res.status, 200);
  assert.equal(vazio.body.prontuario, null);
  const criado = await req("/api/owner/pacientes/1/prontuario", {
    method: "PUT",
    body: JSON.stringify({ queixa_principal: "Ansiedade", historico: "Acompanhamento desde 2025.", observacoes: "" }),
  });
  assert.equal(criado.res.status, 200);
  assert.equal(criado.body.prontuario.queixa_principal, "Ansiedade");
  const lido = await req("/api/owner/pacientes/1/prontuario");
  assert.equal(lido.body.prontuario.historico, "Acompanhamento desde 2025.");
  const atualizado = await req("/api/owner/pacientes/1/prontuario", {
    method: "PUT",
    body: JSON.stringify({ queixa_principal: "Ansiedade e insônia", historico: "Acompanhamento desde 2025.", observacoes: "Prefere manhã." }),
  });
  assert.equal(atualizado.res.status, 200);
  assert.equal(atualizado.body.prontuario.queixa_principal, "Ansiedade e insônia");
  assert.equal(atualizado.body.prontuario.observacoes, "Prefere manhã.");
  const lista = await req("/api/owner/pacientes/1/evolucoes");
  assert.equal(lista.body.evolucoes.length, 0);
});

test("prontuario: evolução exige anotação; ligada ao agendamento traz psicólogo e sessão", async () => {
  const { req } = setup();
  const semAnotacao = await req("/api/owner/pacientes/1/evolucoes", {
    method: "POST", body: JSON.stringify({ data: "2026-12-07", anotacao: "  " }),
  });
  assert.equal(semAnotacao.res.status, 400);
  const booked = await req("/api/public/agendamentos", {
    method: "POST",
    body: JSON.stringify({
      nome: "Ana Souza", telefone: "(81) 99911-2233", sessao_id: 1, psicologo_id: 1,
      data: nextWorkday(), hora: "08:00", termo_aceito: true,
    }),
  });
  assert.equal(booked.res.status, 201);
  const pacienteId = agendamentoPorCodigo(booked.body.identifier).paciente_id as number;
  const bookingId = agendamentoPorCodigo(booked.body.identifier).id as number;
  const criada = await req(`/api/owner/pacientes/${pacienteId}/evolucoes`, {
    method: "POST",
    body: JSON.stringify({ agendamento_id: bookingId, data: "2026-12-07", anotacao: "Primeira sessão. Boa aliança terapêutica." }),
  });
  assert.equal(criada.res.status, 201);
  const lista = await req(`/api/owner/pacientes/${pacienteId}/evolucoes`);
  assert.equal(lista.body.evolucoes.length, 1);
  assert.equal(lista.body.evolucoes[0].anotacao, "Primeira sessão. Boa aliança terapêutica.");
  assert.equal(lista.body.evolucoes[0].psicologo_name, "Mariana Costa");
  assert.equal(lista.body.evolucoes[0].sessao_name, "Terapia Individual");
  // Agendamento de outro paciente é recusado.
  const outro = await req("/api/owner/pacientes/2/evolucoes", {
    method: "POST",
    body: JSON.stringify({ agendamento_id: bookingId, data: "2026-12-07", anotacao: "Não deveria entrar." }),
  });
  assert.equal(outro.res.status, 404);
  // Paciente inexistente é 404.
  const inexistente = await req("/api/owner/pacientes/999/prontuario");
  assert.equal(inexistente.res.status, 404);
});

test("prontuario: dado do paciente não vaza para outro tenant", async () => {
  const { req } = setup();
  const criado = await req("/api/owner/pacientes/1/prontuario", {
    method: "PUT",
    body: JSON.stringify({ queixa_principal: "Ansiedade", historico: "", observacoes: "" }),
  });
  assert.equal(criado.res.status, 200);
  const outro = await req("/api/owner/pacientes/1/prontuario", undefined, { "x-facin-tenant": "outro-consultorio" });
  assert.equal(outro.res.status, 404);
  const evolucoes = await req("/api/owner/pacientes/1/evolucoes", undefined, { "x-facin-tenant": "outro-consultorio" });
  assert.equal(evolucoes.res.status, 404);
});
