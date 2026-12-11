import { api } from "../api";
import { useRecurso } from "../lib/use-recurso";
import { formatDateInput } from "./date-input";
import { Card } from "./ui/card";
import { EmptyState } from "./ui/empty-state";
import { ErrorState } from "./ui/error-state";
import { Skeleton } from "./ui/skeleton";

interface RetornoItem {
  paciente_id: number;
  paciente_name: string;
  paciente_phone: string;
  ultima_visita: string;
  dias_sem_visita: number;
  mensagem: string;
  whatsapp_link: string;
}

export function RetornoView(props: { onAbrirMes?: () => void }) {
  const rec = useRecurso(() => api<{ lista: RetornoItem[] }>("GET", "/api/retencao/retorno"), "retorno");
  const lista = rec.dados?.lista ?? [];

  return (
    <div>
      <h1 class="titulo">Retorno</h1>
      <p class="subtitulo">Quem completou uma sessão e faz tempo que não volta.</p>
      {rec.carregando && <Skeleton />}
      {rec.erro && rec.erro.includes("plano pago") && (
        <Card>
          <p style={{ margin: 0, fontWeight: 700 }}>Quem parou de vir</p>
          <p style={{ margin: "8px 0 0", color: "#4A4640" }}>{rec.erro}</p>
          {props.onAbrirMes && (
            <button type="button" class="btn-secondary" style={{ marginTop: 12 }} onClick={props.onAbrirMes}>Ver sessões do mês</button>
          )}
        </Card>
      )}
      {rec.erro && !rec.erro.includes("plano pago") && <ErrorState mensagem={rec.erro} onRetry={rec.recarregar} />}
      {!rec.carregando && !rec.erro && lista.length === 0 && (
        <EmptyState
          titulo="Ninguém nesta lista"
          texto="Entram aqui os pacientes que passaram do prazo sem uma nova sessão e que aceitam WhatsApp."
          acao="Atualizar lista"
          onAcao={rec.recarregar}
        />
      )}
      {!rec.carregando && !rec.erro && lista.map((r) => (
        <Card key={r.paciente_id}>
          <p style={{ margin: 0, fontWeight: 600 }}>{r.paciente_name}</p>
          <p style={{ margin: "4px 0", color: "#4A4640", fontSize: 14 }}>
            Última visita {formatDateInput(r.ultima_visita)} · {r.dias_sem_visita} dias sem aparecer
          </p>
          <p style={{ margin: "4px 0 12px", color: "#4A4640", fontSize: 14 }}>{r.mensagem}</p>
          {r.whatsapp_link && (
            <a href={r.whatsapp_link} target="_blank" rel="noreferrer" class="btn-primary" style={{ textDecoration: "none" }}>
              Chamar no WhatsApp
            </a>
          )}
        </Card>
      ))}
    </div>
  );
}
