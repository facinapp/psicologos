import { useState } from "preact/hooks";
import { api, type Paciente, type Pacote } from "../api";
import { formatBRL } from "../../shared/format";
import { useRecurso } from "../lib/use-recurso";
import { formatDateInput } from "./date-input";
import { Aviso } from "./ui/aviso";
import { Card } from "./ui/card";
import { EmptyState } from "./ui/empty-state";
import { ErrorState } from "./ui/error-state";
import { Field } from "./ui/field";
import { Skeleton } from "./ui/skeleton";

interface PacotePaciente {
  pacote_nome: string;
  creditos_restantes: number;
  valido_ate: string;
}
interface Assinatura {
  sessoes_mes: number;
  preco_mensal: number;
  inicio: string;
}

const VAZIO = { name: "", phone: "", email: "" };

export function PacientesView() {
  const rec = useRecurso(() => api<{ pacientes: Paciente[] }>("GET", "/api/owner/pacientes"), "pac");
  const pacotes = useRecurso(() => api<{ pacotes: Pacote[] }>("GET", "/api/owner/pacotes"), "pct");
  const [editando, setEditando] = useState<Paciente | null>(null);
  const [criando, setCriando] = useState(false);
  const [form, setForm] = useState(VAZIO);
  const [detalhe, setDetalhe] = useState<{ pacotes: PacotePaciente[]; assinatura: Assinatura | null } | null>(null);
  const [carregandoDetalhe, setCarregandoDetalhe] = useState(false);
  const [aviso, setAviso] = useState("");
  const [pacoteId, setPacoteId] = useState(0);
  const [forma, setForma] = useState("pix");
  const [sessoesMes, setSessoesMes] = useState(4);
  const [precoMes, setPrecoMes] = useState(400);
  const [confirmarApagar, setConfirmarApagar] = useState(false);

  function abrirNova() {
    setForm(VAZIO);
    setEditando(null);
    setCriando(true);
    setDetalhe(null);
    setAviso("");
  }

  async function abrir(p: Paciente) {
    setEditando(p);
    setConfirmarApagar(false);
    setCriando(false);
    setForm({ name: p.name, phone: p.phone, email: p.email ?? "" });
    setAviso("");
    setCarregandoDetalhe(true);
    try {
      const [pk, ass] = await Promise.all([
        api<{ pacotes: PacotePaciente[] }>("GET", `/api/owner/pacientes/${p.id}/pacotes`),
        api<{ assinatura: Assinatura | null }>("GET", `/api/owner/pacientes/${p.id}/assinatura`),
      ]);
      setDetalhe({ pacotes: pk.pacotes, assinatura: ass.assinatura });
    } catch (e) {
      setAviso((e as Error).message);
      setDetalhe({ pacotes: [], assinatura: null });
    } finally {
      setCarregandoDetalhe(false);
    }
  }

  async function salvar() {
    setAviso("");
    try {
      if (editando) await api("PUT", `/api/owner/pacientes/${editando.id}`, form);
      else {
        const criado = await api<{ id: number }>("POST", "/api/owner/pacientes", form);
        setCriando(false);
        await rec.recarregar();
        const lista = (await api<{ pacientes: Paciente[] }>("GET", "/api/owner/pacientes")).pacientes;
        const novo = lista.find((p) => p.id === criado.id) ?? lista.find((p) => p.phone === form.phone);
        if (novo) await abrir(novo);
        return;
      }
      await rec.recarregar();
      if (editando) {
        setEditando({ ...editando, ...form });
      }
    } catch (e) {
      setAviso((e as Error).message);
    }
  }

  async function venderPacote() {
    if (!editando || !pacoteId) return;
    setAviso("");
    try {
      await api("POST", `/api/owner/pacientes/${editando.id}/pacote`, { pacote_id: pacoteId, forma_pagamento: forma });
      await abrir(editando);
    } catch (e) {
      setAviso((e as Error).message);
    }
  }

  async function criarAssinatura() {
    if (!editando) return;
    setAviso("");
    try {
      await api("POST", `/api/owner/pacientes/${editando.id}/assinatura`, { sessoes_mes: sessoesMes, preco_mensal: precoMes });
      await abrir(editando);
    } catch (e) {
      setAviso((e as Error).message);
    }
  }

  async function optOut(valor: boolean) {
    if (!editando) return;
    setAviso("");
    try {
      await api("POST", `/api/owner/pacientes/${editando.id}/opt-out`, { nao_receber_whatsapp: valor });
      setEditando({ ...editando, nao_receber_whatsapp: valor ? 1 : 0 });
      await rec.recarregar();
    } catch (e) {
      setAviso((e as Error).message);
    }
  }

  /** LGPD art. 18: cópia de TODOS os dados do paciente num arquivo JSON. */
  async function exportar() {
    if (!editando) return;
    setAviso("");
    try {
      const dados = await api<unknown>("GET", `/api/owner/pacientes/${editando.id}/exportar`);
      const blob = new Blob([JSON.stringify(dados, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `paciente-${editando.id}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setAviso((e as Error).message);
    }
  }

  /** Apaga o paciente com prontuário, evoluções e agendamentos. Não tem volta. */
  async function apagar() {
    if (!editando) return;
    setAviso("");
    try {
      await api("DELETE", `/api/owner/pacientes/${editando.id}`);
      setConfirmarApagar(false);
      setEditando(null);
      await rec.recarregar();
    } catch (e) {
      setAviso((e as Error).message);
    }
  }

  const lista = rec.dados?.pacientes ?? [];
  const noForm = !criando && !editando;

  return (
    <div>
      <h1 class="titulo">Pacientes</h1>
      <p class="subtitulo">Quem volta é o que mantém a agenda cheia.</p>
      {noForm && (
        <button type="button" class="btn-primary" style={{ marginBottom: 16 }} onClick={abrirNova}>Novo paciente</button>
      )}
      <Aviso tipo="erro" texto={aviso} />
      {noForm && rec.carregando && <Skeleton />}
      {noForm && rec.erro && <ErrorState mensagem={rec.erro} onRetry={rec.recarregar} />}
      {noForm && !rec.carregando && !rec.erro && lista.length === 0 && (
        <EmptyState
          titulo="Nenhum paciente ainda"
          texto="O primeiro agendamento também cria o paciente. Você pode cadastrar antes, com nome e telefone."
          acao="Cadastrar paciente"
          onAcao={abrirNova}
        />
      )}
      {noForm && !rec.carregando && !rec.erro && lista.map((p) => (
        <Card key={p.id} onClick={() => abrir(p)}>
          <p style={{ margin: 0, fontWeight: 600 }}>{p.name}</p>
          <p style={{ margin: "4px 0 0", color: "#57534C", fontSize: 14 }}>{p.phone}</p>
          {p.assinante === 1 && <span class="pill" style={{ background: "#E3F1EA", color: "#0D4F2F", marginTop: 8 }}>Assinante</span>}
        </Card>
      ))}
      {!noForm && (
        <div>
          <Card>
            <p style={{ margin: 0, fontWeight: 700 }}>{editando ? "Paciente" : "Novo paciente"}</p>
            <Field label="Nome" htmlFor="pa-nome">
              <input id="pa-nome" class="field" value={form.name} onInput={(e) => setForm({ ...form, name: (e.target as HTMLInputElement).value })} />
            </Field>
            <Field label="Telefone com DDD" htmlFor="pa-tel">
              <input id="pa-tel" class="field" inputMode="tel" value={form.phone} onInput={(e) => setForm({ ...form, phone: (e.target as HTMLInputElement).value })} />
            </Field>
            <Field label="E-mail" htmlFor="pa-email">
              <input id="pa-email" class="field" inputMode="email" value={form.email} onInput={(e) => setForm({ ...form, email: (e.target as HTMLInputElement).value })} />
            </Field>
            <button type="button" class="btn-primary" style={{ marginTop: 16 }} disabled={!form.name.trim() || !form.phone.trim()} onClick={salvar}>
              Salvar paciente
            </button>
            {editando && (
              <label class="check-row" style={{ marginTop: 12 }}>
                <input type="checkbox" checked={editando.nao_receber_whatsapp === 1} onChange={(e) => optOut((e.target as HTMLInputElement).checked)} />
                <span>Não receber WhatsApp</span>
              </label>
            )}
          </Card>
          {editando && carregandoDetalhe && <Skeleton linhas={2} />}
          {editando && detalhe && !carregandoDetalhe && (
            <>
              <h2 class="secao">Pacotes</h2>
              {detalhe.pacotes.length === 0 && <p class="subtitulo">Nenhum pacote comprado.</p>}
              {detalhe.pacotes.map((p, i) => (
                <Card key={i}>
                  <p style={{ margin: 0, fontWeight: 600 }}>{p.pacote_nome}</p>
                  <p style={{ margin: "4px 0 0", color: "#57534C", fontSize: 14 }}>
                    {p.creditos_restantes} créditos · válido até {formatDateInput(p.valido_ate)}
                  </p>
                </Card>
              ))}
              <Field label="Vender pacote" htmlFor="pa-pct">
                <select id="pa-pct" class="field" value={pacoteId} onChange={(e) => setPacoteId(Number((e.target as HTMLSelectElement).value))}>
                  <option value={0}>Escolha o pacote</option>
                  {(pacotes.dados?.pacotes ?? []).map((p) => (
                    <option key={p.id} value={p.id}>{p.nome} · {formatBRL(p.preco)}</option>
                  ))}
                </select>
              </Field>
              <Field label="Pagamento" htmlFor="pa-forma">
                <select id="pa-forma" class="field" value={forma} onChange={(e) => setForma((e.target as HTMLSelectElement).value)}>
                  <option value="pix">Pix</option>
                  <option value="dinheiro">Dinheiro</option>
                  <option value="cartao">Cartão</option>
                </select>
              </Field>
              <button type="button" class="btn-secondary" style={{ marginTop: 12 }} disabled={!pacoteId} onClick={venderPacote}>
                Registrar compra
              </button>

              <h2 class="secao">Assinatura</h2>
              {detalhe.assinatura ? (
                <Card>
                  <p style={{ margin: 0 }}>
                    {detalhe.assinatura.sessoes_mes === 0 ? "Ilimitada" : `${detalhe.assinatura.sessoes_mes} sessões por mês`} · {formatBRL(detalhe.assinatura.preco_mensal)} por mês
                  </p>
                  <p style={{ margin: "4px 0 0", color: "#57534C", fontSize: 14 }}>Desde {formatDateInput(detalhe.assinatura.inicio)}</p>
                </Card>
              ) : (
                <p class="subtitulo">Sem assinatura ativa.</p>
              )}
              <Field label="Sessões por mês" htmlFor="pa-sm">
                <input id="pa-sm" class="field" inputMode="numeric" type="number" value={sessoesMes} onInput={(e) => setSessoesMes(Number((e.target as HTMLInputElement).value))} />
              </Field>
              <Field label="Preço mensal (R$)" htmlFor="pa-pm">
                <input id="pa-pm" class="field" inputMode="decimal" type="number" value={precoMes} onInput={(e) => setPrecoMes(Number((e.target as HTMLInputElement).value))} />
              </Field>
              <button type="button" class="btn-secondary" style={{ marginTop: 12 }} onClick={criarAssinatura}>
                Ativar assinatura
              </button>

              <h2 class="secao">Dados do paciente (LGPD)</h2>
              <p class="subtitulo">A pedido do paciente: cópia de todos os dados dele, ou exclusão com prontuário, evoluções e agendamentos.</p>
              <button type="button" class="btn-secondary" onClick={exportar}>Exportar dados (JSON)</button>
              {!confirmarApagar ? (
                <button type="button" class="btn-ghost" style={{ marginTop: 12, color: "#8B1D1D" }} onClick={() => setConfirmarApagar(true)}>
                  Apagar paciente e todos os registros
                </button>
              ) : (
                <Card>
                  <p style={{ margin: 0 }}>Apagar {editando.name} com prontuário, evoluções e agendamentos? Não dá para desfazer.</p>
                  <button type="button" class="btn-primary" style={{ marginTop: 12, background: "#8B1D1D" }} onClick={apagar}>Apagar tudo</button>
                  <button type="button" class="btn-ghost" onClick={() => setConfirmarApagar(false)}>Cancelar</button>
                </Card>
              )}
            </>
          )}
          <button type="button" class="btn-ghost" onClick={() => { setCriando(false); setEditando(null); }}>Voltar para a lista</button>
        </div>
      )}
    </div>
  );
}
