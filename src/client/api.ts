/** Cliente HTTP mínimo do facin-psicologos (fetch + JSON). */

const TOKEN_KEY = "facin_token";
const TENANT_KEY = "facin_tenant";

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null, tenant?: string): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
    if (tenant) localStorage.setItem(TENANT_KEY, tenant);
  } catch { /* sem storage — segue sem sessão */ }
}

export function getTenant(): string | null {
  try {
    return localStorage.getItem(TENANT_KEY);
  } catch {
    return null;
  }
}

function mensagemFalha(status: number, data: { error?: unknown }): string {
  const bruto = typeof data.error === "string" ? data.error.trim() : "";
  if (bruto && !/^(failed|error|unauthorized|forbidden|not found|internal|network|bad request|unexpected)/i.test(bruto)) {
    return bruto;
  }
  if (status === 401) return "Entre com a sua conta para continuar.";
  if (status === 403) return "Você não tem acesso a isto.";
  if (status === 404) return "Não encontramos o que você pediu.";
  if (status === 409) return "Isto já existe ou entrou em conflito.";
  if (status >= 500) return "O consultório não respondeu. Tente de novo.";
  return "Não foi possível concluir. Tente de novo.";
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error("Sem conexão. Verifique a internet e tente de novo.");
  }
  const data = await res.json().catch(() => ({})) as { error?: unknown };
  if (!res.ok) throw new Error(mensagemFalha(res.status, data));
  return data as T;
}

export interface Sessão {
  id: number;
  name: string;
  description: string;
  duration: number;
  price: number;
  capacidade: number;
  color: string;
  category: string;
}

export interface Psicólogo {
  id: number;
  name: string;
  email?: string;
  title: string;
  crp?: string;
  color?: string;
  comissao_percent?: number;
}

export interface Prontuario {
  id?: number;
  paciente_id: number;
  queixa_principal: string;
  historico: string;
  observacoes: string;
  atualizado_em?: string;
}

export interface Evolucao {
  id: number;
  paciente_id: number;
  agendamento_id: number | null;
  psicologo_id: number | null;
  psicologo_name?: string;
  sessao_name?: string;
  data: string;
  anotacao: string;
}

export interface Paciente {
  id: number;
  name: string;
  email: string;
  phone: string;
  nao_receber_whatsapp?: number;
  assinante?: number;
  assinatura_desde?: string;
}

export interface Produto {
  id: number;
  name: string;
  brand: string;
  category: string;
  price: number;
  cost: number;
  stock: number;
}

export interface Pacote {
  id: number;
  nome: string;
  sessoes_inclusas: number;
  preco: number;
  validade_dias: number;
  ativo: number;
}

export interface Agendamento {
  id: number;
  identifier: string;
  paciente_id: number;
  sessao_id: number;
  psicologo_id: number;
  scheduled_date: string;
  start_time: string;
  end_time: string;
  status: string;
  origem: string;
  observacoes: string;
  termo_aceito: number;
  /** Segredo do link do termo (só o painel vê). */
  termo_chave?: string;
  total: number;
  forma_pagamento: string;
  comissao_valor: number;
  credito_origem: string;
  sinal_valor: number;
  sinal_status: string;
  paciente_name?: string;
  paciente_phone?: string;
  sessao_name?: string;
  psicologo_name?: string;
}

export interface FilaItem {
  id: number;
  agendamento_id: number;
  identifier: string;
  paciente_name: string;
  paciente_phone: string;
  tipo: string;
  janela_min: number | null;
  mensagem: string;
  enviar_apos: string;
  status: string;
  whatsapp_link: string;
  scheduled_date: string;
  start_time: string;
}
