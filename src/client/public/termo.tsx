/**
 * Termo de consentimento pelo próprio paciente — /termo?codigo=SES-N-XXXXXXX&chave=...
 *
 * Para a sessão com o termo pendente: o consultório manda o link (com a
 * chave do termo, que só o painel mostra) para o WhatsApp do paciente; ele
 * informa o telefone, marca o termo (nunca vem marcado) e confirma. O
 * servidor grava a data e a hora do aceite.
 */
import { useState } from "preact/hooks";
import { api } from "../api";

export function Termo() {
  const params = new URLSearchParams(window.location.search);
  const tenant = params.get("tenant") ?? "";
  const [codigo, setCodigo] = useState((params.get("codigo") ?? "").toUpperCase());
  const chave = params.get("chave") ?? "";
  const [telefone, setTelefone] = useState("");
  const [termo, setTermo] = useState(false);
  const [erro, setErro] = useState("");
  const [ok, setOk] = useState(false);
  const [carregando, setCarregando] = useState(false);
  const qs = tenant ? `?tenant=${encodeURIComponent(tenant)}` : "";

  async function aceitar() {
    setErro("");
    setCarregando(true);
    try {
      await api("POST", `/api/public/agendamentos/${encodeURIComponent(codigo.trim())}/termo${qs}`, {
        telefone, termo_aceito: termo, chave,
      });
      setOk(true);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setCarregando(false);
    }
  }

  return (
    <div style={{ maxWidth: 480, margin: "0 auto", padding: "20px" }}>
      <h1 style={{ fontSize: 26, margin: "16px 0 8px", letterSpacing: "-0.02em" }}>Termo de consentimento</h1>
      {ok ? (
        <p style={{ color: "#12663D", fontWeight: 600 }}>Termo aceito. Obrigado! Guardamos a data e a hora do seu aceite.</p>
      ) : (
        <div>
          <p style={{ color: "#4A4640", margin: "0 0 16px" }}>
            O consultório marcou uma sessão para você. Confirme com o código do agendamento e o seu telefone.
          </p>
          <label class="label" htmlFor="termo-codigo">Código do agendamento</label>
          <input id="termo-codigo" class="field" value={codigo} placeholder="SES-123-ABC2345"
            onInput={(e) => setCodigo((e.target as HTMLInputElement).value.toUpperCase())} />
          <div style={{ marginTop: 12 }}>
            <label class="label" htmlFor="termo-tel">Telefone com DDD</label>
            <input id="termo-tel" class="field" inputMode="tel" value={telefone}
              onInput={(e) => setTelefone((e.target as HTMLInputElement).value)} />
          </div>
          <label style={{ display: "flex", gap: 10, marginTop: 20, alignItems: "flex-start", cursor: "pointer" }}>
            <input type="checkbox" checked={termo}
              onChange={(e) => setTermo((e.target as HTMLInputElement).checked)}
              style={{ width: 20, height: 20, marginTop: 2, accentColor: "#12663D" }} />
            <span style={{ fontSize: 14, color: "#4A4640" }}>
              Li e aceito o termo de consentimento: autorizo o atendimento e
              informo ao psicólogo qualquer informação de saúde que ele precisar saber.
            </span>
          </label>
          {erro && <p role="alert" style={{ color: "#8B1D1D", marginTop: 12 }}>{erro}</p>}
          <button class="btn-primary" style={{ marginTop: 20 }} disabled={carregando || !termo || !codigo.trim() || !telefone.trim()} onClick={aceitar}>
            {carregando ? "Enviando..." : "Aceitar o termo"}
          </button>
        </div>
      )}
      <p style={{ marginTop: 24, textAlign: "center", fontSize: 14 }}>
        <a href="/privacidade" style={{ color: "#12663D" }}>Política de privacidade</a>
      </p>
    </div>
  );
}
