/**
 * Seed do piloto consultório — dados de exemplo em PT-BR, sem dado real.
 *
 * Psicólogos com CRP, tipos de sessão 1:1 (capacidade 1), pacientes,
 * produtos do consultório e pacotes de sessões. O seed só insere quando
 * a tabela está vazia no D1 inteiro (piloto) ou quando o tenant novo não
 * tem psicologos (seedTenant, cadastro).
 * Sample data must never fail a request; retry on the next one.
 */
import { get, query, run } from "./db.ts";

 /** [id, name, email, title, color, comissao_percent, crp] */
const PSICOLOGOS: ReadonlyArray<readonly [number, string, string, string, string, number, string]> = [
  [1, "Mariana Costa", "", "Terapia Cognitivo-Comportamental", "#12663D", 30, "CRP 06/123456"],
  [2, "Rafael Almeida", "", "Terapia de Casal", "#0D4F2F", 30, "CRP 06/234567"],
  [3, "Beatriz Lima", "", "Psicanálise", "#78440A", 25, "CRP 06/345678"],
  [4, "Thiago Santos", "", "Terapia Humanista", "#57534C", 25, "CRP 06/456789"],
];

/**
 * [id, name, description, duration, price, capacidade, color, category]
 * Sessões 1:1 — capacidade sempre 1. O atendimento é individual.
 */
const SESSOES: ReadonlyArray<readonly [number, string, string, number, number, number, string, string]> = [
  [1, "Terapia Individual", "Sessão individual de 50 minutos.", 50, 150, 1, "#12663D", "individual"],
  [2, "Terapia de Casal", "Sessão para o casal, 60 minutos.", 60, 220, 1, "#0D4F2F", "casal"],
  [3, "Terapia Familiar", "Sessão com a família, 60 minutos.", 60, 220, 1, "#78440A", "familiar"],
  [4, "Avaliação Psicológica", "Primeira avaliação, 60 minutos.", 60, 180, 1, "#57534C", "avaliacao"],
  [5, "Atendimento Online", "Sessão individual por vídeo, 50 minutos.", 50, 130, 1, "#12663D", "online"],
  [6, "Terapia Infantil", "Sessão com criança, 50 minutos.", 50, 150, 1, "#0D4F2F", "infantil"],
];

/** [id, name, email, phone] */
const PACIENTES: ReadonlyArray<readonly [number, string, string, string]> = [
  [1, "Ana Souza", "", "(81) 99911-2233"],
  [2, "Bruno Almeida", "", "(81) 98822-3344"],
  [3, "Carla Mendes", "", "(81) 97733-4455"],
  [4, "Diego Ferreira", "", "(81) 96644-5566"],
];

/** [id, name, brand, category, price, cost, stock] */
const PRODUTOS: ReadonlyArray<readonly [number, string, string, string, number, number, number]> = [
  [1, "Caderno de registro emocional", "Consultório", "material", 29.9, 12, 20],
  [2, "Livro Ansiedade: guia prático", "Consultório", "livro", 49.9, 22, 10],
  [3, "Baralho terapêutico", "Consultório", "material", 79.9, 35, 8],
];

/** [id, nome, sessoes_inclusas, preco, validade_dias, ativo] */
const PACOTES: ReadonlyArray<readonly [number, string, number, number, number, number]> = [
  [1, "Pacote 4 sessões", 4, 540, 60, 1],
  [2, "Pacote 8 sessões", 8, 1000, 120, 1],
];

async function seedIfEmpty(
  table: string,
  cols: string[],
  rows: ReadonlyArray<readonly unknown[]>,
): Promise<void> {
  const row = await get<{ count: number }>(`SELECT COUNT(*) as count FROM ${table}`);
  if ((row?.count ?? 0) > 0) return;
  const placeholders = cols.map(() => "?").join(", ");
  for (const values of rows) {
    await run(`INSERT INTO ${table} (${cols.join(", ")}) VALUES (${placeholders})`, [...values]);
  }
}

export async function ensureSeeded(): Promise<void> {
  try {
    await run("INSERT OR IGNORE INTO _meta (key, value) VALUES ('booking_counter', '0')");
    await run("INSERT OR IGNORE INTO _meta (key, value) VALUES ('booking_prefix', 'SES')");
    await seedIfEmpty("psicologos", ["id", "name", "email", "title", "color", "comissao_percent", "crp"], PSICOLOGOS);
    await seedIfEmpty("sessoes", ["id", "name", "description", "duration", "price", "capacidade", "color", "category"], SESSOES);
    await seedIfEmpty("pacientes", ["id", "name", "email", "phone"], PACIENTES);
    await seedIfEmpty("produtos", ["id", "name", "brand", "category", "price", "cost", "stock"], PRODUTOS);
    await seedIfEmpty("pacotes", ["id", "nome", "sessoes_inclusas", "preco", "validade_dias", "ativo"], PACOTES);
  } catch {
    // Sample data must never fail a request; retry on the next one.
  }
}

/**
 * Seed de um tenant novo (cadastro): os mesmos psicologos, sessoes,
 * produtos e pacotes de exemplo do piloto, com o tenant_id do novo tenant
 * e ids próprios (autoincremento). Idempotente: se o tenant já tem
 * psicologos, não faz nada.
 */
export async function seedTenant(tenant: string): Promise<void> {
  const existing = await get<{ count: number }>(
    "SELECT COUNT(*) as count FROM psicologos WHERE tenant_id = ?", [tenant],
  );
  if ((existing?.count ?? 0) > 0) return;
  for (const [, name, email, title, color, comissao, crp] of PSICOLOGOS) {
    await run(
      "INSERT INTO psicologos (tenant_id, name, email, title, color, comissao_percent, crp) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [tenant, name, email, title, color, comissao, crp],
    );
  }
  for (const [, name, description, duration, price, capacidade, color, category] of SESSOES) {
    await run(
      "INSERT INTO sessoes (tenant_id, name, description, duration, price, capacidade, color, category) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      [tenant, name, description, duration, price, capacidade, color, category],
    );
  }
  for (const [, name, brand, category, price, cost, stock] of PRODUTOS) {
    await run(
      "INSERT INTO produtos (tenant_id, name, brand, category, price, cost, stock) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [tenant, name, brand, category, price, cost, stock],
    );
  }
  for (const [, nome, sessoesInclusas, preco, validadeDias, ativo] of PACOTES) {
    await run(
      "INSERT INTO pacotes (tenant_id, nome, sessoes_inclusas, preco, validade_dias, ativo) VALUES (?, ?, ?, ?, ?, ?)",
      [tenant, nome, sessoesInclusas, preco, validadeDias, ativo],
    );
  }
  await run(
    "INSERT OR IGNORE INTO tenants (tenant_id, nome, whatsapp) VALUES (?, '', '')",
    [tenant],
  );
}

export async function listPsicólogos(tenant: string): Promise<unknown[]> {
  return query("SELECT * FROM psicologos WHERE tenant_id = ? ORDER BY name", [tenant]);
}
