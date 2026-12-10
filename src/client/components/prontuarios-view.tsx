import { useState } from "preact/hooks";
import { api, type Evolucao, type Paciente, type Prontuario } from "../api";
import { useRecurso } from "../lib/use-recurso";
import { hojeISO } from "../lib/status";
import { DateInput, formatDateInput, parseDateInput } from "./date-input";
import { Aviso } from "./ui/aviso";
import { Card } from "./ui/card";
import { EmptyState } from "./ui/empty-state";
import { ErrorState } from "./ui/error-state";
import { Field } from "./ui/field";
import { Skeleton } from "./ui/skeleton";

export function ProntuariosView() {
  const rec = useRecurso(() => api<{ pacientes: Paciente[] }>("GET", "/api/owner/pacientes"), "pront");
  const [paciente, setPaciente] = useState<Paciente | null>(null);
  const [queixa, setQueixa] = useState("");
  const [historico, setHistorico] = useState("");
  const [observacoes, setObservacoes] = useState("");
  const [evolucoes, setEvolucoes] = useState<Evolucao[]>([]);
  const [anotacao, setAnotacao] = useState("");
  const [data, setData] = useState(hojeISO());
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState("");
  const [ok, setOk] = useState("");

  async function abrir(p: Paciente) {
    setPaciente(p);
    setErro("");
    setOk("");
    setCarregando(true);
    try {
      const pr = await api<{ prontuario: Prontuario | null }>("GET", `/api/owner/pacientes/${p.id}/prontuario`);
      setQueixa(pr.prontuario?.queixa_principal ?? "");
      setHistorico(pr.prontuario?.historico ?? "");
      setObservacoes(pr.prontuario?.observacoes ?? "");
      const ev = await api<{ evolucoes: Evolucao[] }>("GET", `/api/owner/pacientes/${p.id}/evolucoes`);
      setEvolucoes(ev.evolucoes);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setCarregando(false);
    }
  }

  async function salvar() {
    if (!paciente) return;
    setErro("");
    setOk("");
    try {
      await api("PUT", `/api/owner/pacientes/${paciente.id}/prontuario`, {
        queixa_principal: queixa, historico, observacoes,
      });
      setOk("Prontuário salvo.");
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  async function registrar() {
    if (!paciente) return;
    setErro("");
    setOk("");
    try {
      await api("POST", `/api/owner/pacientes/${paciente.id}/evolucoes`, { data, anotacao });
      setAnotacao("");
      const ev = await api<{ evolucoes: Evolucao[] }>("GET", `/api/owner/pacientes/${paciente.id}/evolucoes`);
      setEvolucoes(ev.evolucoes);
      setOk("Evolução registrada.");
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  const lista = rec.dados?.pacientes ?? [];

  return (
    <div>
      <h1 class="titulo">Prontuários</h1>
      <p class="subtitulo">Só o consultório vê. Nada daqui aparece na agenda pública.</p>
      {!paciente && (
        <>
          {rec.carregando && <Skeleton />}
          {rec.erro && <ErrorState mensagem={rec.erro} onRetry={rec.recarregar} />}
          {!rec.carregando && !rec.erro && lista.length === 0 && (
            <EmptyState
              titulo="Nenhum prontuário para abrir"
              texto="O prontuário nasce com o paciente. Cadastre a pessoa em Pacientes e volte aqui para a evolução."
            />
          )}
          {!rec.carregando && !rec.erro && lista.map((p) => (
            <Card key={p.id} onClick={() => abrir(p)}>
              <p style={{ margin: 0, fontWeight: 600 }}>{p.name}</p>
              <p style={{ margin: "4px 0 0", color: "#57534C", fontSize: 14 }}>{p.phone}</p>
            </Card>
          ))}
        </>
      )}
      {paciente && (
        <div>
          <p style={{ margin: "0 0 8px", fontWeight: 700, fontSize: 18 }}>{paciente.name}</p>
          <Aviso tipo="erro" texto={erro} />
          <Aviso tipo="ok" texto={ok} />
          {carregando && <Skeleton linhas={2} />}
          {!carregando && (
            <>
              <Field label="Queixa principal" htmlFor="pr-q">
                <textarea id="pr-q" class="field area" rows={2} value={queixa} onInput={(e) => setQueixa((e.target as HTMLTextAreaElement).value)} />
              </Field>
              <Field label="Histórico" htmlFor="pr-h">
                <textarea id="pr-h" class="field area" rows={3} value={historico} onInput={(e) => setHistorico((e.target as HTMLTextAreaElement).value)} />
              </Field>
              <Field label="Observações" htmlFor="pr-o">
                <textarea id="pr-o" class="field area" rows={2} value={observacoes} onInput={(e) => setObservacoes((e.target as HTMLTextAreaElement).value)} />
              </Field>
              <button type="button" class="btn-primary" style={{ marginTop: 16 }} onClick={salvar}>Salvar prontuário</button>
              <h2 class="secao">Evolução das sessões</h2>
              {evolucoes.length === 0 && (
                <p class="subtitulo">Nenhuma evolução registrada. Escreva o que mudou nesta sessão.</p>
              )}
              {evolucoes.map((ev) => (
                <div key={ev.id} style={{ borderTop: "1px solid #D4CEC2", padding: "10px 0" }}>
                  <p style={{ margin: 0, fontSize: 13, color: "#57534C" }}>
                    {formatDateInput(ev.data)}{ev.psicologo_name ? ` · ${ev.psicologo_name}` : ""}{ev.sessao_name ? ` · ${ev.sessao_name}` : ""}
                  </p>
                  <p style={{ margin: "4px 0 0", color: "#4A4640" }}>{ev.anotacao}</p>
                </div>
              ))}
              <Field label="Data da sessão" htmlFor="pr-data">
                <DateInput
                  id="pr-data"
                  value={formatDateInput(data)}
                  onChange={(v) => {
                    const iso = parseDateInput(v);
                    if (iso) setData(iso);
                  }}
                />
              </Field>
              <Field label="Nova evolução" htmlFor="pr-ev">
                <textarea id="pr-ev" class="field area" rows={3} placeholder="O que mudou nesta sessão?" value={anotacao} onInput={(e) => setAnotacao((e.target as HTMLTextAreaElement).value)} />
              </Field>
              <button type="button" class="btn-secondary" style={{ marginTop: 12 }} disabled={!anotacao.trim()} onClick={registrar}>
                Registrar evolução
              </button>
            </>
          )}
          <button type="button" class="btn-ghost" onClick={() => setPaciente(null)}>Voltar para a lista</button>
        </div>
      )}
    </div>
  );
}
