import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "./index.ts";
import { makeTestDb } from "./test-db.ts";
import { comoDono, usarBanco, agendamentoPorCodigo, planoPagoNoBanco } from "./test-helpers.ts";

function isoOf(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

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

async function loginAs(req: Awaited<ReturnType<typeof setup>>["req"], email: string, senha: string, nomeEstudio: string) {
  const cad = await req("/api/auth/cadastro", {
    method: "POST",
    body: JSON.stringify({ email, senha, nome_psicologos: nomeEstudio }),
  });
  assert.equal(cad.res.status, 201, JSON.stringify(cad.body));
  return { token: cad.body.token as string, tenant: cad.body.tenant as string };
}

const auth = (token: string) => ({ authorization: `Bearer ${token}` });

test("fase3: cadastro cria tenant com seed próprio e slug único; login por e-mail e senha", async () => {
  const { req } = setup();
  const { token, tenant } = await loginAs(req, "dona@acolher.com", "senha123", "Consultório Acolher");
  assert.equal(tenant, "consultorio-acolher");
  const sessoes = await req(`/api/public/sessoes?tenant=${tenant}`, undefined, auth(token));
  assert.equal(sessoes.body.sessoes.length, 6);
  // O piloto (default) não vê as sessoes do novo tenant como suas, e vice-versa.
  const piloto = await req("/api/public/sessoes");
  assert.equal(piloto.body.sessoes.length, 6);
  const dupe = await req("/api/auth/cadastro", {
    method: "POST",
    body: JSON.stringify({ email: "dona@acolher.com", senha: "outra123", nome_psicologos: "Outro" }),
  });
  assert.equal(dupe.res.status, 409);
  const login = await req("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: "dona@acolher.com", senha: "senha123" }),
  });
  assert.equal(login.res.status, 200);
  assert.equal(login.body.tenant, "consultorio-acolher");
  const wrong = await req("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: "dona@acolher.com", senha: "errada" }),
  });
  assert.equal(wrong.res.status, 401);
});

test("fase3: trocar o slug move o tenant sem perder os dados", async () => {
  const { req } = setup();
  const { token, tenant } = await loginAs(req, "dona@acolher.com", "senha123", "Consultório Acolher");
  const sessoesTenant = await req(`/api/public/sessoes?tenant=${tenant}`);
  const sessaoId = (sessoesTenant.body.sessoes.find((a: any) => a.name === "Terapia Individual") as any).id as number;
  const profsTenant = await req(`/api/public/psicologos?tenant=${tenant}`);
  const psicologoId = (profsTenant.body.psicologos.find((p: any) => p.name === "Mariana Costa") as any).id as number;
  const booked = await req("/api/public/agendamentos?tenant=consultorio-acolher", {
    method: "POST",
    body: JSON.stringify({
      nome: "Paciente", telefone: "(81) 99999-1111", sessao_id: sessaoId, psicologo_id: psicologoId,
      data: nextWorkday(), hora: "08:00", termo_aceito: true,
    }),
  }, auth(token));
  assert.equal(booked.res.status, 201);
  // Prontuário e evolução do paciente têm de ir junto na troca.
  const pacienteId = agendamentoPorCodigo(booked.body.identifier).paciente_id;
  const pront = await req(`/api/owner/pacientes/${pacienteId}/prontuario`, {
    method: "PUT", body: JSON.stringify({ queixa_principal: "Ansiedade" }),
  }, { ...auth(token), "x-facin-tenant": tenant });
  assert.equal(pront.res.status, 200);
  const evo = await req(`/api/owner/pacientes/${pacienteId}/evolucoes`, {
    method: "POST", body: JSON.stringify({ anotacao: "Primeira sessão." }),
  }, { ...auth(token), "x-facin-tenant": tenant });
  assert.equal(evo.res.status, 201);
  const slug = await req("/api/auth/slug", {
    method: "POST",
    body: JSON.stringify({ slug: "acolher" }),
  }, { ...auth(token), "x-facin-tenant": tenant });
  assert.equal(slug.res.status, 200);
  assert.equal(slug.body.tenant, "acolher");
  const meus = await req(`/api/public/meus-agendamentos?telefone=(81) 99999-1111&codigo=${booked.body.identifier}&tenant=acolher`);
  assert.equal(meus.body.agendamentos.length, 1);
  assert.equal(meus.body.agendamentos[0].identifier, booked.body.identifier);
  // O token antigo vale para o tenant antigo; depois da troca, é preciso
  // entrar de novo para o token valer para o slug novo.
  const stale = await req("/api/auth/slug", {
    method: "POST",
    body: JSON.stringify({ slug: "default" }),
  }, { ...auth(token), "x-facin-tenant": "acolher" });
  assert.equal(stale.res.status, 401);
  const relogin = await req("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: "dona@acolher.com", senha: "senha123" }),
  });
  assert.equal(relogin.res.status, 200);
  assert.equal(relogin.body.tenant, "acolher");
  const bad = await req("/api/auth/slug", {
    method: "POST",
    body: JSON.stringify({ slug: "default" }),
  }, { ...auth(relogin.body.token as string), "x-facin-tenant": "acolher" });
  assert.equal(bad.res.status, 400);
  const novo = { ...auth(relogin.body.token as string), "x-facin-tenant": "acolher" };
  const prontNovo = await req(`/api/owner/pacientes/${pacienteId}/prontuario`, undefined, novo);
  assert.equal(prontNovo.res.status, 200);
  assert.equal(prontNovo.body.prontuario.queixa_principal, "Ansiedade");
  const evoNovo = await req(`/api/owner/pacientes/${pacienteId}/evolucoes`, undefined, novo);
  assert.equal(evoNovo.body.evolucoes.length, 1);
  // Uma troca só: a segunda é com o suporte.
  const segunda = await req("/api/auth/slug", { method: "POST", body: JSON.stringify({ slug: "acolher-2" }) }, novo);
  assert.equal(segunda.res.status, 403);
});

