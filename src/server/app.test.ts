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

/** Próximo domingo. */
function nextSunday(): string {
  const d = new Date();
  do { d.setDate(d.getDate() + 1); } while (d.getDay() !== 0);
  return isoOf(d);
}

function setup(envExtra: Record<string, unknown> = {}) {
  const { db, sqlite } = makeTestDb();
  usarBanco(sqlite);
  const app = createApp();
  const env = { DB: db as never, ...envExtra };
  const req = async (path: string, init?: RequestInit, headers?: Record<string, string>) => {
    const comToken = await comoDono(sqlite, path, { "content-type": "application/json", ...(headers ?? {}) });
    const res = await app.request(path, { ...init, headers: comToken }, env);
    const body = await res.json().catch(() => ({}));
    return { res, body: body as Record<string, any> };
  };
  return { app, env, req };
}

const BOOKING = (over: Record<string, unknown> = {}) => JSON.stringify({
  nome: "Teste Paciente", telefone: "(81) 99999-8888",
  sessao_id: 1, psicologo_id: 1, data: nextWorkday(), hora: "08:00",
  termo_aceito: true, ...over,
});

test("API: seed do piloto carrega sessoes, psicologos, produtos e pacotes", async () => {
  const { req } = setup();
  const { res, body } = await req("/api/public/sessoes");
  assert.equal(res.status, 200);
  assert.equal(body.sessoes.length, 6);
  const individual = body.sessoes.find((a: any) => a.name === "Terapia Individual");
  assert.equal(individual.price, 150);
  assert.equal(individual.capacidade, 1);
  const prof = await req("/api/public/psicologos");
  assert.equal(prof.body.psicologos.length, 4);
  assert.ok(prof.body.psicologos.some((p: any) => p.name === "Mariana Costa"));
  assert.ok(prof.body.psicologos.some((p: any) => p.crp === "CRP 06/123456"));
  const pacotes = await req("/api/public/pacotes");
  assert.equal(pacotes.body.pacotes.length, 2);
  assert.equal(pacotes.body.pacotes[0].nome, "Pacote 4 sessões");
  const consultorio = await req("/api/public/consultorio");
  assert.equal(consultorio.body.pix.configurado, false);
});

test("API: agendamento público cria SES-N com termo e código", async () => {
  const { req } = setup();
  const { res, body } = await req("/api/public/agendamentos", { method: "POST", body: BOOKING() });
  assert.equal(res.status, 201);
  assert.match(body.identifier, /^SES-1-[2-9A-HJKMNP-Z]{7}$/);
  assert.equal(body.booking.status, "agendado");
  assert.equal(body.total, 150);
  assert.equal(body.booking.start_time, "08:00");
  assert.equal(body.booking.end_time, "08:50");
  assert.equal(body.sinal_valor, 0);
  assert.equal(body.pix_payload, "");
  assert.equal(body.credito_origem, "avulso");
  const meus = await req(`/api/public/meus-agendamentos?telefone=(81) 99999-8888&codigo=${body.identifier.toLowerCase()}`);
  assert.equal(meus.body.agendamentos.length, 1);
  assert.equal(meus.body.agendamentos[0].identifier, body.identifier);
  // Só o número (SES-1, o formato antigo) é recusado: o sufixo aleatório é o segredo.
  const soNumero = await req("/api/public/meus-agendamentos?telefone=(81) 99999-8888&codigo=SES-1");
  assert.equal(soNumero.res.status, 400);
  assert.equal(soNumero.body.agendamentos, undefined);
});

test("API: agendamento rejeita telefone sem DDD, termo não aceito e domingo fechado", async () => {
  const { req } = setup();
  const noDdd = await req("/api/public/agendamentos", { method: "POST", body: BOOKING({ telefone: "99999-8888" }) });
  assert.equal(noDdd.res.status, 400);
  const noTermo = await req("/api/public/agendamentos", { method: "POST", body: BOOKING({ termo_aceito: false }) });
  assert.equal(noTermo.res.status, 400);
  const domingo = await req("/api/public/agendamentos", { method: "POST", body: BOOKING({ data: nextSunday() }) });
  assert.equal(domingo.res.status, 400);
  assert.ok(String(domingo.body.error).includes("não abre"));
  const noSessão = await req("/api/public/agendamentos", { method: "POST", body: BOOKING({ sessao_id: 99 }) });
  assert.equal(noSessão.res.status, 400);
});

