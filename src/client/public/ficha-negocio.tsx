import { useEffect, useState } from "preact/hooks";
import { api, type Psicólogo, type Sessão } from "../api";
import { formatBRL } from "../../shared/format";

interface Dia { aberto: boolean; inicio: string; fim: string }
interface Consultorio {
  nome: string;
  whatsapp: string;
  endereco: string;
  horarios?: Record<string, Dia>;
  mostrar_marca?: boolean;
  marca?: string;
  aceita_novas_sessoes?: boolean;
}

const DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

function linhasHorario(horarios: Record<string, Dia> | undefined): string[] {
  if (!horarios) return [];
  const linhas: string[] = [];
  DIAS.forEach((nome, i) => {
    const h = horarios[String(i)];
    if (h?.aberto && h.inicio && h.fim) linhas.push(`${nome}, ${h.inicio} às ${h.fim}`);
  });
  return linhas;
}

export function FichaNegocio(props: { tenant?: string }) {
  const qs = props.tenant ? `?tenant=${encodeURIComponent(props.tenant)}` : "";
  const [consultorio, setConsultorio] = useState<Consultorio | null>(null);
  const [sessoes, setSessoes] = useState<Sessão[] | null>(null);
  const [psicologos, setPsicologos] = useState<Psicólogo[] | null>(null);
  const [erro, setErro] = useState("");

  useEffect(() => {
    api<Consultorio>("GET", `/api/public/consultorio${qs}`)
      .then(setConsultorio)
      .catch(() => setConsultorio({ nome: "", whatsapp: "", endereco: "" }));
    api<{ sessoes: Sessão[] }>("GET", `/api/public/sessoes${qs}`)
      .then((d) => setSessoes(d.sessoes))
      .catch((e) => setErro((e as Error).message));
    api<{ psicologos: Psicólogo[] }>("GET", `/api/public/psicologos${qs}`)
      .then((d) => setPsicologos(d.psicologos))
      .catch(() => setPsicologos([]));
  }, [qs]);

  const nome = consultorio?.nome?.trim() ?? "";
  const endereco = consultorio?.endereco?.trim() ?? "";
  const telefone = consultorio?.whatsapp?.trim() ?? "";
  const horarios = linhasHorario(consultorio?.horarios);
  const href = props.tenant ? `/agendar?tenant=${encodeURIComponent(props.tenant)}` : "/agendar";

  return (
    <div style={{ maxWidth: 480, margin: "0 auto", padding: "20px" }}>
      <header style={{ padding: "24px 0 8px" }}>
        <p style={{ margin: 0, fontWeight: 700, fontSize: 28, color: "#12663D", letterSpacing: "-0.02em" }}>facin</p>
        <h1 style={{ margin: "12px 0 8px", fontSize: 32, lineHeight: 1.15, letterSpacing: "-0.02em" }}>
          {nome || "Agende sua sessão"}
        </h1>
        <p style={{ margin: 0, color: "#4A4640", fontSize: 17 }}>
          Escolha a sessão, o psicólogo e o horário. Sem aplicativo, sem cadastro.
        </p>
      </header>

      <a href={href} class="btn-primary" style={{ textDecoration: "none", margin: "20px 0" }}>
        Agendar uma sessão
      </a>

      {erro && <p style={{ color: "#8B1D1D" }}>{erro}</p>}

      {sessoes && sessoes.length > 0 && (
        <section>
          <h2 style={{ fontSize: 20, margin: "28px 0 12px" }}>Sessões e preços</h2>
          {sessoes.map((sessao) => (
            <div key={sessao.id} class="card" style={{ marginBottom: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
                <div>
                  <p style={{ margin: 0, fontWeight: 600, fontSize: 17 }}>{sessao.name}</p>
                  {sessao.description && (
                    <p style={{ margin: "4px 0 0", color: "#57534C", fontSize: 14 }}>{sessao.description}</p>
                  )}
                  <p style={{ margin: "8px 0 0", color: "#57534C", fontSize: 14 }}>
                    {sessao.duration} min · {sessao.capacidade === 1 ? "atendimento individual" : `até ${sessao.capacidade} pacientes`}
                  </p>
                </div>
                <p class="font-mono" style={{ margin: 0, fontWeight: 700, whiteSpace: "nowrap" }}>
                  {formatBRL(sessao.price)}
                </p>
              </div>
            </div>
          ))}
        </section>
      )}

      {psicologos && psicologos.length > 0 && (
        <section>
          <h2 style={{ fontSize: 20, margin: "28px 0 12px" }}>Psicólogos</h2>
          {psicologos.map((prof) => (
            <div key={prof.id} class="card" style={{ marginBottom: 12 }}>
              <p style={{ margin: 0, fontWeight: 600 }}>{prof.name}</p>
              {(prof.title || prof.crp) && (
                <p style={{ margin: "4px 0 0", color: "#57534C", fontSize: 14 }}>
                  {prof.title}{prof.crp ? ` · ${prof.crp}` : ""}
                </p>
              )}
            </div>
          ))}
        </section>
      )}

      {(endereco || telefone) && (
        <section>
          <h2 style={{ fontSize: 20, margin: "28px 0 12px" }}>Onde estamos</h2>
          <div class="card">
            {endereco && <p style={{ margin: 0, color: "#4A4640" }}>{endereco}</p>}
            {telefone && (
              <p style={{ margin: endereco ? "8px 0 0" : 0 }}>
                <a href={`tel:${telefone.replace(/\D/g, "")}`} style={{ color: "#12663D", fontWeight: 600 }}>{telefone}</a>
              </p>
            )}
          </div>
        </section>
      )}

      {horarios.length > 0 && (
        <section>
          <h2 style={{ fontSize: 20, margin: "28px 0 12px" }}>Horários</h2>
          <div class="card">
            {horarios.map((linha) => (
              <p key={linha} style={{ margin: "0 0 6px", color: "#4A4640" }}>{linha}</p>
            ))}
          </div>
        </section>
      )}

      <footer style={{ marginTop: 32, paddingTop: 16, borderTop: "1px solid #D4CEC2", color: "#57534C", fontSize: 14 }}>
        {consultorio?.mostrar_marca !== false && consultorio?.marca && (
          <p style={{ margin: "0 0 8px", color: "#12663D", fontWeight: 600 }}>{consultorio.marca}</p>
        )}
        <p style={{ margin: 0 }}>{nome ? `${nome}. ` : ""}Sessões e horários do consultório.</p>
        <p style={{ margin: "8px 0 0" }}>
          <a href="/privacidade" style={{ color: "#12663D" }}>Política de Privacidade</a>
          {!props.tenant && (
            <>
              {" · "}
              <a href="/painel" style={{ color: "#12663D" }}>Painel do consultório</a>
            </>
          )}
        </p>
      </footer>
    </div>
  );
}