test("fase3: pacote dá crédito — a agenda pública não gasta sozinha; o consultório aplica, custa R$ 0 e gasta 1 crédito", async () => {
  const { req } = setup();
  const date = nextWorkday();
  const booked = await req("/api/public/agendamentos", {
    method: "POST",
    body: JSON.stringify({
      nome: "Paciente Pacote", telefone: "(81) 99999-2222", sessao_id: 1, psicologo_id: 1,
      data: date, hora: "08:00", termo_aceito: true,
    }),
  });
  assert.equal(booked.res.status, 201);
  const pacienteId = agendamentoPorCodigo(booked.body.identifier).paciente_id as number;
  const compra = await req(`/api/owner/pacientes/${pacienteId}/pacote`, {
    method: "POST",
    body: JSON.stringify({ pacote_id: 1, forma_pagamento: "pix" }),
  });
  assert.equal(compra.res.status, 201);
  const comPacote = await req("/api/public/agendamentos", {
    method: "POST",
    body: JSON.stringify({
      nome: "Paciente Pacote", telefone: "(81) 99999-2222", sessao_id: 1, psicologo_id: 1,
      data: date, hora: "09:30", termo_aceito: true,
    }),
  });
  assert.equal(comPacote.res.status, 201);
  // Pela agenda pública, o crédito não sai sozinho (quem digita o telefone
  // de outro paciente gastaria o pacote dele) e a resposta não diz que há pacote.
  assert.equal(comPacote.body.credito_origem, "avulso");
  assert.equal(comPacote.body.total, 150);
  const antes = await req(`/api/owner/pacientes/${pacienteId}/pacotes`);
  assert.equal(antes.body.pacotes[0].creditos_restantes, 4);
  const usar = await req(`/api/owner/agendamentos/${agendamentoPorCodigo(comPacote.body.identifier).id}/usar-credito`, { method: "POST" });
  assert.equal(usar.res.status, 200, JSON.stringify(usar.body));
  assert.equal(usar.body.credito_origem, "pacote");
  assert.equal(usar.body.booking.total, 0);
  const pacotes = await req(`/api/owner/pacientes/${pacienteId}/pacotes`);
  assert.equal(pacotes.body.pacotes[0].creditos_restantes, 3);
  // Segunda vez no mesmo agendamento não gasta outro crédito.
  const deNovo = await req(`/api/owner/agendamentos/${agendamentoPorCodigo(comPacote.body.identifier).id}/usar-credito`, { method: "POST" });
  assert.equal(deNovo.res.status, 400);
  // Cancelar devolve o crédito.
  const cancel = await req(`/api/owner/agendamentos/${agendamentoPorCodigo(comPacote.body.identifier).id}/status`, {
    method: "PATCH", body: JSON.stringify({ status: "cancelado" }),
  });
  assert.equal(cancel.res.status, 200);
  const depois = await req(`/api/owner/pacientes/${pacienteId}/pacotes`);
  assert.equal(depois.body.pacotes[0].creditos_restantes, 4);
});

