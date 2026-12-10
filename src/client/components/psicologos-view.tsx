import { useState } from "preact/hooks";
import { api, type Psicólogo } from "../api";
import { useRecurso } from "../lib/use-recurso";
import { Aviso } from "./ui/aviso";
import { Card } from "./ui/card";
import { EmptyState } from "./ui/empty-state";
import { ErrorState } from "./ui/error-state";
import { Field } from "./ui/field";
import { Skeleton } from "./ui/skeleton";

const DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const VAZIO = { name: "", email: "", title: "", crp: "", comissao_percent: 0 };

interface Folga { id: number; psicologo_id: number; dia_semana: number }

export function PsicologosView() {
  const rec = useRecurso(() => api<{ psicologos: Psicólogo[] }>("GET", "/api/owner/psicologos"), "psi");
  const folgas = useRecurso(() => api<{ folgas: Folga[] }>("GET", "/api/settings/folgas"), "folgas");
  const [editando, setEditando] = useState<Psicólogo | null>(null);
  const [criando, setCriando] = useState(false);
  const [form, setForm] = useState(VAZIO);
  const [aviso, setAviso] = useState("");

  function abrirNova() {
    setForm(VAZIO);
    setEditando(null);
    setCriando(true);
    setAviso("");
  }

  function abrir(p: Psicólogo) {
    setEditando(p);
    setCriando(false);
    setForm({ name: p.name, email: p.email ?? "", title: p.title ?? "", crp: p.crp ?? "", comissao_percent: p.comissao_percent ?? 0 });
    setAviso("");
  }

  async function salvar() {
    setAviso("");
    try {
      const body = { ...form, color: "#12663D" };
      if (editando) await api("PUT", `/api/owner/psicologos/${editando.id}`, body);
      else await api("POST", "/api/owner/psicologos", body);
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
      await api("DELETE", `/api/owner/psicologos/${editando.id}`);
      setEditando(null);
      await rec.recarregar();
    } catch (e) {
      setAviso((e as Error).message);
    }
  }

  async function alternarFolga(dia: number) {
    if (!editando) return;
    setAviso("");
    const atual = (folgas.dados?.folgas ?? []).find((f) => f.psicologo_id === editando.id && f.dia_semana === dia);
    try {
      if (atual) await api("DELETE", `/api/settings/folgas/${atual.id}`);
      else await api("POST", "/api/settings/folgas", { psicologo_id: editando.id, dia_semana: dia });
      await folgas.recarregar();
    } catch (e) {
      setAviso((e as Error).message);
    }
  }

  const lista = rec.dados?.psicologos ?? [];
  const noForm = !criando && !editando;
  const folgasDeste = new Set(
    (folgas.dados?.folgas ?? []).filter((f) => f.psicologo_id === editando?.id).map((f) => f.dia_semana),
  );

  return (
    <div>
      <h1 class="titulo">Psicólogos</h1>
      <p class="subtitulo">Quem atende, o registro e os dias de folga.</p>
      {noForm && (
        <button type="button" class="btn-primary" style={{ marginBottom: 16 }} onClick={abrirNova}>Novo psicólogo</button>
      )}
      <Aviso tipo="erro" texto={aviso} />
      {noForm && rec.carregando && <Skeleton />}
      {noForm && rec.erro && <ErrorState mensagem={rec.erro} onRetry={rec.recarregar} />}
      {noForm && !rec.carregando && !rec.erro && lista.length === 0 && (
        <EmptyState
          titulo="Nenhum psicólogo cadastrado"
          texto="A agenda precisa de alguém para a sessão. Inclua o nome e o CRP."
          acao="Cadastrar psicólogo"
          onAcao={abrirNova}
        />
      )}
      {noForm && !rec.carregando && !rec.erro && lista.map((p) => (
        <Card key={p.id} onClick={() => abrir(p)}>
          <p style={{ margin: 0, fontWeight: 600 }}>{p.name}</p>
          <p style={{ margin: "4px 0 0", color: "#57534C", fontSize: 14 }}>
            {p.title || "Atendimento"}{p.crp ? ` · ${p.crp}` : ""}{p.comissao_percent ? ` · comissão ${p.comissao_percent}%` : ""}
          </p>
        </Card>
      ))}
      {!noForm && (
        <Card>
          <p style={{ margin: 0, fontWeight: 700 }}>{editando ? "Editar psicólogo" : "Novo psicólogo"}</p>
          <Field label="Nome" htmlFor="psi-nome">
            <input id="psi-nome" class="field" value={form.name} onInput={(e) => setForm({ ...form, name: (e.target as HTMLInputElement).value })} />
          </Field>
          <Field label="Abordagem" htmlFor="psi-titulo">
            <input id="psi-titulo" class="field" placeholder="Ex.: Terapia cognitivo-comportamental" value={form.title} onInput={(e) => setForm({ ...form, title: (e.target as HTMLInputElement).value })} />
          </Field>
          <Field label="CRP" htmlFor="psi-crp">
            <input id="psi-crp" class="field" placeholder="CRP 00/000000" value={form.crp} onInput={(e) => setForm({ ...form, crp: (e.target as HTMLInputElement).value })} />
          </Field>
          <Field label="E-mail" htmlFor="psi-email">
            <input id="psi-email" class="field" inputMode="email" value={form.email} onInput={(e) => setForm({ ...form, email: (e.target as HTMLInputElement).value })} />
          </Field>
          <Field label="Comissão (%)" htmlFor="psi-com">
            <input id="psi-com" class="field" inputMode="numeric" type="number" value={form.comissao_percent} onInput={(e) => setForm({ ...form, comissao_percent: Number((e.target as HTMLInputElement).value) })} />
          </Field>
          {editando && (
            <div style={{ marginTop: 16 }}>
              <p style={{ margin: "0 0 8px", fontWeight: 600 }}>Folga fixa</p>
              <p style={{ margin: "0 0 8px", color: "#57534C", fontSize: 14 }}>Nestes dias a agenda não oferece horário com esta pessoa.</p>
              {DIAS.map((dia, i) => (
                <label key={dia} class="check-row">
                  <input
                    type="checkbox"
                    checked={folgasDeste.has(i)}
                    onChange={() => alternarFolga(i)}
                  />
                  <span>{dia}</span>
                </label>
              ))}
            </div>
          )}
          <button type="button" class="btn-primary" style={{ marginTop: 16 }} disabled={!form.name.trim()} onClick={salvar}>
            Salvar psicólogo
          </button>
          {editando && (
            <button type="button" class="btn-ghost" onClick={apagar}>Apagar psicólogo</button>
          )}
          <button type="button" class="btn-ghost" onClick={() => { setCriando(false); setEditando(null); }}>Voltar para a lista</button>
        </Card>
      )}
    </div>
  );
}
