import { api, type FilaItem } from "../api";
import { useRecurso } from "../lib/use-recurso";
import { Card } from "./ui/card";
import { EmptyState } from "./ui/empty-state";
import { ErrorState } from "./ui/error-state";
import { Skeleton } from "./ui/skeleton";
import { useState } from "preact/hooks";
import { Aviso } from "./ui/aviso";

export function LembretesView() {
  const rec = useRecurso(() => api<{ fila: FilaItem[] }>("GET", "/api/lembretes"), "lembretes");
  const [aviso, setAviso] = useState("");
  const pendentes = (rec.dados?.fila ?? []).filter((f) => f.status === "pendente");

  async function marcar(id: number) {
    setAviso("");
    try {
      await api("POST", `/api/lembretes/${id}/enviado`);
      await rec.recarregar();
    } catch (e) {
      setAviso((e as Error).message);
    }
  }

  return (
    <div>
      <h1 class="titulo">Lembretes</h1>
      <p class="subtitulo">A mensagem fica pronta. O envio acontece no seu WhatsApp.</p>
      <Aviso tipo="erro" texto={aviso} />
      {rec.carregando && <Skeleton />}
      {rec.erro && <ErrorState mensagem={rec.erro} onRetry={rec.recarregar} />}
      {!rec.carregando && !rec.erro && pendentes.length === 0 && (
        <EmptyState
          titulo="Nenhum lembrete pendente"
          texto="Quando uma sessão é marcada, a confirmação e o lembrete entram nesta lista."
          acao="Atualizar lista"
          onAcao={rec.recarregar}
        />
      )}
      {!rec.carregando && !rec.erro && pendentes.map((f) => (
        <Card key={f.id}>
          <p style={{ margin: 0, fontWeight: 600 }}>{f.paciente_name}</p>
          <p style={{ margin: "4px 0 0", color: "#57534C", fontSize: 13 }}>
            {f.tipo === "confirmacao" ? "Confirmação" : "Lembrete"} · código {f.identifier}
          </p>
          <p style={{ margin: "8px 0", color: "#4A4640", fontSize: 14 }}>{f.mensagem}</p>
          <div style={{ display: "flex", gap: 8 }}>
            {f.whatsapp_link ? (
              <a href={f.whatsapp_link} target="_blank" rel="noreferrer" class="btn-primary" style={{ textDecoration: "none", height: 48, flex: 1 }}>
                Enviar no WhatsApp
              </a>
            ) : (
              <p style={{ margin: 0, color: "#8B1D1D", fontSize: 14 }}>Telefone sem DDD, sem link.</p>
            )}
            <button type="button" class="btn-secondary" style={{ height: 48, flex: 1 }} onClick={() => marcar(f.id)}>
              Marcar enviado
            </button>
          </div>
        </Card>
      ))}
    </div>
  );
}