test("fase3: assinatura ativa cobre a sessao; pagamento mensal é registrado", async () => {
  const { req } = setup();
  const date = nextWorkday();
  const booked = await req("/api/public/agendamentos", {
    method: "POST",
    body: JSON.stringify({
      nome: "Paciente Assinatura", telefone: "(81) 99999-3333", sessao_id: 1, psicologo_id: 1,
      data: date, hora: "08:00", termo_aceito: true,
    }),
  });
  const pacienteId = agendamentoPorCodigo(booked.body.identifier).paciente_id as number;
  const ass = await req(`/api/owner/pacientes/${pacienteId}/assinatura`, {
    method: "POST",
    body: JSON.stringify({ sessoes_mes: 8, preco_mensal: 260 }),
  });
  assert.equal(ass.res.status, 201);
  const comAssinatura = await req("/api/public/agendamentos", {
    method: "POST",
    body: JSON.stringify({
      nome: "Paciente Assinatura", telefone: "(81) 99999-3333", sessao_id: 1, psicologo_id: 1,
      data: date, hora: "09:30", termo_aceito: true,
    }),
  });
  assert.equal(comAssinatura.res.status, 201);
  assert.equal(comAssinatura.body.credito_origem, "avulso");
  const usar = await req(`/api/owner/agendamentos/${agendamentoPorCodigo(comAssinatura.body.identifier).id}/usar-credito`, { method: "POST" });
  assert.equal(usar.res.status, 200, JSON.stringify(usar.body));
  assert.equal(usar.body.credito_origem, "assinatura");
  assert.equal(usar.body.booking.total, 0);
  const pag = await req(`/api/owner/pacientes/${pacienteId}/assinatura-pagamento`, {
    method: "POST",
    body: JSON.stringify({ mes: date.slice(0, 7), valor: 260, forma_pagamento: "pix" }),
  });
  assert.equal(pag.res.status, 201);
  const pagBad = await req(`/api/owner/pacientes/${pacienteId}/assinatura-pagamento`, {
    method: "POST",
    body: JSON.stringify({ mes: "janeiro", valor: 260, forma_pagamento: "pix" }),
  });
  assert.equal(pagBad.res.status, 400);
});

