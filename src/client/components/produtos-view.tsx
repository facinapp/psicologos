import { useState } from "preact/hooks";
import { api, type Produto } from "../api";
import { formatBRL } from "../../shared/format";
import { useRecurso } from "../lib/use-recurso";
import { Aviso } from "./ui/aviso";
import { Card } from "./ui/card";
import { EmptyState } from "./ui/empty-state";
import { ErrorState } from "./ui/error-state";
import { Field } from "./ui/field";
import { Skeleton } from "./ui/skeleton";

const VAZIO = { name: "", brand: "", category: "", price: 0, cost: 0, stock: 0 };

export function ProdutosView() {
  const rec = useRecurso(() => api<{ produtos: Produto[] }>("GET", "/api/owner/produtos"), "prod");
  const [editando, setEditando] = useState<Produto | null>(null);
  const [criando, setCriando] = useState(false);
  const [form, setForm] = useState(VAZIO);
  const [aviso, setAviso] = useState("");

  function abrirNova() {
    setForm(VAZIO);
    setEditando(null);
    setCriando(true);
    setAviso("");
  }

  function abrir(p: Produto) {
    setEditando(p);
    setCriando(false);
    setForm({ name: p.name, brand: p.brand, category: p.category, price: p.price, cost: p.cost, stock: p.stock });
    setAviso("");
  }

  async function salvar() {
    setAviso("");
    try {
      if (editando) await api("PUT", `/api/owner/produtos/${editando.id}`, form);
      else await api("POST", "/api/owner/produtos", form);
      setCriando(false);
      setEditando(null);
      await rec.recarregar();
    } catch (e) {
      setAviso((e as Error).message);
    }
  }

  async function apagar() {
    if (!editando) return;
    try {
      await api("DELETE", `/api/owner/produtos/${editando.id}`);
      setEditando(null);
      await rec.recarregar();
    } catch (e) {
      setAviso((e as Error).message);
    }
  }

  const lista = rec.dados?.produtos ?? [];
  const noForm = !criando && !editando;

  return (
    <div>
      <h1 class="titulo">Produtos</h1>
      <p class="subtitulo">Materiais e livros que saem junto com a sessão.</p>
      {noForm && <button type="button" class="btn-primary" style={{ marginBottom: 16 }} onClick={abrirNova}>Novo produto</button>}
      <Aviso tipo="erro" texto={aviso} />
      {noForm && rec.carregando && <Skeleton />}
      {noForm && rec.erro && <ErrorState mensagem={rec.erro} onRetry={rec.recarregar} />}
      {noForm && !rec.carregando && !rec.erro && lista.length === 0 && (
        <EmptyState
          titulo="Nenhum produto"
          texto="Cadastre o que o consultório vende, com preço e quantidade em estoque."
          acao="Cadastrar produto"
          onAcao={abrirNova}
        />
      )}
      {noForm && !rec.carregando && !rec.erro && lista.map((p) => (
        <Card key={p.id} onClick={() => abrir(p)}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
            <p style={{ margin: 0, fontWeight: 600 }}>{p.name}</p>
            <p class="font-mono" style={{ margin: 0, fontWeight: 700 }}>{formatBRL(p.price)}</p>
          </div>
          <p style={{ margin: "4px 0 0", color: p.stock <= 3 ? "#8B1D1D" : "#57534C", fontSize: 14 }}>
            Estoque: {p.stock}{p.stock <= 3 ? " · estoque baixo" : ""}
          </p>
        </Card>
      ))}
      {!noForm && (
        <Card>
          <p style={{ margin: 0, fontWeight: 700 }}>{editando ? "Editar produto" : "Novo produto"}</p>
          <Field label="Nome" htmlFor="pr-nome">
            <input id="pr-nome" class="field" value={form.name} onInput={(e) => setForm({ ...form, name: (e.target as HTMLInputElement).value })} />
          </Field>
          <Field label="Marca" htmlFor="pr-marca">
            <input id="pr-marca" class="field" value={form.brand} onInput={(e) => setForm({ ...form, brand: (e.target as HTMLInputElement).value })} />
          </Field>
          <Field label="Categoria" htmlFor="pr-cat">
            <input id="pr-cat" class="field" value={form.category} onInput={(e) => setForm({ ...form, category: (e.target as HTMLInputElement).value })} />
          </Field>
          <Field label="Preço (R$)" htmlFor="pr-preco">
            <input id="pr-preco" class="field" inputMode="decimal" type="number" value={form.price} onInput={(e) => setForm({ ...form, price: Number((e.target as HTMLInputElement).value) })} />
          </Field>
          <Field label="Custo (R$)" htmlFor="pr-custo">
            <input id="pr-custo" class="field" inputMode="decimal" type="number" value={form.cost} onInput={(e) => setForm({ ...form, cost: Number((e.target as HTMLInputElement).value) })} />
          </Field>
          <Field label="Estoque" htmlFor="pr-est">
            <input id="pr-est" class="field" inputMode="numeric" type="number" value={form.stock} onInput={(e) => setForm({ ...form, stock: Number((e.target as HTMLInputElement).value) })} />
          </Field>
          <button type="button" class="btn-primary" style={{ marginTop: 16 }} disabled={!form.name.trim()} onClick={salvar}>Salvar produto</button>
          {editando && <button type="button" class="btn-ghost" onClick={apagar}>Apagar produto</button>}
          <button type="button" class="btn-ghost" onClick={() => { setCriando(false); setEditando(null); }}>Voltar para a lista</button>
        </Card>
      )}
    </div>
  );
}
