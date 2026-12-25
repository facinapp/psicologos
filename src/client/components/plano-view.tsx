import { api } from "../api";
import { useRecurso } from "../lib/use-recurso";
import { Card } from "./ui/card";
import { ErrorState } from "./ui/error-state";
import { Skeleton } from "./ui/skeleton";
import { AssinarThelinkpays, useThelinkpays } from "./assinar-thelinkpays";

export interface VisaoPlano {
  plano: "gratis" | "pago";
  mes: string;
  uso: number;
  teto: number | null;
  estado: "ok" | "perto" | "carencia" | "pausado" | "pago";
  carencia_ate: string;
  aceita_novas_sessoes: boolean;
  mostrar_marca: boolean;
  usuarios_inclusos: number;
  usuarios_extras: number;
  mensagem: string;
  marca: string;
  proposta_texto: string;
  proposta: { plano_mensal: number; psicologo_extra: number; cobranca: false };
  recursos: { relatorios: boolean; caixa_periodo: boolean; retorno: boolean };
}

function reais(valor: number): string {
  return valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function PlanoView() {
  const tlp = useThelinkpays();
  const rec = useRecurso(() => api<VisaoPlano>("GET", "/api/owner/plano"), "plano");
  const visao = rec.dados;

  if (rec.carregando && !visao) return <div><h1 class="titulo">Sessões do mês</h1><Skeleton /></div>;
  if (rec.erro && !visao) return <div><h1 class="titulo">Sessões do mês</h1><ErrorState mensagem={rec.erro} onRetry={rec.recarregar} /></div>;
  if (!visao) return null;

  const pct = visao.teto ? Math.min(100, Math.round((visao.uso / visao.teto) * 100)) : 100;
  const cor = visao.estado === "pausado" ? "#8B1D1D" : visao.estado === "perto" || visao.estado === "carencia" ? "#78440A" : "#12663D";

  return (
    <div>
      <h1 class="titulo">Sessões do mês</h1>
      <p class="subtitulo">Conta sessão concluída, com pagamento registrado. Agendar não conta. Prontuário não conta.</p>

      <Card>
        <p style={{ margin: 0, color: "#57534C", fontSize: 14 }}>{visao.mes}</p>
        <p class="font-mono" style={{ margin: "4px 0 0", fontSize: 40, fontWeight: 700, letterSpacing: "-0.03em", color: cor }}>
          {visao.teto ? `${visao.uso} de ${visao.teto}` : String(visao.uso)}
        </p>
        <p style={{ margin: "4px 0 12px", color: "#4A4640" }}>
          {visao.plano === "pago" ? "Plano pago, sem limite de sessões concluídas." : "Consultório grátis"}
        </p>
        <div class="trilha" aria-hidden="true">
          <div class="trilha-fill" style={{ width: `${pct}%`, background: cor }} />
        </div>
      </Card>

      <div class="card" style={{ borderColor: cor }}>
        <p style={{ margin: 0, color: "#181715" }}>{visao.mensagem}</p>
      </div>

      <AssinarThelinkpays estado={tlp} />
      {!tlp?.ligado && (
        <Card>
          <p style={{ margin: 0, fontWeight: 700 }}>Plano pago</p>
          <p style={{ margin: "8px 0 0", color: "#4A4640" }}>
            O plano pago de {reais(visao.proposta.plano_mensal)} por mês é assinado pelo thelinkpays. Enquanto a assinatura não abre aqui, fale com o suporte do facin para ativar.
          </p>
        </Card>
      )}
      {visao.mostrar_marca && (
        <p style={{ margin: "8px 0 0", color: "#57534C", fontSize: 14 }}>
          No grátis, a página pública leva a linha "{visao.marca}". No pago, essa linha sai.
        </p>
      )}
    </div>
  );
}

export function PlanoBanner(props: { visao: VisaoPlano | null; onAbrir: () => void }) {
  const visao = props.visao;
  if (!visao || visao.estado === "ok" || visao.estado === "pago") return null;
  const fundo = visao.estado === "pausado" ? "#FBE6E4" : "#FBF0D9";
  const cor = visao.estado === "pausado" ? "#8B1D1D" : "#78440A";
  return (
    <button type="button" class="banner-plano" style={{ background: fundo, color: cor }} onClick={props.onAbrir}>
      <span>{visao.mensagem}</span>
      <span style={{ fontWeight: 700, marginTop: 6, display: "block" }}>Ver sessões do mês</span>
    </button>
  );
}