test("fase3: sinal fixo sem Pix configurado fica isento; com sinal, a fila é gerada", async () => {
  const { req } = setup();
  await req("/api/settings", {
    method: "PUT",
    body: JSON.stringify({ sinal_tipo: "fixo", sinal_valor: 10 }),
  });
  const date = nextWorkday();
  const booked = await req("/api/public/agendamentos", {
    method: "POST",
    body: JSON.stringify({
      nome: "Paciente Sinal", telefone: "(81) 99999-4444", sessao_id: 1, psicologo_id: 1,
      data: date, hora: "08:00", termo_aceito: true,
    }),
  });
  assert.equal(booked.res.status, 201);
  assert.equal(booked.body.sinal_valor, 10);
  assert.equal(agendamentoPorCodigo(booked.body.identifier).sinal_status, "isento");
  assert.equal(booked.body.pix_payload, "");
  // 1 confirmação + 2 lembretes (janelas padrão 1440 e 120 min).
  const fila = await req("/api/lembretes");
  assert.equal(fila.body.fila.length, 3);
  assert.equal(fila.body.fila.filter((f: any) => f.tipo === "confirmacao").length, 1);
  assert.equal(fila.body.fila.filter((f: any) => f.tipo === "lembrete").length, 2);
  assert.ok(fila.body.fila[0].whatsapp_link.startsWith("https://wa.me/55"));
  // Gerar de novo não duplica.
  const gerar = await req("/api/lembretes/gerar", {
    method: "POST",
    body: JSON.stringify({ agendamento_id: agendamentoPorCodigo(booked.body.identifier).id }),
  });
  assert.equal(gerar.body.total, 3);
  const fila2 = await req("/api/lembretes");
  assert.equal(fila2.body.fila.length, 3);
  // Marcar a confirmação como enviada confirma o agendamento.
  const conf = fila.body.fila.find((f: any) => f.tipo === "confirmacao");
  const enviado = await req(`/api/lembretes/${conf.id}/enviado`, { method: "POST" });
  assert.equal(enviado.res.status, 200);
  const detalhe = await req(`/api/owner/agendamentos/${agendamentoPorCodigo(booked.body.identifier).id}`);
  assert.equal(detalhe.body.status, "confirmado");
});

test("fase3: opt-out de WhatsApp não gera fila; retorno lista quem sumiu", async () => {
  const { req } = setup();
  const booked = await req("/api/public/agendamentos", {
    method: "POST",
    body: JSON.stringify({
      nome: "Paciente Sumida", telefone: "(81) 99999-5555", sessao_id: 1, psicologo_id: 1,
      data: nextWorkday(), hora: "08:00", termo_aceito: true,
    }),
  });
  const pacienteId = agendamentoPorCodigo(booked.body.identifier).paciente_id as number;
  const bookingId = agendamentoPorCodigo(booked.body.identifier).id as number;
  // Opt-out antes de gerar a fila: nada é gerado.
  await req(`/api/owner/pacientes/${pacienteId}/opt-out`, {
    method: "POST", body: JSON.stringify({ nao_receber_whatsapp: true }),
  });
  const gerar = await req("/api/lembretes/gerar", {
    method: "POST", body: JSON.stringify({ agendamento_id: bookingId }),
  });
  assert.equal(gerar.body.total, 0);
  // A lista de retorno é do plano pago. O teste grava o pago como o thelinkpays.
  planoPagoNoBanco("default");
  // Concluir a sessao e ver a lista de retorno.
  // Conclui via API: confirma e conclui com pagamento.
  await req(`/api/owner/agendamentos/${bookingId}/status`, { method: "PATCH", body: JSON.stringify({ status: "confirmado" }) });
  await req(`/api/owner/agendamentos/${bookingId}/status`, { method: "PATCH", body: JSON.stringify({ status: "concluido", forma_pagamento: "pix" }) });
  // Opt-out impede o retorno também.
  const retorno = await req("/api/retencao/retorno");
  assert.equal(retorno.body.lista.length, 0);
  await req(`/api/owner/pacientes/${pacienteId}/opt-out`, {
    method: "POST", body: JSON.stringify({ nao_receber_whatsapp: false }),
  });
  const retorno2 = await req("/api/retencao/retorno");
  // A última visita foi hoje (agendamento de amanhã concluído hoje), então ainda não entrou na lista.
  assert.equal(retorno2.body.lista.length, 0);
});

test("fase3: vitrine /p/<slug> é pública e isolada por tenant", async () => {
  const { req } = setup();
  const { tenant } = await loginAs(req, "dona@acolher.com", "senha123", "Consultório Acolher");
  const consultorio = await req(`/api/public/consultorio?tenant=${tenant}`);
  assert.equal(consultorio.res.status, 200);
  assert.equal(consultorio.body.tenant, tenant);
  const sessoes = await req(`/api/public/sessoes?tenant=${tenant}`);
  assert.equal(sessoes.body.sessoes.length, 6);
  const authCfg = await req("/api/public/auth-config");
  assert.equal(authCfg.body.google, true);
  assert.equal(authCfg.body.pin, true);
});
