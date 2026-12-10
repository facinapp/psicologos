import { useState } from "preact/hooks";
import { api, type Pacote } from "../api";
import { formatBRL } from "../../shared/format";
import { useRecurso } from "../lib/use-recurso";
import { Aviso } from "./ui/aviso";
import { Card } from "./ui/card";
import { EmptyState } from "./ui/empty-state";
import { ErrorState } from "./ui/error-state";
import { Field } from "./ui/field";
import { Skeleton } from "./ui/skeleton";

const VAZIO = { nome: "", sessoes_inclusas: 4, preco: 540, validade_dias: 60, ativo: 1 };

export function PacotesView() {
  const rec = useRecurso(() => api<{ pacotes: Pacote[] }>("GET", "/api/owner/pacotes"), "pacotes");
  const [editando, setEditando] = useState<Pacote | null>(null);
  const [criando, setCriando] = useState(false);
  const [form, setForm] = useState(VAZIO);
  const [aviso, setAviso] = useState("");

  function abrirNova() {
    setForm(VAZIO);
    setEditando(null);
    setCriando(true);
    setAviso("");
  }

  function abrir(p: Pacote) {
    setEditando(p);
    setCriando(false);
    setForm({ nome: p.nome, sessoes_inclusas: p.sessoes_inclusas, preco: p.preco, validade_dias: p.validade_dias, ativo: p.ativo });
    setAviso("");
  }

  async function salvar() {
    setAviso("");
    try {
      if (editando) await api("PUT", `/api/owner/pacotes/${editando.id}`, form);
      else await api("POST", "/api/owner/pacotes", form);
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
      await api("DELETE", `/api/owner/pacotes/${editando.id}`);
      setEditando(null);
      await rec.recarregar();
    } catch (e) {
      setAviso((e as Error).message);
    }
  }

  const lista = rec.dados?.pacotes ?? [];
  const noForm = !criando && !editando;

  return (
    <div>
      <h1 class="titulo">Pacotes</h1>
      <p class="subtitulo">Várias sessões vendidas juntas, com prazo para usar.</p>
      {noForm && <button type="button" class="btn-primary" style={{ marginBottom: 16 }} onClick={abrirNova}>Novo pacote</button>}
      <Aviso tipo="erro" texto={aviso} />
      {noForm && rec.carregando && <Skeleton />}
      {noForm && rec.erro && <ErrorState mensagem={rec.erro} onRetry={rec.recarregar} />}
      {noForm && !rec.carregando && !rec.erro && lista.length === 0 && (
        <EmptyState
          titulo="Nenhum pacote"
          texto="Um pacote junta sessões num preço só. O crédito é usado na hora de agendar."
          acao="Criar pacote"
          onAcao={abrirNova}
        />
      )}
      {noForm && !rec.carregando && !rec.erro && lista.map((p) => (
        <Card key={p.id} onClick={() => abrir(p)}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
            <p style={{ margin: 0, fontWeight: 600 }}>{p.nome}</p>
            <p class="font-mono" style={{ margin: 0, fontWeight: 700 }}>{formatBRL(p.preco)}</p>
          </div>
          <p style={{ margin: "4px 0 0", color: "#57534C", fontSize: 14 }}>
            {p.sessoes_inclusas} sessões · {p.validade_dias} dias{p.ativo ? "" : " · inativo"}
          </p>
        </Card>
      ))}
      {!noForm && (
        <Card>
          <p style={{ margin: 0, fontWeight: 700 }}>{editando ? "Editar pacote" : "Novo pacote"}</p>
          <Field label="Nome" htmlFor="pk-nome">
            <input id="pk-nome" class="field" value={form.nome} onInput={(e) => setForm({ ...form, nome: (e.target as HTMLInputElement).value })} />
          </Field>
          <Field label="Sessões inclusas" htmlFor="pk-s">
            <input id="pk-s" class="field" inputMode="numeric" type="number" value={form.sessoes_inclusas} onInput={(e) => setForm({ ...form, sessoes_inclusas: Number((e.target as HTMLInputElement).value) })} />
          </Field>
          <Field label="Preço (R$)" htmlFor="pk-p">
            <input id="pk-p" class="field" inputMode="decimal" type="number" value={form.preco} onInput={(e) => setForm({ ...form, preco: Number((e.target as HTMLInputElement).value) })} />
          </Field>
          <Field label="Validade (dias)" htmlFor="pk-v">
            <input id="pk-v" class="field" inputMode="numeric" type="number" value={form.validade_dias} onInput={(e) => setForm({ ...form, validade_dias: Number((e.target as HTMLInputElement).value) })} />
          </Field>
          <label class="check-row" style={{ marginTop: 12 }}>
            <input type="checkbox" checked={form.ativo === 1} onChange={(e) => setForm({ ...form, ativo: (e.target as HTMLInputElement).checked ? 1 : 0 })} />
            <span>Pacote disponível para venda</span>
          </label>
          <button type="button" class="btn-primary" style={{ marginTop: 16 }} disabled={!form.nome.trim()} onClick={salvar}>Salvar pacote</button>
          {editando && <button type="button" class="btn-ghost" onClick={apagar}>Apagar pacote</button>}
          <button type="button" class="btn-ghost" onClick={() => { setCriando(false); setEditando(null); }}>Voltar para a lista</button>
        </Card>
      )}
    </div>
  );
}