test("API: disponibilidade lista horários com vagas; domingo vem vazio", async () => {
  const { req } = setup();
  const abertoCedo = (() => {
    const d = new Date();
    do { d.setDate(d.getDate() + 1); } while (d.getDay() === 0 || d.getDay() === 6);
    return isoOf(d);
  })();
  const date = abertoCedo;
  const { res, body } = await req(`/api/public/disponibilidade?sessao_id=1&psicologo_id=1&data=${date}`);
  assert.equal(res.status, 200);
  assert.ok(body.horarios.some((h: any) => h.hora === "08:00"));
  assert.ok(body.horarios.some((h: any) => h.hora === "07:00"));
  assert.equal(body.horarios.find((h: any) => h.hora === "08:00").vagas_restantes, 1);
  assert.ok(!body.horarios.some((h: any) => h.hora === "20:30")); // 50 min não cabe antes das 21:00
  const sunday = await req(`/api/public/disponibilidade?sessao_id=1&psicologo_id=1&data=${nextSunday()}`);
  assert.deepEqual(sunday.body.horarios, []);
});

test("API: capacidade 1:1 — 2ª reserva no mesmo horário cai na lista de espera; cancelar promove", async () => {
  const { req } = setup();
  const date = nextWorkday();
  const payload = (i: number) => JSON.stringify({
    nome: `Paciente ${i}`, telefone: `(81) 99999-00${String(i).padStart(2, "0")}`,
    sessao_id: 2, psicologo_id: 2, data: date, hora: "08:00", termo_aceito: true,
  });
  const primeira = await req("/api/public/agendamentos", { method: "POST", body: payload(1) });
  assert.equal(primeira.res.status, 201);
  assert.equal(primeira.body.lista_espera, false);
  const segunda = await req("/api/public/agendamentos", { method: "POST", body: payload(2) });
  assert.equal(segunda.res.status, 201);
  assert.equal(segunda.body.lista_espera, true);
  assert.match(segunda.body.identifier, /^SES-2-/);
  // Cancelar a 1ª promove a 2ª.
  const cancel = await req(`/api/public/agendamentos/${primeira.body.identifier}/cancelar`, {
    method: "POST", body: JSON.stringify({ telefone: "(81) 99999-0001" }),
  });
  assert.equal(cancel.res.status, 200);
  const lista = await req(`/api/owner/agendamentos?data=${date}`);
  const promovida = lista.body.agendamentos.find((b: any) => b.identifier === segunda.body.identifier);
  assert.equal(promovida.status, "agendado");
  const cancelada = lista.body.agendamentos.find((b: any) => b.identifier === primeira.body.identifier);
  assert.equal(cancelada.status, "cancelado");
});

test("API: filtro por tenant_id isola os dados", async () => {
  const { req } = setup();
  const created = await req("/api/public/agendamentos", { method: "POST", body: BOOKING() });
  assert.equal(created.res.status, 201);
  const mine = await req("/api/owner/agendamentos");
  assert.equal(mine.body.agendamentos.length, 1);
  const other = await req("/api/owner/agendamentos", undefined, { "x-facin-tenant": "outro-psicologos" });
  assert.equal(other.body.agendamentos.length, 0);
  const svc = await req("/api/owner/sessoes", {
    method: "POST",
    body: JSON.stringify({ name: "Sessão da outra", duration: 30, price: 10, capacidade: 5 }),
  }, { "x-facin-tenant": "outro-psicologos" });
  assert.equal(svc.res.status, 201);
  const mineSessões = await req("/api/public/sessoes");
  assert.ok(!mineSessões.body.sessoes.some((a: any) => a.name === "Sessão da outra"));
});

test("API: transições de status e conclusão com comissão travada", async () => {
  const { req } = setup();
  const created = await req("/api/public/agendamentos", { method: "POST", body: BOOKING() });
  const id = agendamentoPorCodigo(created.body.identifier).id as number;
  // Pular direto para concluído é recusado.
  const skip = await req(`/api/owner/agendamentos/${id}/status`, { method: "PATCH", body: JSON.stringify({ status: "concluido", forma_pagamento: "pix" }) });
  assert.equal(skip.res.status, 400);
  // Confirmar, depois concluir sem forma de pagamento é recusado.
  const confirm = await req(`/api/owner/agendamentos/${id}/status`, { method: "PATCH", body: JSON.stringify({ status: "confirmado" }) });
  assert.equal(confirm.res.status, 200);
  const noPay = await req(`/api/owner/agendamentos/${id}/status`, { method: "PATCH", body: JSON.stringify({ status: "concluido" }) });
  assert.equal(noPay.res.status, 400);
  const done = await req(`/api/owner/agendamentos/${id}/status`, { method: "PATCH", body: JSON.stringify({ status: "concluido", forma_pagamento: "pix" }) });
  assert.equal(done.res.status, 200);
  assert.equal(done.body.booking.status, "concluido");
  // Mariana tem 30% de comissão sobre R$ 150 = R$ 45,00.
  assert.equal(done.body.booking.comissao_valor, 45);
  assert.equal(done.body.booking.forma_pagamento, "pix");
  // Terminal: não sai de concluído.
  const back = await req(`/api/owner/agendamentos/${id}/status`, { method: "PATCH", body: JSON.stringify({ status: "confirmado" }) });
  assert.equal(back.res.status, 400);
});

