import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "./index.ts";
import { makeTestDb } from "./test-db.ts";
import { comoDono, usarBanco, agendamentoPorCodigo, planoPagoNoBanco } from "./test-helpers.ts";
import { mesEmSaoPaulo, registrarConclusao } from "./lib/plano.ts";
import { PLG } from "./lib/plg-config.ts";

function setup(envExtra: Record<string, unknown> = {}) {
  const { db, sqlite } = makeTestDb();
  usarBanco(sqlite);
  const app = createApp();
  const env: Record<string, unknown> = { DB: db as never, ...envExtra };
  const req = async (path: string, init?: RequestInit, headers?: Record<string, string>) => {
    const comToken = await comoDono(sqlite, path, { "content-type": "application/json", ...(headers ?? {}) });
    const res = await app.request(path, { ...init, headers: comToken }, env);
    const texto = await res.text();
    const body = texto ? JSON.parse(texto) as Record<string, any> : {};
    return { res, body };
  };
  return { req, env };
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function proximosHorarios(agora: Date, n: number): Array<{ data: string; hora: string }> {
  const out: Array<{ data: string; hora: string }> = [];
  const cursor = new Date(agora.getTime());
  cursor.setHours(0, 0, 0, 0);
  cursor.setDate(cursor.getDate() + 1);
  const horas = ["08:00", "09:00", "10:00", "11:00", "13:00", "14:00", "15:00", "16:00", "17:00", "18:00", "19:00"];
  while (out.length < n) {
    if (cursor.getDay() !== 0) {
      const data = `${cursor.getFullYear()}-${pad(cursor.getMonth() + 1)}-${pad(cursor.getDate())}`;
      for (const hora of horas) {
        if (out.length >= n) break;
        out.push({ data, hora });
      }
    }
    cursor.setDate(cursor.getDate() + 1);
  }
  return out;
}

// Cada sessão do teste vem de um IP diferente: a agenda pública aceita 10
// agendamentos por hora por IP, e aqui o teste enche o mês de um consultório.
let ipDoTeste = 0;

async function concluirUma(
  req: Awaited<ReturnType<typeof setup>>["req"],
  slot: { data: string; hora: string },
  telefone: string,
  headers?: Record<string, string>,
  ids: { sessao_id: number; psicologo_id: number } = { sessao_id: 1, psicologo_id: 1 },
) {
  const criada = await req("/api/public/agendamentos", {
    method: "POST",
    body: JSON.stringify({
      nome: "Paciente do Mês", telefone, sessao_id: ids.sessao_id, psicologo_id: ids.psicologo_id,
      data: slot.data, hora: slot.hora, termo_aceito: true,
    }),
  }, { ...headers, "cf-connecting-ip": `198.18.${Math.floor(++ipDoTeste / 250)}.${ipDoTeste % 250}` });
  assert.equal(criada.res.status, 201, JSON.stringify(criada.body));
  const id = agendamentoPorCodigo(criada.body.identifier).id as number;
  const conf = await req(`/api/owner/agendamentos/${id}/status`, {
    method: "PATCH", body: JSON.stringify({ status: "confirmado" }),
  }, headers);
  assert.equal(conf.res.status, 200, JSON.stringify(conf.body));
  const fim = await req(`/api/owner/agendamentos/${id}/status`, {
    method: "PATCH", body: JSON.stringify({ status: "concluido", forma_pagamento: "pix" }),
  }, headers);
  assert.equal(fim.res.status, 200, JSON.stringify(fim.body));
  return id;
}

test("plg: mês de São Paulo vira à meia-noite local, não em UTC", () => {
  assert.equal(mesEmSaoPaulo(new Date("2026-03-01T02:30:00.000Z")), "2026-02");
  assert.equal(mesEmSaoPaulo(new Date("2026-03-01T03:30:00.000Z")), "2026-03");
});

test("plg: contador sobe só na conclusão e uma vez por sessão; criar não conta", async () => {
  const agora = "2026-06-10T15:00:00.000Z";
  const { req } = setup({ FACIN_AGORA: agora });
  const slot = proximosHorarios(new Date(agora), 1)[0];
  const criada = await req("/api/public/agendamentos", {
    method: "POST",
    body: JSON.stringify({
      nome: "Ana Sessão", telefone: "(81) 99999-0101", sessao_id: 1, psicologo_id: 1,
      data: slot.data, hora: slot.hora, termo_aceito: true,
    }),
  });
  assert.equal(criada.res.status, 201);
  const antes = await req("/api/owner/plano");
  assert.equal(antes.body.uso, 0);
  assert.equal(antes.body.mes, "2026-06");
  const id = agendamentoPorCodigo(criada.body.identifier).id as number;
  await req(`/api/owner/agendamentos/${id}/status`, {
    method: "PATCH", body: JSON.stringify({ status: "confirmado" }),
  });
  const meio = await req("/api/owner/plano");
  assert.equal(meio.body.uso, 0);
  const fim = await req(`/api/owner/agendamentos/${id}/status`, {
    method: "PATCH", body: JSON.stringify({ status: "concluido", forma_pagamento: "pix" }),
  });
  assert.equal(fim.res.status, 200);
  const depois = await req("/api/owner/plano");
  assert.equal(depois.body.uso, 1);
  const deNovo = await req(`/api/owner/agendamentos/${id}/status`, {
    method: "PATCH", body: JSON.stringify({ status: "concluido", forma_pagamento: "pix" }),
  });
  assert.equal(deNovo.res.status, 400);
  await registrarConclusao("default", id, new Date(agora));
  const ainda = await req("/api/owner/plano");
  assert.equal(ainda.body.uso, 1);
});

test("plg: virada de mês zera a contagem do mês corrente", async () => {
  const { req, env } = setup({ FACIN_AGORA: "2026-01-15T15:00:00.000Z" });
  const slot = proximosHorarios(new Date(String(env.FACIN_AGORA)), 1)[0];
  await concluirUma(req, slot, "(81) 99999-0102");
  const janeiro = await req("/api/owner/plano");
  assert.equal(janeiro.body.mes, "2026-01");
  assert.equal(janeiro.body.uso, 1);
  env.FACIN_AGORA = "2026-02-15T15:00:00.000Z";
  const fevereiro = await req("/api/owner/plano");
  assert.equal(fevereiro.body.mes, "2026-02");
  assert.equal(fevereiro.body.uso, 0);
  assert.equal(fevereiro.body.estado, "ok");
  assert.equal(fevereiro.body.aceita_novas_sessoes, true);
});

test("plg: teto abre carência sem bloquear; depois da carência só sessão nova pausa", async () => {
  const inicio = "2026-07-06T15:00:00.000Z";
  const { req, env } = setup({ FACIN_AGORA: inicio });
  const slots = proximosHorarios(new Date(inicio), PLG.tetoSessoesGratis + 2);
  for (let i = 0; i < PLG.tetoSessoesGratis; i++) {
    await concluirUma(req, slots[i], "(81) 99999-0103");
  }
  const noTeto = await req("/api/owner/plano");
  assert.equal(noTeto.body.uso, PLG.tetoSessoesGratis);
  assert.equal(noTeto.body.estado, "carencia");
  assert.equal(noTeto.body.aceita_novas_sessoes, true);
  const durante = await req("/api/public/agendamentos", {
    method: "POST",
    body: JSON.stringify({
      nome: "Durante a carência", telefone: "(81) 99999-0104", sessao_id: 1, psicologo_id: 1,
      data: slots[PLG.tetoSessoesGratis].data, hora: slots[PLG.tetoSessoesGratis].hora, termo_aceito: true,
    }),
  });
  assert.equal(durante.res.status, 201);
  const idGuardada = agendamentoPorCodigo(durante.body.identifier).id as number;
  await req(`/api/owner/agendamentos/${idGuardada}/status`, {
    method: "PATCH", body: JSON.stringify({ status: "confirmado" }),
  });

  env.FACIN_AGORA = new Date(Date.parse(inicio) + (PLG.carenciaHoras + 1) * 60 * 60 * 1000).toISOString();
  const pausado = await req("/api/owner/plano");
  assert.equal(pausado.body.estado, "pausado");
  assert.equal(pausado.body.aceita_novas_sessoes, false);
  const nova = await req("/api/public/agendamentos", {
    method: "POST",
    body: JSON.stringify({
      nome: "Sessão nova", telefone: "(81) 99999-0105", sessao_id: 1, psicologo_id: 1,
      data: slots[PLG.tetoSessoesGratis + 1].data, hora: slots[PLG.tetoSessoesGratis + 1].hora, termo_aceito: true,
    }),
  });
  assert.equal(nova.res.status, 403);
  const painel = await req("/api/owner/agendamentos", {
    method: "POST",
    body: JSON.stringify({
      nome: "Pelo painel", telefone: "(81) 99999-0106", sessao_id: 1, psicologo_id: 1,
      data: slots[PLG.tetoSessoesGratis + 1].data, hora: "08:30",
    }),
  });
  assert.equal(painel.res.status, 403);

  const concluir = await req(`/api/owner/agendamentos/${idGuardada}/status`, {
    method: "PATCH", body: JSON.stringify({ status: "concluido", forma_pagamento: "dinheiro" }),
  });
  assert.equal(concluir.res.status, 200);
  const caixa = await req(`/api/owner/caixa?data=${slots[0].data}`);
  assert.equal(caixa.res.status, 200);
  const prontuario = await req("/api/owner/pacientes/1/prontuario");
  assert.equal(prontuario.res.status, 200);
  const depois = await req("/api/owner/plano");
  assert.equal(depois.body.uso, PLG.tetoSessoesGratis + 1);
});

test("plg: plano pago não bloqueia e tira a marca; o grátis mostra a marca", async () => {
  const inicio = "2026-08-03T15:00:00.000Z";
  const { req, env } = setup({ FACIN_AGORA: inicio });
  const marcaGratis = await req("/api/public/consultorio");
  assert.equal(marcaGratis.body.mostrar_marca, true);
  assert.equal(marcaGratis.body.marca, PLG.marca);

  const slots = proximosHorarios(new Date(inicio), PLG.tetoSessoesGratis + 1);
  // O pago vem do thelinkpays: o teste grava como ele grava.
  planoPagoNoBanco("default");
  for (let i = 0; i < PLG.tetoSessoesGratis; i++) {
    await concluirUma(req, slots[i], "(81) 99999-0107");
  }
  const depois = new Date(Date.parse(inicio) + (PLG.carenciaHoras + 5) * 60 * 60 * 1000);
  env.FACIN_AGORA = depois.toISOString();
  const visao = await req("/api/owner/plano");
  assert.equal(visao.body.plano, "pago");
  assert.equal(visao.body.estado, "pago");
  assert.equal(visao.body.aceita_novas_sessoes, true);
  assert.equal(visao.body.mostrar_marca, false);
  assert.equal(visao.body.proposta.cobranca, false);
  const slotLivre = proximosHorarios(depois, 1)[0];
  const extra = await req("/api/public/agendamentos", {
    method: "POST",
    body: JSON.stringify({
      nome: "Além do teto", telefone: "(81) 99999-0108", sessao_id: 1, psicologo_id: 1,
      data: slotLivre.data, hora: slotLivre.hora, termo_aceito: true,
    }),
  });
  assert.equal(extra.res.status, 201);
  assert.equal(extra.body.mostrar_marca, false);
  assert.equal(extra.body.marca, "");
  const publico = await req("/api/public/consultorio");
  assert.equal(publico.body.mostrar_marca, false);
  const relatorio = await req("/api/owner/relatorios");
  assert.equal(relatorio.res.status, 200);
  assert.ok(relatorio.body.concluidas >= PLG.tetoSessoesGratis);
});

test("plg: tenant A não altera o uso nem a marca do tenant B", async () => {
  const { req } = setup({ FACIN_AGORA: "2026-09-08T15:00:00.000Z" });
  const a = await req("/api/auth/cadastro", {
    method: "POST",
    body: JSON.stringify({ email: "a@acolher.com", senha: "senha123", nome_psicologos: "Consultório A" }),
  });
  const b = await req("/api/auth/cadastro", {
    method: "POST",
    body: JSON.stringify({ email: "b@bela.com", senha: "senha123", nome_psicologos: "Consultório B" }),
  });
  const tenantA = a.body.tenant as string;
  const tenantB = b.body.tenant as string;
  const headerA = { "x-facin-tenant": tenantA, authorization: `Bearer ${a.body.token}` };
  const headerB = { "x-facin-tenant": tenantB, authorization: `Bearer ${b.body.token}` };
  const sessoesA = await req(`/api/public/sessoes?tenant=${tenantA}`);
  const psiA = await req(`/api/public/psicologos?tenant=${tenantA}`);
  const idsA = { sessao_id: sessoesA.body.sessoes[0].id as number, psicologo_id: psiA.body.psicologos[0].id as number };
  const slot = proximosHorarios(new Date("2026-09-08T15:00:00.000Z"), 1)[0];
  await concluirUma(req, slot, "(81) 99999-0201", headerA, idsA);
  planoPagoNoBanco(tenantA);
  const usoA = await req("/api/owner/plano", undefined, headerA);
  const usoB = await req("/api/owner/plano", undefined, headerB);
  assert.equal(usoA.body.uso, 1);
  assert.equal(usoA.body.plano, "pago");
  assert.equal(usoB.body.uso, 0);
  assert.equal(usoB.body.plano, "gratis");
  const pubB = await req(`/api/public/consultorio?tenant=${tenantB}`);
  assert.equal(pubB.body.mostrar_marca, true);
  assert.equal(pubB.body.marca, PLG.marca);
  const retornoB = await req("/api/retencao/retorno", undefined, headerB);
  assert.equal(retornoB.res.status, 403);
});
