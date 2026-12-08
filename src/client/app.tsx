/** Painel do dono — hoje, sessoes, pacientes e caixa (navegação inferior, 4 abas). */
import { useEffect, useState } from "preact/hooks";
import { api, getToken, setToken, type Agendamento, type Sessão, type Psicólogo, type Paciente, type Produto, type Pacote, type FilaItem, type Prontuario, type Evolucao } from "./api";
import { LoginView } from "./components/login-view";
import { SettingsView } from "./components/settings-view";
import { MessagesView } from "./components/messages-view";
import { DateInput, parseDateInput, formatDateInput } from "./components/date-input";

function formatBRL(value: number): string {
  return (value ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function hojeISO(): string {
  return new Date().toISOString().slice(0, 10);
}

function statusPill(status: string): { bg: string; color: string; label: string } {
  switch (status) {
    case "agendado": return { bg: "#FBF0D9", color: "#78440A", label: "Agendado" };
    case "confirmado": return { bg: "#E3F1EA", color: "#0D4F2F", label: "Confirmado" };
    case "concluido": return { bg: "#E3F1EA", color: "#0D4F2F", label: "Concluído" };
    case "cancelado": return { bg: "#FBE6E4", color: "#8B1D1D", label: "Cancelado" };
    case "lista_espera": return { bg: "#E7E2D7", color: "#4A4640", label: "Lista de espera" };
    default: return { bg: "#E7E2D7", color: "#4A4640", label: status };
  }
}

type Aba = "hoje" | "sessoes" | "pacientes" | "caixa" | "mensagens" | "config";

export function App() {
  const [logado, setLogado] = useState(false);
  const [checando, setChecando] = useState(true);
  const [aba, setAba] = useState<Aba>("hoje");

  useEffect(() => {
    const token = getToken();
    if (!token) {
      api<{ hasPin: boolean }>("GET", "/api/owner/status")
        .then((s) => {
          if (!s.hasPin && !s.accessConfigured) setLogado(true);
          setChecando(false);
        })
        .catch(() => setChecando(false));
    } else {
      setLogado(true);
      setChecando(false);
    }
  }, []);

  if (checando) return <p style={{ padding: 20, color: "#57534C" }}>Carregando...</p>;
  if (!logado) return <LoginView onLogin={() => setLogado(true)} />;

  return (
    <div style={{ maxWidth: 480, margin: "0 auto", padding: "20px 20px 96px" }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 0" }}>
        <p style={{ margin: 0, fontWeight: 700, fontSize: 24, color: "#12663D" }}>facin</p>
        <div style={{ display: "flex", gap: 8 }}>
          <button class="btn-secondary" style={{ width: "auto", height: 40, padding: "0 12px" }} onClick={() => setAba("mensagens")}>
            Mensagens
          </button>
          <button class="btn-secondary" style={{ width: "auto", height: 40, padding: "0 12px" }} onClick={() => setAba("config")}>
            Ajustes
          </button>
          <button
            class="btn-secondary"
            style={{ width: "auto", height: 40, padding: "0 12px" }}
            onClick={() => { setToken(null); setLogado(false); }}
          >
            Sair
          </button>
        </div>
      </header>

      {aba === "hoje" && <Hoje />}
      {aba === "sessoes" && <SessõesTab />}
      {aba === "pacientes" && <PacientesTab />}
      {aba === "caixa" && <CaixaTab />}
      {aba === "mensagens" && <MessagesView />}
      {aba === "config" && <SettingsView />}

      <nav
        style={{
          position: "fixed", left: 0, right: 0, bottom: 0, background: "#FAF8F4",
          borderTop: "1px solid #D4CEC2", display: "flex", zIndex: 10,
        }}
      >
        {(["hoje", "sessoes", "pacientes", "caixa"] as Aba[]).map((t) => (
          <button
            key={t}
            style={{
              flex: 1, height: 64, border: "none", cursor: "pointer",
              background: "none", color: aba === t ? "#12663D" : "#57534C",
              fontWeight: aba === t ? 700 : 500, fontSize: 14,
            }}
            onClick={() => setAba(t)}
          >
            {t === "hoje" && "Hoje"}
            {t === "sessoes" && "Sessões"}
            {t === "pacientes" && "Pacientes"}
            {t === "caixa" && "Caixa"}
          </button>
        ))}
      </nav>
    </div>
  );
}

function Hoje() {
  const [data, setData] = useState(hojeISO());
  const [resumo, setResumo] = useState<null | {
    total: number; por_status: Record<string, number>; receita: number; proximos: Agendamento[];
  }>(null);
  const [fila, setFila] = useState<FilaItem[]>([]);
  const [retorno, setRetorno] = useState<Array<{
    paciente_id: number; paciente_name: string; paciente_phone: string;
    ultima_visita: string; dias_sem_visita: number; mensagem: string; whatsapp_link: string;
  }>>([]);
  const [erro, setErro] = useState("");
  const [forma, setForma] = useState<Record<number, string>>({});

  async function carregar(d: string) {
    try {
      const r = await api<{ total: number; por_status: Record<string, number>; receita: number; proximos: Agendamento[] }>(
        "GET", `/api/owner/resumo?data=${d}`,
      );
      setResumo(r);
      const f = await api<{ fila: FilaItem[] }>("GET", "/api/lembretes");
      setFila(f.fila);
      const ret = await api<{ lista: typeof retorno }>("GET", "/api/retencao/retorno");
      setRetorno(ret.lista);
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  useEffect(() => { carregar(data); }, [data]);

  async function mudarStatus(id: number, status: string) {
    try {
      const body: Record<string, unknown> = { status };
      if (status === "concluido") {
        const f = forma[id];
        if (!f) { setErro("Escolha a forma de pagamento para concluir."); return; }
        body.forma_pagamento = f;
      }
      await api("PATCH", `/api/owner/agendamentos/${id}/status`, body);
      await carregar(data);
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  async function marcarEnviado(id: number) {
    try {
      await api("POST", `/api/lembretes/${id}/enviado`);
      await carregar(data);
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  return (
    <div>
      <h1 style={{ fontSize: 24, margin: "8px 0 4px" }}>Dia organizado</h1>
      <div style={{ marginBottom: 16 }}>
        <DateInput
          value={formatDateInput(data)}
          onChange={(v) => {
            const iso = parseDateInput(v);
            if (iso) { setData(iso); }
          }}
        />
      </div>
      {erro && <p style={{ color: "#8B1D1D", background: "#FBE6E4", border: "1px solid #C8524B", borderRadius: 12, padding: 12 }}>{erro}</p>}
      {resumo && (
        <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
          <div class="card" style={{ flex: 1, textAlign: "center" }}>
            <p class="font-mono" style={{ margin: 0, fontSize: 24, fontWeight: 700 }}>{resumo.total}</p>
            <p style={{ margin: 0, color: "#57534C", fontSize: 13 }}>sessões no dia</p>
          </div>
          <div class="card" style={{ flex: 1, textAlign: "center" }}>
            <p class="font-mono" style={{ margin: 0, fontSize: 24, fontWeight: 700 }}>{formatBRL(resumo.receita)}</p>
            <p style={{ margin: 0, color: "#57534C", fontSize: 13 }}>receita do dia</p>
          </div>
        </div>
      )}

      <h2 style={{ fontSize: 18, margin: "20px 0 12px" }}>Próximas sessões</h2>
      {resumo?.proximos.length === 0 && <p style={{ color: "#57534C" }}>Nada agendado neste dia.</p>}
      {resumo?.proximos.map((b) => {
        const pill = statusPill(b.status);
        return (
          <div key={b.id} class="card" style={{ marginBottom: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
              <p style={{ margin: 0, fontWeight: 600 }}>{b.paciente_name}</p>
              <span class="pill" style={{ background: pill.bg, color: pill.color }}>{pill.label}</span>
            </div>
            <p style={{ margin: "6px 0 0", color: "#4A4640", fontSize: 14 }}>
              {b.sessao_name} com {b.psicologo_name}
            </p>
            <p class="font-mono" style={{ margin: "4px 0 0", color: "#57534C", fontSize: 14 }}>
              {b.start_time} às {b.end_time} · {formatBRL(b.total)}
              {b.credito_origem !== "avulso" ? ` · ${b.credito_origem}` : ""}
            </p>
            <p style={{ margin: "4px 0 0", color: "#57534C", fontSize: 13 }}>Código {b.identifier}</p>
            {b.sinal_status === "pendente" && (
              <p style={{ margin: "8px 0 0", color: "#78440A", background: "#FBF0D9", borderRadius: 8, padding: "8px 10px", fontSize: 14 }}>
                Sinal de {formatBRL(b.sinal_valor)} aguardando confirmação.
                <button
                  style={{ background: "none", border: "none", color: "#78440A", fontWeight: 700, marginLeft: 8, cursor: "pointer" }}
                  onClick={async () => {
                    await api("POST", `/api/owner/agendamentos/${b.id}/sinal-confirmado`);
                    await carregar(data);
                  }}
                >
                  Confirmar recebimento
                </button>
              </p>
            )}
            <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
              {b.status === "agendado" && (
                <button class="btn-secondary" style={{ height: 44, flex: 1 }} onClick={() => mudarStatus(b.id, "confirmado")}>
                  Confirmar
                </button>
              )}
              {b.status === "confirmado" && (
                <>
                  <select
                    class="field"
                    style={{ height: 44, flex: 1 }}
                    value={forma[b.id] ?? ""}
                    onChange={(e) => setForma({ ...forma, [b.id]: (e.target as HTMLSelectElement).value })}
                  >
                    <option value="">Pagamento...</option>
                    <option value="pix">Pix</option>
                    <option value="dinheiro">Dinheiro</option>
                    <option value="cartao">Cartão</option>
                  </select>
                  <button class="btn-primary" style={{ height: 44, flex: 1 }} onClick={() => mudarStatus(b.id, "concluido")}>
                    Concluir
                  </button>
                </>
              )}
              {(b.status === "agendado" || b.status === "confirmado") && (
                <button class="btn-secondary" style={{ height: 44, flex: 1 }} onClick={() => mudarStatus(b.id, "cancelado")}>
                  Cancelar
                </button>
              )}
            </div>
          </div>
        );
      })}

      <h2 style={{ fontSize: 18, margin: "24px 0 12px" }}>Confirmar hoje</h2>
      {fila.filter((f) => f.tipo === "confirmacao" && f.status === "pendente").length === 0 && (
        <p style={{ color: "#57534C" }}>Nada para confirmar agora.</p>
      )}
      {fila.filter((f) => f.tipo === "confirmacao" && f.status === "pendente").map((f) => (
        <div key={f.id} class="card" style={{ marginBottom: 12 }}>
          <p style={{ margin: 0, fontWeight: 600 }}>{f.paciente_name} — {f.identifier}</p>
          <p style={{ margin: "6px 0", color: "#4A4640", fontSize: 14 }}>{f.mensagem}</p>
          <div style={{ display: "flex", gap: 8 }}>
            <a href={f.whatsapp_link} target="_blank" rel="noreferrer" class="btn-primary" style={{ textDecoration: "none", height: 44, flex: 1 }}>
              Enviar no WhatsApp
            </a>
            <button class="btn-secondary" style={{ height: 44, flex: 1 }} onClick={() => marcarEnviado(f.id)}>
              Marcar enviado
            </button>
          </div>
        </div>
      ))}

      <h2 style={{ fontSize: 18, margin: "24px 0 12px" }}>Lembretes para enviar</h2>
      {fila.filter((f) => f.tipo === "lembrete" && f.status === "pendente").length === 0 && (
        <p style={{ color: "#57534C" }}>Nenhum lembrete pendente.</p>
      )}
      {fila.filter((f) => f.tipo === "lembrete" && f.status === "pendente").map((f) => (
        <div key={f.id} class="card" style={{ marginBottom: 12 }}>
          <p style={{ margin: 0, fontWeight: 600 }}>{f.paciente_name} — {f.identifier}</p>
          <p style={{ margin: "6px 0", color: "#4A4640", fontSize: 14 }}>{f.mensagem}</p>
          <div style={{ display: "flex", gap: 8 }}>
            <a href={f.whatsapp_link} target="_blank" rel="noreferrer" class="btn-primary" style={{ textDecoration: "none", height: 44, flex: 1 }}>
              Enviar no WhatsApp
            </a>
            <button class="btn-secondary" style={{ height: 44, flex: 1 }} onClick={() => marcarEnviado(f.id)}>
              Marcar enviado
            </button>
          </div>
        </div>
      ))}

      <h2 style={{ fontSize: 18, margin: "24px 0 12px" }}>Hora de voltar</h2>
      {retorno.length === 0 && <p style={{ color: "#57534C" }}>Ninguém sumido por aqui.</p>}
      {retorno.map((r) => (
        <div key={r.paciente_id} class="card" style={{ marginBottom: 12 }}>
          <p style={{ margin: 0, fontWeight: 600 }}>{r.paciente_name}</p>
          <p style={{ margin: "4px 0", color: "#4A4640", fontSize: 14 }}>
            Última visita {formatDateInput(r.ultima_visita)} · {r.dias_sem_visita} dias sem aparecer
          </p>
          <p style={{ margin: "4px 0", color: "#4A4640", fontSize: 14 }}>{r.mensagem}</p>
          <a href={r.whatsapp_link} target="_blank" rel="noreferrer" class="btn-primary" style={{ textDecoration: "none", height: 44 }}>
            Chamar no WhatsApp
          </a>
        </div>
      ))}
    </div>
  );
}

function SessõesTab() {
  const [sessoes, setSessões] = useState<Sessão[]>([]);
  const [psicologos, setPsicólogos] = useState<Psicólogo[]>([]);
  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [pacotes, setPacotes] = useState<Pacote[]>([]);
  const [erro, setErro] = useState("");
  const [novaSessão, setNovaSessão] = useState({ name: "", description: "", duration: 50, price: 150, capacidade: 1 });

  async function carregar() {
    try {
      const a = await api<{ sessoes: Sessão[] }>("GET", "/api/owner/sessoes");
      setSessões(a.sessoes);
      const p = await api<{ psicologos: Psicólogo[] }>("GET", "/api/owner/psicologos");
      setPsicólogos(p.psicologos);
      const pr = await api<{ produtos: Produto[] }>("GET", "/api/owner/produtos");
      setProdutos(pr.produtos);
      const pc = await api<{ pacotes: Pacote[] }>("GET", "/api/owner/pacotes");
      setPacotes(pc.pacotes);
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  useEffect(() => { carregar(); }, []);

  async function criarSessão() {
    setErro("");
    try {
      await api("POST", "/api/owner/sessoes", { ...novaSessão, color: "#12663D", category: "sessao" });
      setNovaSessão({ name: "", description: "", duration: 50, price: 150, capacidade: 1 });
      await carregar();
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  return (
    <div>
      <h1 style={{ fontSize: 24, margin: "8px 0 4px" }}>Sessões e psicólogos</h1>
      {erro && <p style={{ color: "#8B1D1D" }}>{erro}</p>}

      <h2 style={{ fontSize: 18, margin: "20px 0 12px" }}>Sessões</h2>
      {sessoes.map((a) => (
        <div key={a.id} class="card" style={{ marginBottom: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
            <p style={{ margin: 0, fontWeight: 600 }}>{a.name}</p>
            <p class="font-mono" style={{ margin: 0, fontWeight: 700 }}>{formatBRL(a.price)}</p>
          </div>
          <p style={{ margin: "4px 0 0", color: "#57534C", fontSize: 14 }}>
            {a.duration} min · {a.capacidade === 1 ? "atendimento individual" : `até ${a.capacidade} pacientes`}
          </p>
        </div>
      ))}
      <div class="card" style={{ marginTop: 8 }}>
        <p style={{ margin: "0 0 12px", fontWeight: 600 }}>Nova sessão</p>
        <label class="label">Nome</label>
        <input class="field" value={novaSessão.name} onInput={(e) => setNovaSessão({ ...novaSessão, name: (e.target as HTMLInputElement).value })} />
        <div style={{ marginTop: 12 }}>
          <label class="label">Descrição</label>
          <input class="field" value={novaSessão.description} onInput={(e) => setNovaSessão({ ...novaSessão, description: (e.target as HTMLInputElement).value })} />
        </div>
        <div style={{ display: "flex", gap: 12, marginTop: 12 }}>
          <div style={{ flex: 1 }}>
            <label class="label">Duração (min)</label>
            <input class="field" type="number" value={novaSessão.duration} onInput={(e) => setNovaSessão({ ...novaSessão, duration: Number((e.target as HTMLInputElement).value) })} />
          </div>
          <div style={{ flex: 1 }}>
            <label class="label">Preço (R$)</label>
            <input class="field" type="number" value={novaSessão.price} onInput={(e) => setNovaSessão({ ...novaSessão, price: Number((e.target as HTMLInputElement).value) })} />
          </div>
          <div style={{ flex: 1 }}>
            <label class="label">Vagas</label>
            <input class="field" type="number" value={novaSessão.capacidade} onInput={(e) => setNovaSessão({ ...novaSessão, capacidade: Number((e.target as HTMLInputElement).value) })} />
          </div>
        </div>
        <button class="btn-primary" style={{ marginTop: 16 }} disabled={!novaSessão.name} onClick={criarSessão}>
          Criar sessão
        </button>
      </div>

      <h2 style={{ fontSize: 18, margin: "24px 0 12px" }}>Psicólogos</h2>
      {psicologos.map((p) => (
        <div key={p.id} class="card" style={{ marginBottom: 12 }}>
          <p style={{ margin: 0, fontWeight: 600 }}>{p.name}</p>
          <p style={{ margin: "4px 0 0", color: "#57534C", fontSize: 14 }}>
            {p.title}{p.crp ? ` · ${p.crp}` : ""}{p.comissao_percent ? ` · comissão ${p.comissao_percent}%` : ""}
          </p>
        </div>
      ))}

      <h2 style={{ fontSize: 18, margin: "24px 0 12px" }}>Produtos</h2>
      {produtos.map((p) => (
        <div key={p.id} class="card" style={{ marginBottom: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
            <p style={{ margin: 0, fontWeight: 600 }}>{p.name}</p>
            <p class="font-mono" style={{ margin: 0, fontWeight: 700 }}>{formatBRL(p.price)}</p>
          </div>
          <p style={{ margin: "4px 0 0", color: p.stock <= 3 ? "#8B1D1D" : "#57534C", fontSize: 14 }}>
            Estoque: {p.stock} {p.stock <= 3 ? "· estoque baixo" : ""}
          </p>
        </div>
      ))}

      <h2 style={{ fontSize: 18, margin: "24px 0 12px" }}>Pacotes de sessões</h2>
      {pacotes.map((p) => (
        <div key={p.id} class="card" style={{ marginBottom: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
            <p style={{ margin: 0, fontWeight: 600 }}>{p.nome}</p>
            <p class="font-mono" style={{ margin: 0, fontWeight: 700 }}>{formatBRL(p.preco)}</p>
          </div>
          <p style={{ margin: "4px 0 0", color: "#57534C", fontSize: 14 }}>
            {p.sessoes_inclusas} sessoes · válido por {p.validade_dias} dias
          </p>
        </div>
      ))}
    </div>
  );
}

function PacientesTab() {
  const [pacientes, setPacientes] = useState<Paciente[]>([]);
  const [selecionado, setSelecionado] = useState<Paciente | null>(null);
  const [pacotesPaciente, setPacotesPaciente] = useState<Array<{ pacote_nome: string; creditos_restantes: number; valido_ate: string }>>([]);
  const [assinatura, setAssinatura] = useState<null | { sessoes_mes: number; preco_mensal: number; inicio: string }>(null);
  const [prontuario, setProntuario] = useState<Prontuario | null>(null);
  const [queixa, setQueixa] = useState("");
  const [historico, setHistorico] = useState("");
  const [observacoesPront, setObservacoesPront] = useState("");
  const [evolucoes, setEvolucoes] = useState<Evolucao[]>([]);
  const [novaEvolucao, setNovaEvolucao] = useState("");
  const [dataEvolucao, setDataEvolucao] = useState(hojeISO());
  const [erro, setErro] = useState("");

  async function carregar() {
    try {
      const d = await api<{ pacientes: Paciente[] }>("GET", "/api/owner/pacientes");
      setPacientes(d.pacientes);
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  useEffect(() => { carregar(); }, []);

  async function abrirPaciente(a: Paciente) {
    setSelecionado(a);
    setProntuario(null);
    setQueixa("");
    setHistorico("");
    setObservacoesPront("");
    setEvolucoes([]);
    setNovaEvolucao("");
    setDataEvolucao(hojeISO());
    try {
      const p = await api<{ pacotes: typeof pacotesPaciente }>("GET", `/api/owner/pacientes/${a.id}/pacotes`);
      setPacotesPaciente(p.pacotes);
      const s = await api<{ assinatura: typeof assinatura }>("GET", `/api/owner/pacientes/${a.id}/assinatura`);
      setAssinatura(s.assinatura);
      const pr = await api<{ prontuario: Prontuario | null }>("GET", `/api/owner/pacientes/${a.id}/prontuario`);
      setProntuario(pr.prontuario);
      setQueixa(pr.prontuario?.queixa_principal ?? "");
      setHistorico(pr.prontuario?.historico ?? "");
      setObservacoesPront(pr.prontuario?.observacoes ?? "");
      const ev = await api<{ evolucoes: Evolucao[] }>("GET", `/api/owner/pacientes/${a.id}/evolucoes`);
      setEvolucoes(ev.evolucoes);
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  async function salvarProntuario() {
    if (!selecionado) return;
    setErro("");
    try {
      const r = await api<{ prontuario: Prontuario }>(
        "PUT", `/api/owner/pacientes/${selecionado.id}/prontuario`,
        { queixa_principal: queixa, historico, observacoes: observacoesPront },
      );
      setProntuario(r.prontuario);
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  async function adicionarEvolucao() {
    if (!selecionado) return;
    setErro("");
    try {
      await api(
        "POST", `/api/owner/pacientes/${selecionado.id}/evolucoes`,
        { data: dataEvolucao, anotacao: novaEvolucao },
      );
      setNovaEvolucao("");
      const ev = await api<{ evolucoes: Evolucao[] }>("GET", `/api/owner/pacientes/${selecionado.id}/evolucoes`);
      setEvolucoes(ev.evolucoes);
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  return (
    <div>
      <h1 style={{ fontSize: 24, margin: "8px 0 4px" }}>Pacientes</h1>
      <p style={{ color: "#57534C", margin: "0 0 16px" }}>Cliente voltando é o que mantém o consultório cheio.</p>
      {erro && <p style={{ color: "#8B1D1D" }}>{erro}</p>}
      {pacientes.map((a) => (
        <button
          key={a.id}
          class="card"
          style={{ display: "block", width: "100%", textAlign: "left", marginBottom: 12, cursor: "pointer" }}
          onClick={() => abrirPaciente(a)}
        >
          <p style={{ margin: 0, fontWeight: 600 }}>{a.name}</p>
          <p style={{ margin: "4px 0 0", color: "#57534C", fontSize: 14 }}>{a.phone}</p>
          {a.assinante === 1 && <span class="pill" style={{ background: "#E3F1EA", color: "#0D4F2F", marginTop: 8 }}>Assinante</span>}
        </button>
      ))}

      {selecionado && (
        <div class="card" style={{ marginTop: 16 }}>
          <p style={{ margin: 0, fontWeight: 700, fontSize: 18 }}>{selecionado.name}</p>
          <p style={{ margin: "4px 0 0", color: "#57534C", fontSize: 14 }}>{selecionado.phone}</p>
          <h3 style={{ fontSize: 16, margin: "16px 0 8px" }}>Pacotes</h3>
          {pacotesPaciente.length === 0 && <p style={{ color: "#57534C", fontSize: 14 }}>Nenhum pacote comprado.</p>}
          {pacotesPaciente.map((p, i) => (
            <p key={i} style={{ margin: "4px 0", color: "#4A4640", fontSize: 14 }}>
              {p.pacote_nome} · {p.creditos_restantes} créditos · válido até {formatDateInput(p.valido_ate)}
            </p>
          ))}
          <h3 style={{ fontSize: 16, margin: "16px 0 8px" }}>Assinatura</h3>
          {assinatura ? (
            <p style={{ margin: "4px 0", color: "#4A4640", fontSize: 14 }}>
              {assinatura.sessoes_mes === 0 ? "Ilimitada" : `${assinatura.sessoes_mes} sessões/mês`} · {formatBRL(assinatura.preco_mensal)}/mês · desde {formatDateInput(assinatura.inicio)}
            </p>
          ) : (
            <p style={{ color: "#57534C", fontSize: 14 }}>Sem assinatura ativa.</p>
          )}
          <h3 style={{ fontSize: 16, margin: "16px 0 8px" }}>Prontuário</h3>
          <p style={{ color: "#57534C", fontSize: 13, margin: "0 0 12px" }}>
            Só o consultório vê. Nada daqui aparece na agenda pública.
          </p>
          <label class="label">Queixa principal</label>
          <textarea class="field" rows={2} value={queixa} onInput={(e) => setQueixa((e.target as HTMLTextAreaElement).value)} />
          <div style={{ marginTop: 12 }}>
            <label class="label">Histórico</label>
            <textarea class="field" rows={3} value={historico} onInput={(e) => setHistorico((e.target as HTMLTextAreaElement).value)} />
          </div>
          <div style={{ marginTop: 12 }}>
            <label class="label">Observações</label>
            <textarea class="field" rows={2} value={observacoesPront} onInput={(e) => setObservacoesPront((e.target as HTMLTextAreaElement).value)} />
          </div>
          <button class="btn-secondary" style={{ marginTop: 12 }} onClick={salvarProntuario}>
            Salvar prontuário
          </button>
          <h3 style={{ fontSize: 16, margin: "20px 0 8px" }}>Evolução das sessões</h3>
          {evolucoes.length === 0 && <p style={{ color: "#57534C", fontSize: 14 }}>Nenhuma evolução registrada.</p>}
          {evolucoes.map((ev) => (
            <div key={ev.id} style={{ borderTop: "1px solid #D4CEC2", padding: "10px 0" }}>
              <p style={{ margin: 0, fontSize: 13, color: "#57534C" }}>
                {formatDateInput(ev.data)}{ev.psicologo_name ? ` · ${ev.psicologo_name}` : ""}{ev.sessao_name ? ` · ${ev.sessao_name}` : ""}
              </p>
              <p style={{ margin: "4px 0 0", color: "#4A4640", fontSize: 14 }}>{ev.anotacao}</p>
            </div>
          ))}
          <div style={{ marginTop: 12 }}>
            <label class="label">Nova evolução</label>
            <DateInput
              value={formatDateInput(dataEvolucao)}
              onChange={(v) => {
                const iso = parseDateInput(v);
                if (iso) setDataEvolucao(iso);
              }}
            />
            <textarea
              class="field"
              rows={3}
              style={{ marginTop: 8 }}
              placeholder="O que mudou nesta sessão?"
              value={novaEvolucao}
              onInput={(e) => setNovaEvolucao((e.target as HTMLTextAreaElement).value)}
            />
            <button class="btn-primary" style={{ marginTop: 12 }} disabled={!novaEvolucao.trim()} onClick={adicionarEvolucao}>
              Registrar evolução
            </button>
          </div>
          <button
            style={{ background: "none", border: "none", color: "#12663D", fontWeight: 600, padding: "12px 0 0", cursor: "pointer" }}
            onClick={() => setSelecionado(null)}
          >
            Fechar
          </button>
        </div>
      )}
    </div>
  );
}

function CaixaTab() {
  const [data, setData] = useState(hojeISO());
  const [caixa, setCaixa] = useState<null | {
    total: number; por_forma: Record<string, number>;
    comissao_por_psicologo: Array<{ psicologo_id: number; psicologo_name: string; comissao: number; atendimentos: number }>;
    sessoes: number; produtos: number; sinais: number;
  }>(null);
  const [erro, setErro] = useState("");

  async function carregar(d: string) {
    try {
      const c = await api<typeof caixa>("GET", `/api/owner/caixa?data=${d}`);
      setCaixa(c);
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  useEffect(() => { carregar(data); }, [data]);

  return (
    <div>
      <h1 style={{ fontSize: 24, margin: "8px 0 4px" }}>Caixa fechado</h1>
      <div style={{ marginBottom: 16 }}>
        <DateInput
          value={formatDateInput(data)}
          onChange={(v) => {
            const iso = parseDateInput(v);
            if (iso) setData(iso);
          }}
        />
      </div>
      {erro && <p style={{ color: "#8B1D1D" }}>{erro}</p>}
      {caixa && (
        <div>
          <div class="card" style={{ textAlign: "center", marginBottom: 12 }}>
            <p class="font-mono" style={{ margin: 0, fontSize: 32, fontWeight: 700 }}>{formatBRL(caixa.total)}</p>
            <p style={{ margin: 0, color: "#57534C", fontSize: 14 }}>
              {caixa.sessoes} sessões · {caixa.produtos} produtos vendidos
            </p>
          </div>
          <h2 style={{ fontSize: 18, margin: "20px 0 12px" }}>Por forma de pagamento</h2>
          {Object.entries(caixa.por_forma).map(([forma, valor]) => (
            <div key={forma} class="card" style={{ marginBottom: 8, display: "flex", justifyContent: "space-between" }}>
              <span style={{ textTransform: "capitalize" }}>{forma}</span>
              <span class="font-mono" style={{ fontWeight: 700 }}>{formatBRL(valor)}</span>
            </div>
          ))}
          {caixa.sinais > 0 && (
            <div class="card" style={{ marginBottom: 8, display: "flex", justifyContent: "space-between" }}>
              <span>Sinais confirmados</span>
              <span class="font-mono" style={{ fontWeight: 700 }}>{formatBRL(caixa.sinais)}</span>
            </div>
          )}
          <h2 style={{ fontSize: 18, margin: "20px 0 12px" }}>Comissão por psicólogo</h2>
          {caixa.comissao_por_psicologo.length === 0 && <p style={{ color: "#57534C" }}>Nenhuma comissão neste dia.</p>}
          {caixa.comissao_por_psicologo.map((c) => (
            <div key={c.psicologo_id} class="card" style={{ marginBottom: 8, display: "flex", justifyContent: "space-between" }}>
              <span>{c.psicologo_name} · {c.atendimentos} {c.atendimentos === 1 ? "sessão" : "sessões"}</span>
              <span class="font-mono" style={{ fontWeight: 700 }}>{formatBRL(c.comissao)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
