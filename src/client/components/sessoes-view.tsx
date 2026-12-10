import { useState } from "preact/hooks";
import { api, type Sessão } from "../api";
import { formatBRL } from "../../shared/format";
import { useRecurso } from "../lib/use-recurso";
import { Aviso } from "./ui/aviso";
import { Card } from "./ui/card";
import { EmptyState } from "./ui/empty-state";
import { ErrorState } from "./ui/error-state";
import { Field } from "./ui/field";
import { Skeleton } from "./ui/skeleton";

const VAZIO = { name: "", description: "", duration: 50, price: 150, capacidade: 1 };

export function SessoesView() {
  const rec = useRecurso(() => api<{ sessoes: Sessão[] }>("GET", "/api/owner/sessoes"), "sessoes");
  const [editando, setEditando] = useState<Sessão | null>(null);
  const [criando, setCriando] = useState(false);
  const [form, setForm] = useState(VAZIO);
  const [aviso, setAviso] = useState("");
  const [confirmar, setConfirmar] = useState(false);

  function abrirNova() {
    setForm(VAZIO);
    setEditando(null);
    setCriando(true);
    setAviso("");
    setConfirmar(false);
  }

  function abrir(s: Sessão) {
    setEditando(s);
    setCriando(false);
    setForm({ name: s.name, description: s.description, duration: s.duration, price: s.price, capacidade: s.capacidade });
    setAviso("");
    setConfirmar(false);
  }

  async function salvar() {
    setAviso("");
    try {
      const body = { ...form, color: "#12663D", category: "sessao" };
      if (editando) await api("PUT", `/api/owner/sessoes/${editando.id}`, body);
      else await api("POST", "/api/owner/sessoes", body);
      setCriando(false);
      setEditando(null);
      await rec.recarregar();
    } catch (e) {
      setAviso((e as Error).message);
    }
  }

  async function apagar() {
    if (!editando) return;
    setAviso("");
    try {
      await api("DELETE", `/api/owner/sessoes/${editando.id}`);
      setEditando(null);
      await rec.recarregar();
    } catch (e) {
      setAviso((e as Error).message);
    }
  }

  const lista = rec.dados?.sessoes ?? [];
  const noForm = !criando && !editando;

  return (
    <div>
      <h1 class="titulo">Sessões</h1>
      <p class="subtitulo">O que o paciente pode marcar, com duração e preço.</p>
      {noForm && (
        <button type="button" class="btn-primary" style={{ marginBottom: 16 }} onClick={abrirNova}>Nova sessão</button>
      )}
      <Aviso tipo="erro" texto={aviso} />
      {noForm && rec.carregando && <Skeleton />}
      {noForm && rec.erro && <ErrorState mensagem={rec.erro} onRetry={rec.recarregar} />}
      {noForm && !rec.carregando && !rec.erro && lista.length === 0 && (
        <EmptyState
          titulo="Nenhuma sessão ainda"
          texto="Cadastre o atendimento com o tempo e o valor. Sem isso, a página do consultório fica sem preço."
          acao="Cadastrar sessão"
          onAcao={abrirNova}
        />
      )}
      {noForm && !rec.carregando && !rec.erro && lista.map((s) => (
        <Card key={s.id} onClick={() => abrir(s)}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
            <p style={{ margin: 0, fontWeight: 600 }}>{s.name}</p>
            <p class="font-mono" style={{ margin: 0, fontWeight: 700 }}>{formatBRL(s.price)}</p>
          </div>
          <p style={{ margin: "4px 0 0", color: "#57534C", fontSize: 14 }}>
            {s.duration} min · {s.capacidade === 1 ? "atendimento individual" : `até ${s.capacidade} pacientes`}
          </p>
        </Card>
      ))}
      {!noForm && (
        <Card>
          <p style={{ margin: 0, fontWeight: 700 }}>{editando ? "Editar sessão" : "Nova sessão"}</p>
          <Field label="Nome" htmlFor="se-nome">
            <input id="se-nome" class="field" value={form.name} onInput={(e) => setForm({ ...form, name: (e.target as HTMLInputElement).value })} />
          </Field>
          <Field label="Descrição" htmlFor="se-desc">
            <input id="se-desc" class="field" value={form.description} onInput={(e) => setForm({ ...form, description: (e.target as HTMLInputElement).value })} />
          </Field>
          <Field label="Duração (minutos)" htmlFor="se-dur">
            <input id="se-dur" class="field" inputMode="numeric" type="number" value={form.duration} onInput={(e) => setForm({ ...form, duration: Number((e.target as HTMLInputElement).value) })} />
          </Field>
          <Field label="Preço (R$)" htmlFor="se-preco">
            <input id="se-preco" class="field" inputMode="decimal" type="number" value={form.price} onInput={(e) => setForm({ ...form, price: Number((e.target as HTMLInputElement).value) })} />
          </Field>
          <Field label="Vagas no mesmo horário" htmlFor="se-vagas">
            <input id="se-vagas" class="field" inputMode="numeric" type="number" value={form.capacidade} onInput={(e) => setForm({ ...form, capacidade: Number((e.target as HTMLInputElement).value) })} />
          </Field>
          <button type="button" class="btn-primary" style={{ marginTop: 16 }} disabled={!form.name.trim()} onClick={salvar}>
            Salvar sessão
          </button>
          {editando && !confirmar && (
            <button type="button" class="btn-ghost" onClick={() => setConfirmar(true)}>Apagar sessão</button>
          )}
          {editando && confirmar && (
            <button type="button" class="btn-secondary" style={{ marginTop: 8 }} onClick={apagar}>Apagar de vez</button>
          )}
          <button type="button" class="btn-ghost" onClick={() => { setCriando(false); setEditando(null); }}>Voltar para a lista</button>
        </Card>
      )}
    </div>
  );
}
