import { useState } from "preact/hooks";
import { api } from "../api";
import { useRecurso } from "../lib/use-recurso";
import { Aviso } from "./ui/aviso";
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
  const [extras, setExtras] = useState<number | null>(null);
  const [confirmar, setConfirmar] = useState<"pago" | "gratis" | "">("");
  const [aviso, setAviso] = useState("");
  const [ok, setOk] = useState("");
  const visao = rec.dados;
  const qtd = extras ?? visao?.usuarios_extras ?? 0;

  async function registrar(plano: "pago" | "gratis") {
    setAviso("");
    setOk("");
    try {
      const proxima = await api<VisaoPlano>("POST", "/api/owner/plano", { plano, usuarios_extras: qtd });
      rec.setDados(proxima);
      setConfirmar("");
      setOk(plano === "pago" ? "Plano pago registrado. Nenhuma cobrança foi feita." : "Consultório de volta ao grátis.");
    } catch (e) {
      setAviso((e as Error).message);
    }
  }

  async function salvarExtras() {
    if (!visao) return;
    setAviso("");
    setOk("");
    try {
      const proxima = await api<VisaoPlano>("POST", "/api/owner/plano", { plano: visao.plano, usuarios_extras: qtd });
      rec.setDados(proxima);
      setOk("Acessos extras anotados. Também sem cobrança.");
    } catch (e) {
      setAviso((e as Error).message);
    }
  }

  if (rec.carregando && !visao) return <div><h1 class="titulo">Sessões do mês</h1><Skeleton /></div>;
  if (rec.erro && !visao) return <div><h1 class="titulo">Sessões do mês</h1><ErrorState mensagem={rec.erro} onRetry={rec.recarregar} /></div>;
  if (!visao) return null;

  const teto = visao.teto ?? visao.uso;
  const pct = visao.teto ? Math.min(100, Math.round((visao.uso / visao.teto) * 100)) : 100;
  const cor = visao.estado === "pausado" ? "#8B1D1D" : visao.estado === "perto" || visao.estado === "carencia" ? "#78440A" : "#12663D";

  return (
    <div>
      <h1 class="titulo">Sessões do mês</h1>
      <p class="subtitulo">Conta sessão concluída, com pagamento registrado. Agendar não conta. Prontuário não conta.</p>
      <Aviso tipo="erro" texto={aviso} />
      <Aviso tipo="ok" texto={ok} />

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
      {!tlp?.ligado && (<>
      <h2 class="secao">Proposta de valor</h2>
      <Card>
        <p style={{ margin: 0, fontWeight: 700 }}>Ainda sem cobrança</p>
        <p style={{ margin: "8px 0 0", color: "#4A4640" }}>
          Estes valores esperam a decisão do facin. Registrar o plano aqui só anota o combinado. Não passa cartão e não gera Pix.
        </p>
        <p class="font-mono" style={{ margin: "12px 0 0", fontSize: 22, fontWeight: 700 }}>{reais(visao.proposta.plano_mensal)} <span style={{ fontSize: 14, fontWeight: 500, color: "#57534C" }}>por mês</span></p>
        <p style={{ margin: "4px 0 0", color: "#57534C", fontSize: 14 }}>
          Psicólogo extra na clínica: {reais(visao.proposta.psicologo_extra)} por mês, também proposta.
        </p>
      </Card>

      {visao.plano === "gratis" && confirmar !== "pago" && (
        <button type="button" class="btn-primary" onClick={() => setConfirmar("pago")}>Registrar plano pago</button>
      )}
      {confirmar === "pago" && (
        <Card>
          <p style={{ margin: 0 }}>Confirmar o registro manual do plano pago? Ninguém será cobrado agora.</p>
          <button type="button" class="btn-primary" style={{ marginTop: 12 }} onClick={() => registrar("pago")}>Confirmar registro</button>
          <button type="button" class="btn-ghost" onClick={() => setConfirmar("")}>Voltar</button>
        </Card>
      )}
      {visao.plano === "pago" && confirmar !== "gratis" && (
        <button type="button" class="btn-secondary" style={{ marginTop: 12 }} onClick={() => setConfirmar("gratis")}>Voltar ao consultório grátis</button>
      )}
      {confirmar === "gratis" && (
        <Card>
          <p style={{ margin: 0 }}>O teto de {teto} sessões concluídas no mês volta a valer. Sessões já marcadas não se perdem.</p>
          <button type="button" class="btn-secondary" style={{ marginTop: 12 }} onClick={() => registrar("gratis")}>Confirmar volta ao grátis</button>
          <button type="button" class="btn-ghost" onClick={() => setConfirmar("")}>Manter o plano pago</button>
        </Card>
      )}

      <h2 class="secao">Quem entra no painel</h2>
      <Card>
        <p style={{ margin: 0 }}>{visao.usuarios_inclusos} acesso incluído. Extras anotados: {visao.usuarios_extras}.</p>
        <p style={{ margin: "8px 0 0", color: "#57534C", fontSize: 14 }}>
          Cada psicólogo extra é uma proposta de {reais(visao.proposta.psicologo_extra)} por mês. Não aumenta o número de sessões.
        </p>
        <div style={{ display: "flex", gap: 8, marginTop: 12, alignItems: "center" }}>
          <button type="button" class="btn-secondary" style={{ width: 52 }} onClick={() => setExtras(Math.max(0, qtd - 1))}>−</button>
          <p class="font-mono" style={{ margin: 0, minWidth: 32, textAlign: "center", fontWeight: 700 }}>{qtd}</p>
          <button type="button" class="btn-secondary" style={{ width: 52 }} onClick={() => setExtras(Math.min(30, qtd + 1))}>+</button>
        </div>
        <button type="button" class="btn-secondary" style={{ marginTop: 12 }} onClick={salvarExtras}>Salvar acessos extras</button>
      </Card>
      </>)}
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
