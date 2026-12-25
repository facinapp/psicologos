/**
 * Identificadores de agendamento — `SES-N-XXXXXXX` (SES-1-K7QF9AM, ...).
 *
 * O número é só rótulo e ordem. O sufixo de 7 caracteres aleatórios (31
 * símbolos, sem viés: ~34,7 bits) é o que faz do código um segredo: com
 * `SES-N` puro, quem sabia o telefone de alguém percorria N = 1, 2, 3... e
 * via, cancelava e remarcava a sessão de terapia dessa pessoa. As rotas
 * públicas só aceitam o formato novo (`codigoPublicoValido`); um código
 * antigo, sem sufixo, só o consultório vê e mexe, pelo painel.
 *
 * O número vem de um contador ÚNICO do D1 (`_meta.booking_counter`),
 * incrementado numa instrução só (UPDATE ... RETURNING), sem corrida entre
 * dois pedidos. Antes era SELECT e depois gravação: dois agendamentos ao
 * mesmo tempo pegavam o mesmo número e um deles falhava com erro 500.
 *
 * Na primeira chamada de cada isolate, o contador é alinhado ao maior número
 * já usado, para nunca repetir um identificador emitido antes.
 */
import { get, run } from "../db.ts";

let alinhado = false;

async function alinharContador(): Promise<void> {
  await run("INSERT OR IGNORE INTO _meta (key, value) VALUES ('booking_counter', '0')");
  const maior = await get<{ n: number | null }>(
    "SELECT MAX(CAST(SUBSTR(identifier, INSTR(identifier, '-') + 1) AS INTEGER)) as n FROM agendamentos",
  );
  const n = Number(maior?.n ?? 0);
  if (Number.isFinite(n) && n > 0) {
    await run(
      "UPDATE _meta SET value = CAST(? AS TEXT) WHERE key = 'booking_counter' AND CAST(value AS INTEGER) < ?",
      [n, n],
    );
  }
  alinhado = true;
}

/** Próximo identificador de agendamento (único no D1 inteiro). */
export async function nextBookingIdentifier(): Promise<string> {
  if (!alinhado) await alinharContador();
  const incrementar = () => get<{ value: string }>(
    "UPDATE _meta SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT) WHERE key = 'booking_counter' RETURNING value",
  );
  let row = await incrementar();
  if (!row) {
    // Banco sem a linha do contador (ex.: D1 recém-criado): cria, alinha e tenta de novo.
    await alinharContador();
    row = await incrementar();
  }
  const next = parseInt(row?.value ?? "", 10);
  if (!Number.isFinite(next)) throw new Error("Contador de agendamentos indisponível.");
  const prefix = await get<{ value: string }>("SELECT value FROM _meta WHERE key = 'booking_prefix'");
  return `${prefix?.value || "SES"}-${next}-${sufixoAleatorio()}`;
}

/** Sem 0/O, 1/I/L: o paciente lê o código no WhatsApp e digita. */
const ALFABETO = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const TAMANHO_SUFIXO = 7;

/** Formato que as rotas públicas aceitam: prefixo, número e o sufixo aleatório. */
const CODIGO_PUBLICO_RE = new RegExp(`^[A-Z]{1,8}-\\d{1,12}-[${ALFABETO}]{${TAMANHO_SUFIXO}}$`);

/** O código é do formato novo (com sufixo aleatório)? Código antigo `SES-N`, ou o de
 * 6 símbolos que nunca chegou à produção, fica de fora das rotas públicas. */
export function codigoPublicoValido(codigo: string): boolean {
  return CODIGO_PUBLICO_RE.test(codigo);
}

function sufixoAleatorio(tamanho = TAMANHO_SUFIXO): string {
  // Sorteio com rejeição: byte >= 248 (8 * 31) é descartado, então cada
  // símbolo sai com a mesma chance (log2(31) = 4,95 bits cada).
  let out = "";
  while (out.length < tamanho) {
    for (const b of crypto.getRandomValues(new Uint8Array(tamanho * 2))) {
      if (b < 248 && out.length < tamanho) out += ALFABETO[b % ALFABETO.length];
    }
  }
  return out;
}