test("API: venda de produto baixa o estoque, nunca negativo", async () => {
  const { req } = setup();
  const created = await req("/api/public/agendamentos", { method: "POST", body: BOOKING() });
  const id = agendamentoPorCodigo(created.body.identifier).id as number;
  const tooMuch = await req(`/api/owner/agendamentos/${id}/produtos`, { method: "POST", body: JSON.stringify({ produto_id: 1, quantidade: 21, forma_pagamento: "pix" }) });
  assert.equal(tooMuch.res.status, 409);
  const ok = await req(`/api/owner/agendamentos/${id}/produtos`, { method: "POST", body: JSON.stringify({ produto_id: 1, quantidade: 2, forma_pagamento: "pix" }) });
  assert.equal(ok.res.status, 201);
  const produtos = await req("/api/owner/produtos");
  assert.equal(produtos.body.produtos.find((p: any) => p.id === 1).stock, 18);
  const detalhe = await req(`/api/owner/agendamentos/${id}`);
  assert.equal(detalhe.body.produtos.length, 1);
  assert.equal(detalhe.body.produtos[0].quantidade, 2);
});

test("API: caixa do dia soma sessoes concluídas por forma de pagamento", async () => {
  const { req } = setup();
  const date = nextWorkday();
  const created = await req("/api/public/agendamentos", { method: "POST", body: BOOKING({ data: date }) });
  const id = agendamentoPorCodigo(created.body.identifier).id as number;
  await req(`/api/owner/agendamentos/${id}/status`, { method: "PATCH", body: JSON.stringify({ status: "confirmado" }) });
  const before = await req(`/api/owner/caixa?data=${date}`);
  assert.equal(before.body.total, 0);
  await req(`/api/owner/agendamentos/${id}/status`, { method: "PATCH", body: JSON.stringify({ status: "concluido", forma_pagamento: "pix" }) });
  const after = await req(`/api/owner/caixa?data=${date}`);
  assert.equal(after.body.total, 150);
  assert.equal(after.body.por_forma.pix, 150);
  assert.equal(after.body.comissao_por_psicologo[0].comissao, 45);
  assert.equal(after.body.comissao_por_psicologo[0].psicologo_name, "Mariana Costa");
  const resumo = await req(`/api/owner/resumo?data=${date}`);
  assert.equal(resumo.body.total, 1);
  assert.equal(resumo.body.receita, 150);
});

test("API: privacidade e health respondem", async () => {
  const { req } = setup();
  const { res, body } = await req("/api/health");
  assert.equal(res.status, 200);
  assert.equal(body.app, "facin-psicologos");
  const priv = await req("/privacidade");
  assert.equal(priv.res.status, 200);
});

// ── Guarda do dono (Cloudflare Access) ─────────────────────────────

test("guarda: sem token, /api/owner/* é 401 mesmo sem PIN (sem modo piloto aberto); rotas públicas seguem 200", async () => {
  const { req } = setup();
  const resumo = await req("/api/owner/resumo", undefined, { authorization: "" });
  assert.equal(resumo.res.status, 401);
  const caixa = await req("/api/owner/caixa", undefined, { authorization: "" });
  assert.equal(caixa.res.status, 401);
  const ajustes = await req("/api/settings", undefined, { authorization: "" });
  assert.equal(ajustes.res.status, 401);
  const pub = await req("/api/public/sessoes");
  assert.equal(pub.res.status, 200);
  assert.equal(pub.body.sessoes.length, 6);
  const health = await req("/api/health");
  assert.equal(health.res.status, 200);
});

test("guarda: com o token do dono, as rotas do dono abrem", async () => {
  const { req } = setup();
  const resumo = await req("/api/owner/resumo");
  assert.equal(resumo.res.status, 200);
  const produtos = await req("/api/owner/produtos");
  assert.equal(produtos.res.status, 200);
});
