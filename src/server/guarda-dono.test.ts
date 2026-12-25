import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "./index.ts";
import { makeTestDb } from "./test-db.ts";
import { comoDono } from "./test-helpers.ts";

function setup(envExtra: Record<string, unknown> = {}) {
  const { db, sqlite } = makeTestDb();
  const app = createApp();
  const env = { DB: db as never, ...envExtra };
  const req = async (path: string, init?: RequestInit, headers?: Record<string, string>) => {
    const comToken = await comoDono(sqlite, path, { "content-type": "application/json", ...(headers ?? {}) });
    const res = await app.request(path, { ...init, headers: comToken }, env);
    const body = await res.json().catch(() => ({}));
    return { res, body: body as Record<string, any> };
  };
  return { req };
}

test("guarda: token da conta abre a rota do dono só no próprio tenant; PIN só com a conta logada", async () => {
  const { req } = setup();
  const cad = await req("/api/auth/cadastro", {
    method: "POST",
    body: JSON.stringify({ email: "dona@acolher.com", senha: "senha123", nome_psicologos: "Consultório Acolher" }),
  });
  assert.equal(cad.res.status, 201);
  const token = cad.body.token as string;
  const tenant = cad.body.tenant as string;
  const dono = { authorization: `Bearer ${token}`, "x-facin-tenant": tenant };

  const ok = await req("/api/owner/resumo", undefined, dono);
  assert.equal(ok.res.status, 200);

  const me = await req("/api/owner/me", undefined, dono);
  assert.equal(me.res.status, 200);
  assert.equal(me.body.tenant, tenant);

  const semToken = await req("/api/owner/resumo", undefined, { "x-facin-tenant": tenant, authorization: "" });
  assert.equal(semToken.res.status, 401);

  const outroCad = await req("/api/auth/cadastro", {
    method: "POST",
    body: JSON.stringify({ email: "outro@bela.com", senha: "senha123", nome_psicologos: "Consultório Bela Mente" }),
  });
  assert.equal(outroCad.res.status, 201);
  const cruzado = await req("/api/owner/resumo", undefined, {
    authorization: `Bearer ${outroCad.body.token}`,
    "x-facin-tenant": tenant,
  });
  assert.ok(cruzado.res.status === 401 || cruzado.res.status === 403);

  // Sem a conta logada, ninguém cria o PIN de um consultório cadastrado.
  const pinSemConta = await req("/api/owner/setup", {
    method: "POST",
    body: JSON.stringify({ pin: "246802" }),
  }, { "x-facin-tenant": tenant });
  assert.equal(pinSemConta.res.status, 404);
  const pinCriado = await req("/api/owner/setup", {
    method: "POST",
    body: JSON.stringify({ pin: "246802" }),
  }, dono);
  assert.equal(pinCriado.res.status, 200);
  const pin = await req("/api/owner/login", {
    method: "POST",
    body: JSON.stringify({ pin: "246802" }),
  }, { "x-facin-tenant": tenant });
  assert.equal(pin.res.status, 200);
  const comPin = await req("/api/owner/me", undefined, {
    authorization: `Bearer ${pin.body.token}`,
    "x-facin-tenant": tenant,
  });
  assert.equal(comPin.res.status, 200);
  assert.equal(comPin.body.tenant, tenant);
});

test("ajustes: nome vazio vem de tenants.nome e o salvamento grava em configuracoes", async () => {
  const { req } = setup();
  const cad = await req("/api/auth/cadastro", {
    method: "POST",
    body: JSON.stringify({ email: "dona@acolher.com", senha: "senha123", nome_psicologos: "Consultório Acolher" }),
  });
  const tenant = cad.body.tenant as string;
  const lido = await req(`/api/settings?tenant=${tenant}`);
  assert.equal(lido.res.status, 200);
  assert.equal(lido.body.nome, "Consultório Acolher");

  const salvo = await req(`/api/settings?tenant=${tenant}`, {
    method: "PUT",
    body: JSON.stringify({ nome: "Acolher Centro" }),
  });
  assert.equal(salvo.res.status, 200);
  assert.equal(salvo.body.settings.nome, "Acolher Centro");

  const deNovo = await req(`/api/settings?tenant=${tenant}`);
  assert.equal(deNovo.body.nome, "Acolher Centro");
  const publico = await req(`/api/public/consultorio?tenant=${tenant}`);
  assert.equal(publico.body.nome, "Acolher Centro");
});
