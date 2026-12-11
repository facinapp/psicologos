import { useState } from "preact/hooks";
import { api } from "../api";
import { formatBRL } from "../../shared/format";
import { Aviso } from "./ui/aviso";
import { Card } from "./ui/card";
import { Skeleton } from "./ui/skeleton";

interface Linha {
  id: number;
  nome: string;
  concluidas: number;
  receita: number;
  canceladas: number;
  na_agenda: number;
}

interface Relatorio {
  mes: string;
  concluidas: number;
  receita: number;
  canceladas: number;
  na_agenda: number;
  taxa_cancelamento: number;
  por_psicologo: Linha[];
  por_sessao: Linha[];
}

function mesAtual(): string {
  const agora = new Date();
  return `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, "0")}`;
}

export function RelatoriosView(props: { onAbrirMes: () => void }) {
  const [mes, setMes] = useState(mesAtual());
  const [dados, setDados] = useState<Relatorio | null>(null);
  const [erro, setErro] = useState("");
  const [proposta, setProposta] = useState("");
  const [carregando, setCarregando] = useState(false);

  async function carregar(alvo = mes) {
    setCarregando(true);
    setErro("");
    setProposta("");
    try {
      const r = await api<Relatorio>("GET", `/api/owner/relatorios?mes=${alvo}`);
      setDados(r);
    } catch (e) {
      setDados(null);
      const msg = (e as Error).message;
      setErro(msg);
      if (msg.includes("plano pago")) setProposta(msg);
    } finally {
      setCarregando(false);
    }
  }

  return (
    <div>
      <h1 class="titulo">Relatórios</h1>
      <p class="subtitulo">Sessões concluídas e receita, por psicólogo e por tipo, no mês escolhido.</p>
      <label class="label" htmlFor="rel-mes">Mês</label>
      <input id="rel-mes" class="field" inputMode="numeric" placeholder="AAAA-MM" value={mes} onInput={(e) => setMes((e.target as HTMLInputElement).value)} />
      <button type="button" class="btn-primary" style={{ margin: "16px 0" }} onClick={() => carregar()}>Ver o mês</button>
      {carregando && <Skeleton />}
      {proposta && (
        <Card>
          <p style={{ margin: 0, fontWeight: 700 }}>Relatórios no plano pago</p>
          <p style={{ margin: "8px 0 0", color: "#4A4640" }}>{proposta}</p>
          <button type="button" class="btn-secondary" style={{ marginTop: 12 }} onClick={props.onAbrirMes}>Ver sessões do mês</button>
        </Card>
      )}
      {erro && !proposta && <Aviso tipo="erro" texto={erro} />}
      {dados && !carregando && (
        <div>
          <div style={{ display: "flex", gap: 8 }}>
            <Card style={{ flex: 1, marginBottom: 0, textAlign: "center" }}>
              <p class="font-mono" style={{ margin: 0, fontSize: 24, fontWeight: 700 }}>{dados.concluidas}</p>
              <p style={{ margin: 0, color: "#57534C", fontSize: 13 }}>concluídas</p>
            </Card>
            <Card style={{ flex: 1, marginBottom: 0, textAlign: "center" }}>
              <p class="font-mono" style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>{formatBRL(dados.receita)}</p>
              <p style={{ margin: 0, color: "#57534C", fontSize: 13 }}>receita</p>
            </Card>
          </div>
          <Card>
            <p style={{ margin: 0 }}>{dados.na_agenda} sessões na agenda do mês.</p>
            <p style={{ margin: "6px 0 0", color: "#57534C" }}>
              {dados.canceladas} canceladas. Das sessões encerradas, {dados.taxa_cancelamento}% não aconteceram.
            </p>
          </Card>
          <h2 class="secao">Por psicólogo</h2>
          {dados.por_psicologo.length === 0 && <p class="subtitulo">Nenhuma sessão neste mês.</p>}
          {dados.por_psicologo.map((linha) => (
            <Card key={`p-${linha.id}`}>
              <p style={{ margin: 0, fontWeight: 600 }}>{linha.nome}</p>
              <p style={{ margin: "4px 0 0", color: "#57534C", fontSize: 14 }}>
                {linha.concluidas} concluídas · {formatBRL(linha.receita)} · {linha.canceladas} canceladas
              </p>
            </Card>
          ))}
          <h2 class="secao">Por tipo de sessão</h2>
          {dados.por_sessao.map((linha) => (
            <Card key={`s-${linha.id}`}>
              <p style={{ margin: 0, fontWeight: 600 }}>{linha.nome}</p>
              <p style={{ margin: "4px 0 0", color: "#57534C", fontSize: 14 }}>
                {linha.concluidas} concluídas · {formatBRL(linha.receita)}
              </p>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
