/** Landing do consultório — vitrine pública + entrada do agendamento. */
import { useEffect, useState } from "preact/hooks";
import { api, type Sessão, type Psicólogo } from "../api";

function formatBRL(value: number): string {
  return (value ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function Landing() {
  const [nome, setNome] = useState("Consultório Piloto");
  const [sessoes, setSessões] = useState<Sessão[]>([]);
  const [psicologos, setPsicólogos] = useState<Psicólogo[]>([]);
  const [erro, setErro] = useState("");

  useEffect(() => {
    api<{ nome: string }> ("GET", "/api/public/consultorio")
      .then((d) => setNome(d.nome || "Consultório Piloto"))
      .catch(() => {});
    api<{ sessoes: Sessão[] }>("GET", "/api/public/sessoes")
      .then((d) => setSessões(d.sessoes))
      .catch((e) => setErro(e.message));
    api<{ psicologos: Psicólogo[] }>("GET", "/api/public/psicologos")
      .then((d) => setPsicólogos(d.psicologos))
      .catch(() => {});
  }, []);

  return (
    <div style={{ maxWidth: 480, margin: "0 auto", padding: "20px" }}>
      <header style={{ padding: "24px 0 8px" }}>
        <p style={{ margin: 0, fontWeight: 700, fontSize: 28, color: "#12663D", letterSpacing: "-0.02em" }}>facin</p>
        <h1 style={{ margin: "12px 0 8px", fontSize: 32, lineHeight: 1.15, letterSpacing: "-0.02em" }}>Agende sua sessão</h1>
        <p style={{ margin: 0, color: "#4A4640", fontSize: 17 }}>
          Escolha a sessão, o psicólogo e o horário. Sem aplicativo, sem cadastro.
        </p>
      </header>

      <a href="/agendar" class="btn-primary" style={{ textDecoration: "none", margin: "20px 0" }}>
        Agendar uma sessão
      </a>

      {erro && <p style={{ color: "#8B1D1D" }}>{erro}</p>}

      <h2 style={{ fontSize: 20, margin: "28px 0 12px" }}>Sessões</h2>
      {sessoes.length === 0 && <p style={{ color: "#57534C" }}>Nenhuma sessão cadastrada ainda.</p>}
      {sessoes.map((sessao) => (
        <div key={sessao.id} class="card" style={{ marginBottom: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
            <div>
              <p style={{ margin: 0, fontWeight: 600, fontSize: 17 }}>{sessao.name}</p>
              <p style={{ margin: "4px 0 0", color: "#57534C", fontSize: 14 }}>{sessao.description}</p>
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

      <h2 style={{ fontSize: 20, margin: "28px 0 12px" }}>Psicólogos</h2>
      {psicologos.map((prof) => (
        <div key={prof.id} class="card" style={{ marginBottom: 12 }}>
          <p style={{ margin: 0, fontWeight: 600 }}>{prof.name}</p>
          <p style={{ margin: "4px 0 0", color: "#57534C", fontSize: 14 }}>{prof.title}{prof.crp ? ` · ${prof.crp}` : ""}</p>
        </div>
      ))}

      <div class="card" style={{ marginTop: 28, background: "#E3F1EA", border: "none" }}>
        <p style={{ margin: 0, fontWeight: 600 }}>O preço já está na tela.</p>
        <p style={{ margin: "6px 0 0", color: "#4A4640", fontSize: 15 }}>
          Cada sessão mostra o valor. Você escolhe sabendo quanto custa.
        </p>
      </div>

      <footer style={{ marginTop: 32, paddingTop: 16, borderTop: "1px solid #D4CEC2", color: "#57534C", fontSize: 14 }}>
        <p style={{ margin: 0 }}>psicologos.facin.app. Agendamento e gestão para consultórios.</p>
        <p style={{ margin: "8px 0 0" }}>
          <a href="/privacidade" style={{ color: "#12663D" }}>Política de Privacidade</a>
          {" · "}
          <a href="/painel" style={{ color: "#12663D" }}>Painel do dono</a>
        </p>
      </footer>
    </div>
  );
}
