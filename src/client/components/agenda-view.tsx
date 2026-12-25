import { useState } from "preact/hooks";
import { getTenant, api, type Agendamento, type Psicólogo, type Sessão } from "../api";
import { formatBRL } from "../../shared/format";
import { useRecurso } from "../lib/use-recurso";
import { hojeISO, statusSessao } from "../lib/status";
import { DateInput, formatDateInput, parseDateInput } from "./date-input";
import { Aviso } from "./ui/aviso";
import { Card } from "./ui/card";
import { EmptyState } from "./ui/empty-state";
import { ErrorState } from "./ui/error-state";
import { Field } from "./ui/field";
import { Skeleton } from "./ui/skeleton";

type Modo = "lista" | "nova" | "detalhe";

export function AgendaView() {
  const [data, setData] = useState(hojeISO());
  const [modo, setModo] = useState<Modo>("lista");
  const [atual, setAtual] = useState<Agendamento | null>(null);
  const [aviso, setAviso] = useState("");
  const [forma, setForma] = useState("");
  const [nova, setNova] = useState({ nome: "", telefone: "", sessao_id: 0, psicologo_id: 0, hora: "08:00" });
  const rec = useRecurso(
    () => api<{ agendamentos: Agendamento[] }>("GET", `/api/owner/agendamentos?data=${data}`),
    data,
  );
  const bases = useRecurso(async () => {
    const [s, p] = await Promise.all([
      api<{ sessoes: Sessão[] }>("GET", "/api/owner/sessoes"),
      api<{ psicologos: Psicólogo[] }>("GET", "/api/owner/psicologos"),
    ]);
    return { sessoes: s.sessoes, psicologos: p.psicologos };
  }, "bases");

  async function criar() {
    setAviso("");
    try {
      await api("POST", "/api/owner/agendamentos", {
        nome: nova.nome,
        telefone: nova.telefone,
        sessao_id: nova.sessao_id,
        psicologo_id: nova.psicologo_id,
        data,
        hora: nova.hora,
      });
      setNova({ nome: "", telefone: "", sessao_id: 0, psicologo_id: 0, hora: "08:00" });
      setModo("lista");
      await rec.recarregar();
    } catch (e) {
      setAviso((e as Error).message);
    }
  }

  // A agenda pública nunca gasta pacote ou assinatura sozinha: o consultório aplica aqui.
  async function usarCredito(id: number) {
    setAviso("");
    try {
      await api("POST", `/api/owner/agendamentos/${id}/usar-credito`, {});
      setModo("lista");
      setAtual(null);
      await rec.recarregar();
    } catch (e) {
      setAviso((e as Error).message);
    }
  }

  async function mudarStatus(id: number, status: string) {
    setAviso("");
    try {
      const body: Record<string, unknown> = { status };
      if (status === "concluido") {
        if (!forma) {
          setAviso("Escolha a forma de pagamento para concluir.");
          return;
        }
        body.forma_pagamento = forma;
      }
      await api("PATCH", `/api/owner/agendamentos/${id}/status`, body);
      setModo("lista");
      setAtual(null);
      await rec.recarregar();
    } catch (e) {
      setAviso((e as Error).message);
    }
  }

  const lista = rec.dados?.agendamentos ?? [];

  return (
    <div>
      <h1 class="titulo">Agenda</h1>
      <p class="subtitulo">Marque uma sessão ou abra uma que já está no dia.</p>
      {modo === "lista" && (
        <>
          <DateInput
            value={formatDateInput(data)}
            onChange={(v) => {
              const iso = parseDateInput(v);
              if (iso) setData(iso);
            }}
          />
          <button type="button" class="btn-primary" style={{ margin: "16px 0" }} onClick={() => { setAviso(""); setModo("nova"); }}>
            Nova sessão
          </button>
          <Aviso tipo="erro" texto={aviso} />
          {rec.carregando && <Skeleton />}
          {rec.erro && <ErrorState mensagem={rec.erro} onRetry={rec.recarregar} />}
          {!rec.carregando && !rec.erro && lista.length === 0 && (
            <EmptyState
              titulo="Nenhuma sessão neste dia"
              texto="Escolha a sessão, o psicólogo e o horário. O paciente recebe o código na hora."
              acao="Marcar sessão"
              onAcao={() => setModo("nova")}
            />
          )}
          {!rec.carregando && !rec.erro && lista.map((b) => {
            const pill = statusSessao(b.status);
            return (
              <Card key={b.id} onClick={() => { setAtual(b); setForma(""); setAviso(""); setModo("detalhe"); }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <p style={{ margin: 0, fontWeight: 600 }}>{b.paciente_name}</p>
                  <span class="pill" style={{ background: pill.bg, color: pill.color }}>{pill.label}</span>
                </div>
                <p style={{ margin: "6px 0 0", color: "#4A4640", fontSize: 14 }}>
                  {b.start_time} · {b.sessao_name} com {b.psicologo_name}
                </p>
                <p class="font-mono" style={{ margin: "4px 0 0", color: "#57534C", fontSize: 14 }}>{formatBRL(b.total)}</p>
              </Card>
            );
          })}
        </>
      )}

      {modo === "nova" && (
        <Card>
          <p style={{ margin: "0 0 4px", fontWeight: 700 }}>Nova sessão em {formatDateInput(data)}</p>
          <Aviso tipo="erro" texto={aviso} />
          <Field label="Nome do paciente" htmlFor="ag-nome">
            <input id="ag-nome" class="field" value={nova.nome} onInput={(e) => setNova({ ...nova, nome: (e.target as HTMLInputElement).value })} />
          </Field>
          <Field label="Telefone com DDD" htmlFor="ag-tel">
            <input id="ag-tel" class="field" inputMode="tel" placeholder="(00) 00000-0000" value={nova.telefone} onInput={(e) => setNova({ ...nova, telefone: (e.target as HTMLInputElement).value })} />
          </Field>
          <Field label="Sessão" htmlFor="ag-sessao">
            <select id="ag-sessao" class="field" value={nova.sessao_id} onChange={(e) => setNova({ ...nova, sessao_id: Number((e.target as HTMLSelectElement).value) })}>
              <option value={0}>Escolha</option>
              {(bases.dados?.sessoes ?? []).map((s) => (
                <option key={s.id} value={s.id}>{s.name} · {formatBRL(s.price)}</option>
              ))}
            </select>
          </Field>
          <Field label="Psicólogo" htmlFor="ag-psi">
            <select id="ag-psi" class="field" value={nova.psicologo_id} onChange={(e) => setNova({ ...nova, psicologo_id: Number((e.target as HTMLSelectElement).value) })}>
              <option value={0}>Escolha</option>
              {(bases.dados?.psicologos ?? []).map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </Field>
          <Field label="Horário" htmlFor="ag-hora">
            <input id="ag-hora" class="field" placeholder="08:00" value={nova.hora} onInput={(e) => setNova({ ...nova, hora: (e.target as HTMLInputElement).value })} />
          </Field>
          <button type="button" class="btn-primary" style={{ marginTop: 16 }} disabled={!nova.nome || !nova.telefone || !nova.sessao_id} onClick={criar}>
            Marcar sessão
          </button>
          <button type="button" class="btn-ghost" onClick={() => setModo("lista")}>Voltar para a lista</button>
        </Card>
      )}

      {modo === "detalhe" && atual && (
        <Card>
          <p style={{ margin: 0, fontWeight: 700, fontSize: 18 }}>{atual.paciente_name}</p>
          <p style={{ margin: "6px 0 0", color: "#4A4640" }}>
            {atual.sessao_name} com {atual.psicologo_name}
          </p>
          <p class="font-mono" style={{ margin: "4px 0 0", color: "#57534C" }}>
            {formatDateInput(atual.scheduled_date)} · {atual.start_time} às {atual.end_time} · {formatBRL(atual.total)}
          </p>
          <p style={{ margin: "4px 0 0", color: "#57534C", fontSize: 14 }}>Código {atual.identifier}</p>
          {atual.termo_aceito !== 1 && (
            <p style={{ margin: "4px 0 0", color: "#78440A", fontSize: 14 }}>
              Termo pendente: mande ao paciente, no WhatsApp dele, o link {window.location.origin}/termo?codigo={encodeURIComponent(atual.identifier)}&chave={atual.termo_chave ?? ""}{getTenant() ? `&tenant=${getTenant()}` : ""}
            </p>
          )}
          {atual.paciente_phone && <p style={{ margin: "4px 0 0", color: "#57534C", fontSize: 14 }}>{atual.paciente_phone}</p>}
          <Aviso tipo="erro" texto={aviso} />
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 12 }}>
            {atual.status === "agendado" && (
              <button type="button" class="btn-secondary" onClick={() => mudarStatus(atual.id, "confirmado")}>Confirmar presença</button>
            )}
            {atual.status === "confirmado" && (
              <>
                <select class="field" value={forma} onChange={(e) => setForma((e.target as HTMLSelectElement).value)}>
                  <option value="">Forma de pagamento</option>
                  <option value="pix">Pix</option>
                  <option value="dinheiro">Dinheiro</option>
                  <option value="cartao">Cartão</option>
                </select>
                <button type="button" class="btn-primary" onClick={() => mudarStatus(atual.id, "concluido")}>Concluir sessão</button>
              </>
            )}
            {(atual.status === "agendado" || atual.status === "confirmado") && atual.credito_origem === "avulso" && (
              <button type="button" class="btn-secondary" onClick={() => usarCredito(atual.id)}>Usar crédito do pacote ou da assinatura</button>
            )}
            {(atual.status === "agendado" || atual.status === "confirmado" || atual.status === "lista_espera") && (
              <button type="button" class="btn-secondary" onClick={() => mudarStatus(atual.id, "cancelado")}>Cancelar sessão</button>
            )}
          </div>
          <button type="button" class="btn-ghost" onClick={() => setModo("lista")}>Voltar para a lista</button>
        </Card>
      )}
    </div>
  );
}
