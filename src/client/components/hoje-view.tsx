import { useState } from "preact/hooks";
import { api, type Agendamento } from "../api";
import { formatBRL } from "../../shared/format";
import { useRecurso } from "../lib/use-recurso";
import { hojeISO, statusSessao } from "../lib/status";
import { DateInput, formatDateInput, parseDateInput } from "./date-input";
import { Card } from "./ui/card";
import { EmptyState } from "./ui/empty-state";
import { ErrorState } from "./ui/error-state";
import { Skeleton } from "./ui/skeleton";
import { Aviso } from "./ui/aviso";

interface Resumo {
  total: number;
  receita: number;
  proximos: Agendamento[];
}

export function HojeView(props: { onAbrirAgenda: () => void }) {
  const [data, setData] = useState(hojeISO());
  const [aviso, setAviso] = useState("");
  const [forma, setForma] = useState<Record<number, string>>({});
  const rec = useRecurso(
    () => api<Resumo>("GET", `/api/owner/resumo?data=${data}`),
    data,
  );

  async function mudarStatus(id: number, status: string) {
    setAviso("");
    try {
      const body: Record<string, unknown> = { status };
      if (status === "concluido") {
        const f = forma[id];
        if (!f) {
          setAviso("Escolha a forma de pagamento para concluir.");
          return;
        }
        body.forma_pagamento = f;
      }
      await api("PATCH", `/api/owner/agendamentos/${id}/status`, body);
      await rec.recarregar();
    } catch (e) {
      setAviso((e as Error).message);
    }
  }

  const lista = rec.dados?.proximos ?? [];

  return (
    <div>
      <h1 class="titulo">Hoje</h1>
      <p class="subtitulo">O que está marcado e o que já entrou neste dia.</p>
      <DateInput
        value={formatDateInput(data)}
        onChange={(v) => {
          const iso = parseDateInput(v);
          if (iso) setData(iso);
        }}
      />
      <div style={{ height: 16 }} />
      <Aviso tipo="erro" texto={aviso} />
      {rec.carregando && <Skeleton />}
      {rec.erro && <ErrorState mensagem={rec.erro} onRetry={rec.recarregar} />}
      {rec.dados && !rec.carregando && !rec.erro && (
        <>
          <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
            <Card style={{ flex: 1, marginBottom: 0, textAlign: "center" }}>
              <p class="font-mono" style={{ margin: 0, fontSize: 24, fontWeight: 700 }}>{rec.dados.total}</p>
              <p style={{ margin: 0, color: "#57534C", fontSize: 13 }}>sessões no dia</p>
            </Card>
            <Card style={{ flex: 1, marginBottom: 0, textAlign: "center" }}>
              <p class="font-mono" style={{ margin: 0, fontSize: 24, fontWeight: 700 }}>{formatBRL(rec.dados.receita)}</p>
              <p style={{ margin: 0, color: "#57534C", fontSize: 13 }}>receita do dia</p>
            </Card>
          </div>
          {lista.length === 0 ? (
            <EmptyState
              titulo="Nada marcado neste dia"
              texto="Quando houver sessão, ela aparece aqui com o horário e o valor."
              acao="Abrir a agenda"
              onAcao={props.onAbrirAgenda}
            />
          ) : (
            lista.map((b) => {
              const pill = statusSessao(b.status);
              return (
                <Card key={b.id}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <p style={{ margin: 0, fontWeight: 600 }}>{b.paciente_name}</p>
                    <span class="pill" style={{ background: pill.bg, color: pill.color }}>{pill.label}</span>
                  </div>
                  <p style={{ margin: "6px 0 0", color: "#4A4640", fontSize: 14 }}>
                    {b.sessao_name} com {b.psicologo_name}
                  </p>
                  <p class="font-mono" style={{ margin: "4px 0 0", color: "#57534C", fontSize: 14 }}>
                    {b.start_time} às {b.end_time} · {formatBRL(b.total)}
                  </p>
                  <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
                    {b.status === "agendado" && (
                      <button type="button" class="btn-secondary" style={{ height: 48, flex: 1 }} onClick={() => mudarStatus(b.id, "confirmado")}>
                        Confirmar
                      </button>
                    )}
                    {b.status === "confirmado" && (
                      <>
                        <select
                          class="field"
                          style={{ height: 48, flex: 1 }}
                          value={forma[b.id] ?? ""}
                          onChange={(e) => setForma({ ...forma, [b.id]: (e.target as HTMLSelectElement).value })}
                        >
                          <option value="">Pagamento</option>
                          <option value="pix">Pix</option>
                          <option value="dinheiro">Dinheiro</option>
                          <option value="cartao">Cartão</option>
                        </select>
                        <button type="button" class="btn-primary" style={{ height: 48, flex: 1 }} onClick={() => mudarStatus(b.id, "concluido")}>
                          Concluir
                        </button>
                      </>
                    )}
                  </div>
                </Card>
              );
            })
          )}
        </>
      )}
    </div>
  );
}
