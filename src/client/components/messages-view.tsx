/** Mensagens do dono: avisos manuais para os pacientes, com link wa.me. */
import { useState } from "preact/hooks";
import { api } from "../api";
import { useRecurso } from "../lib/use-recurso";
import { Aviso } from "./ui/aviso";
import { Card } from "./ui/card";
import { EmptyState } from "./ui/empty-state";
import { ErrorState } from "./ui/error-state";
import { Field } from "./ui/field";
import { Skeleton } from "./ui/skeleton";

interface Mensagem {
  id: number;
  titulo: string;
  mensagem: string;
  enviar_apos: string;
  status: string;
  envios: number;
  enviados: number;
}

interface Envio {
  id: number;
  paciente_id: number;
  paciente_name: string;
  paciente_phone: string;
  status: string;
  mensagem: string;
  whatsapp_link: string;
}

export function MessagesView() {
  const rec = useRecurso(() => api<{ mensagens: Mensagem[] }>("GET", "/api/mensagens"), "msgs");
  const mensagens = rec.dados?.mensagens ?? [];
  const [titulo, setTitulo] = useState("");
  const [texto, setTexto] = useState("");
  const [aberta, setAberta] = useState<null | { id: number; titulo: string; envios: Envio[] }>(null);
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(false);

  async function criar() {
    setErro("");
    setCarregando(true);
    try {
      await api("POST", "/api/mensagens", { titulo, mensagem: texto });
      setTitulo("");
      setTexto("");
      await rec.recarregar();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setCarregando(false);
    }
  }

  async function abrir(id: number, tituloMsg: string) {
    try {
      const d = await api<{ envios: Envio[] }>("GET", `/api/mensagens/${id}`);
      setAberta({ id, titulo: tituloMsg, envios: d.envios });
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  async function marcarEnviado(mensagemId: number, envioId: number) {
    try {
      await api("POST", `/api/mensagens/${mensagemId}/envios/${envioId}/enviado`);
      if (aberta) await abrir(mensagemId, aberta.titulo);
      await rec.recarregar();
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  return (
    <div>
      <h1 class="titulo">Mensagens</h1>
      <p class="subtitulo">Um aviso para os pacientes. O envio continua no seu WhatsApp.</p>
      <Aviso tipo="erro" texto={erro} />

      <h2 class="secao">Nova mensagem</h2>
      <p style={{ color: "#57534C", fontSize: 14, margin: "0 0 12px" }}>
        Use {"{nome}"} para o primeiro nome do paciente. Nada é enviado sozinho: você toca em
        "Enviar no WhatsApp" e o WhatsApp abre no seu celular, com a mensagem pronta.
      </p>
      <Field label="Título" htmlFor="msg-titulo">
        <input id="msg-titulo" class="field" placeholder="Ex.: Sessão extra de sábado" value={titulo} onInput={(e) => setTitulo((e.target as HTMLInputElement).value)} />
      </Field>
      <Field label="Mensagem" htmlFor="msg-texto">
        <textarea
          id="msg-texto" class="field area"
          placeholder="Oi, {nome}! ..."
          value={texto}
          onInput={(e) => setTexto((e.target as HTMLTextAreaElement).value)}
        />
      </Field>
      <button class="btn-primary" style={{ marginTop: 16 }} disabled={carregando || !titulo || !texto} onClick={criar}>
        {carregando ? "Criando..." : "Criar mensagem"}
      </button>

      <h2 class="secao">Enviadas</h2>
      {rec.carregando && <Skeleton linhas={2} />}
      {rec.erro && <ErrorState mensagem={rec.erro} onRetry={rec.recarregar} />}
      {!rec.carregando && !rec.erro && mensagens.length === 0 && (
        <EmptyState
          titulo="Nenhuma mensagem ainda"
          texto="Escreva o aviso aqui em cima. Use {nome} para o primeiro nome de cada paciente."
          acao="Escrever a primeira"
          onAcao={() => document.getElementById("msg-titulo")?.focus()}
        />
      )}
      {mensagens.map((m) => (
        <Card key={m.id}>
          <p style={{ margin: 0, fontWeight: 600 }}>{m.titulo}</p>
          <p style={{ margin: "4px 0 0", color: "#57534C", fontSize: 14 }}>
            {m.enviados ?? 0} de {m.envios ?? 0} enviados
          </p>
          <button type="button" class="btn-ghost" onClick={() => abrir(m.id, m.titulo)}>
            Ver envios
          </button>
        </Card>
      ))}

      {aberta && (
        <div class="card" style={{ marginTop: 16 }}>
          <p style={{ margin: 0, fontWeight: 600 }}>{aberta.titulo}</p>
          {aberta.envios.map((env) => (
            <div key={env.id} style={{ borderTop: "1px solid #D4CEC2", padding: "12px 0" }}>
              <p style={{ margin: 0, fontWeight: 600 }}>{env.paciente_name}</p>
              <p style={{ margin: "4px 0", color: "#4A4640", fontSize: 14 }}>{env.mensagem}</p>
              {env.status === "enviado" ? (
                <span class="pill" style={{ background: "#E3F1EA", color: "#0D4F2F" }}>Enviado</span>
              ) : (
                <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                  <a href={env.whatsapp_link} target="_blank" rel="noreferrer" class="btn-primary" style={{ textDecoration: "none", height: 44, flex: 1 }}>
                    Enviar no WhatsApp
                  </a>
                  <button class="btn-secondary" style={{ height: 44, flex: 1 }} onClick={() => marcarEnviado(aberta.id, env.id)}>
                    Marcar enviado
                  </button>
                </div>
              )}
            </div>
          ))}
          <button type="button" class="btn-ghost" onClick={() => setAberta(null)}>
            Fechar
          </button>
        </div>
      )}
    </div>
  );
}
