import { useState } from "preact/hooks";
import { api } from "../api";
import { formatBRL } from "../../shared/format";
import { useRecurso } from "../lib/use-recurso";
import { hojeISO } from "../lib/status";
import { DateInput, formatDateInput, parseDateInput } from "./date-input";
import { Card } from "./ui/card";
import { EmptyState } from "./ui/empty-state";
import { ErrorState } from "./ui/error-state";
import { Skeleton } from "./ui/skeleton";

interface Caixa {
  total: number;
  por_forma: Record<string, number>;
  comissao_por_psicologo: Array<{ psicologo_id: number; psicologo_name: string; comissao: number; atendimentos: number }>;
  sessoes: number;
  produtos: number;
  sinais: number;
}

const FORMAS: Record<string, string> = { pix: "Pix", dinheiro: "Dinheiro", cartao: "Cartão" };

export function CaixaView(props: { onAbrirMes?: () => void }) {
  const [data, setData] = useState(hojeISO());
  const rec = useRecurso(() => api<Caixa>("GET", `/api/owner/caixa?data=${data}`), data);
  const caixa = rec.dados;
  const vazio = caixa && caixa.total === 0 && Object.keys(caixa.por_forma).length === 0 && caixa.comissao_por_psicologo.length === 0;

  return (
    <div>
      <h1 class="titulo">Caixa</h1>
      <p class="subtitulo">O que entrou neste dia, sessão por sessão.</p>
      <DateInput
        value={formatDateInput(data)}
        onChange={(v) => {
          const iso = parseDateInput(v);
          if (iso) setData(iso);
        }}
      />
      <div style={{ height: 16 }} />
      {rec.carregando && <Skeleton />}
      {rec.erro && <ErrorState mensagem={rec.erro} onRetry={rec.recarregar} />}
      {caixa && !rec.carregando && !rec.erro && vazio && (
        <EmptyState
          titulo="Nenhum recebimento neste dia"
          texto="O caixa soma as sessões concluídas, os produtos e os sinais confirmados."
          acao="Atualizar"
          onAcao={rec.recarregar}
        />
      )}
      {caixa && !rec.carregando && !rec.erro && !vazio && (
        <div>
          <Card>
            <p class="font-mono" style={{ margin: 0, fontSize: 32, fontWeight: 700, textAlign: "center" }}>{formatBRL(caixa.total)}</p>
            <p style={{ margin: "4px 0 0", color: "#57534C", fontSize: 14, textAlign: "center" }}>
              {caixa.sessoes} sessões · {caixa.produtos} produtos
            </p>
          </Card>
          <h2 class="secao">Por forma de pagamento</h2>
          {Object.entries(caixa.por_forma).map(([forma, valor]) => (
            <Card key={forma}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span>{FORMAS[forma] ?? forma}</span>
                <span class="font-mono" style={{ fontWeight: 700 }}>{formatBRL(valor)}</span>
              </div>
            </Card>
          ))}
          {caixa.sinais > 0 && (
            <Card>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span>Sinais confirmados</span>
                <span class="font-mono" style={{ fontWeight: 700 }}>{formatBRL(caixa.sinais)}</span>
              </div>
            </Card>
          )}
          <h2 class="secao">Comissão por psicólogo</h2>
          {caixa.comissao_por_psicologo.length === 0 && <p class="subtitulo">Nenhuma comissão neste dia.</p>}
          {caixa.comissao_por_psicologo.map((c) => (
            <Card key={c.psicologo_id}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                <span>{c.psicologo_name} · {c.atendimentos} {c.atendimentos === 1 ? "sessão" : "sessões"}</span>
                <span class="font-mono" style={{ fontWeight: 700 }}>{formatBRL(c.comissao)}</span>
              </div>
            </Card>
          ))}
        </div>
      )}
      <Fechamento onAbrirMes={props.onAbrirMes} />
    </div>
  );
}

function Fechamento(props: { onAbrirMes?: () => void }) {
  const [mes, setMes] = useState(hojeISO().slice(0, 7));
  const [texto, setTexto] = useState("");
  const [csv, setCsv] = useState("");
  const [erro, setErro] = useState("");
  const [travado, setTravado] = useState(false);

  async function abrir() {
    setErro("");
    setTravado(false);
    setTexto("");
    setCsv("");
    try {
      const r = await api<{
        total: number; comissao: number; csv: string;
        por_psicologo: Array<{ nome: string; atendimentos: number; receita: number; comissao: number }>;
      }>("GET", `/api/owner/caixa-periodo?mes=${mes}`);
      setTexto(`${r.por_psicologo.length} psicólogos · ${formatBRL(r.total)} · comissão ${formatBRL(r.comissao)}`);
      setCsv(r.csv);
    } catch (e) {
      const msg = (e as Error).message;
      setErro(msg);
      setTravado(msg.includes("plano pago"));
    }
  }

  function baixar() {
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `caixa-${mes}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div>
      <h2 class="secao">Fechamento do período</h2>
      <p class="subtitulo">Comissão por psicólogo e a lista do mês para guardar. Entra no plano pago. O caixa de hoje continua no grátis.</p>
      <label class="label" htmlFor="cx-mes">Mês</label>
      <input id="cx-mes" class="field" inputMode="numeric" placeholder="AAAA-MM" value={mes} onInput={(e) => setMes((e.target as HTMLInputElement).value)} />
      <button type="button" class="btn-secondary" style={{ marginTop: 12 }} onClick={abrir}>Ver o fechamento</button>
      {erro && !travado && <p style={{ color: "#8B1D1D" }}>{erro}</p>}
      {travado && (
        <Card>
          <p style={{ margin: 0 }}>{erro}</p>
          {props.onAbrirMes && (
            <button type="button" class="btn-secondary" style={{ marginTop: 12 }} onClick={props.onAbrirMes}>Ver sessões do mês</button>
          )}
        </Card>
      )}
      {texto && <p style={{ marginTop: 12 }}>{texto}</p>}
      {csv && <button type="button" class="btn-primary" style={{ marginTop: 12 }} onClick={baixar}>Baixar lançamentos</button>}
    </div>
  );
}
