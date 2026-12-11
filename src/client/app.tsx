/** Casca do painel: entrada e menu. Cada módulo vive no próprio componente. */
import { useEffect, useState } from "preact/hooks";
import { api, getToken, setToken } from "./api";
import { LoginView } from "./components/login-view";
import { MenuView, type ModuloId } from "./components/menu-view";
import { HojeView } from "./components/hoje-view";
import { AgendaView } from "./components/agenda-view";
import { SessoesView } from "./components/sessoes-view";
import { PsicologosView } from "./components/psicologos-view";
import { PacientesView } from "./components/pacientes-view";
import { ProntuariosView } from "./components/prontuarios-view";
import { PacotesView } from "./components/pacotes-view";
import { ProdutosView } from "./components/produtos-view";
import { CaixaView } from "./components/caixa-view";
import { LembretesView } from "./components/lembretes-view";
import { PlanoBanner, PlanoView, type VisaoPlano } from "./components/plano-view";
import { RelatoriosView } from "./components/relatorios-view";
import { RetornoView } from "./components/retorno-view";
import { MessagesView } from "./components/messages-view";
import { SettingsView } from "./components/settings-view";
import { Skeleton } from "./components/ui/skeleton";

export function App() {
  const [logado, setLogado] = useState(false);
  const [checando, setChecando] = useState(true);
  const [aba, setAba] = useState<ModuloId | "menu">("menu");
  const [nome, setNome] = useState("");
  const [plano, setPlano] = useState<VisaoPlano | null>(null);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      api<{ hasPin: boolean; accessConfigured?: boolean }>("GET", "/api/owner/status")
        .then((s) => {
          if (!s.hasPin && !s.accessConfigured) setLogado(true);
          setChecando(false);
        })
        .catch(() => setChecando(false));
    } else {
      setLogado(true);
      setChecando(false);
    }
  }, []);

  useEffect(() => {
    if (!logado) return;
    api<{ nome: string }>("GET", "/api/public/consultorio")
      .then((d) => setNome(d.nome || ""))
      .catch(() => {});
    api<VisaoPlano>("GET", "/api/owner/plano")
      .then(setPlano)
      .catch(() => {});
  }, [logado, aba]);

  if (checando) {
    return (
      <div class="shell">
        <Skeleton linhas={2} />
      </div>
    );
  }
  if (!logado) return <LoginView onLogin={() => setLogado(true)} />;

  return (
    <div class="shell">
      <header class="topo">
        <div>
          <p class="marca">facin</p>
          {aba === "menu" && nome && <p class="marca-sub">{nome}</p>}
        </div>
        <button
          type="button"
          class="btn-secondary"
          style={{ width: "auto", minWidth: 72, padding: "0 16px" }}
          onClick={() => { setToken(null); setLogado(false); setAba("menu"); }}
        >
          Sair
        </button>
      </header>

      <PlanoBanner visao={plano} onAbrir={() => setAba("mes")} />

      {aba !== "menu" && (
        <button type="button" class="btn-ghost" onClick={() => setAba("menu")}>
          Voltar ao menu
        </button>
      )}

      {aba === "menu" && <MenuView nome={nome} onEscolher={setAba} />}
      {aba === "hoje" && <HojeView onAbrirAgenda={() => setAba("agenda")} />}
      {aba === "agenda" && <AgendaView />}
      {aba === "sessoes" && <SessoesView />}
      {aba === "psicologos" && <PsicologosView />}
      {aba === "pacientes" && <PacientesView />}
      {aba === "prontuarios" && <ProntuariosView />}
      {aba === "pacotes" && <PacotesView />}
      {aba === "produtos" && <ProdutosView />}
      {aba === "caixa" && <CaixaView onAbrirMes={() => setAba("mes")} />}
      {aba === "relatorios" && <RelatoriosView onAbrirMes={() => setAba("mes")} />}
      {aba === "mes" && <PlanoView />}
      {aba === "lembretes" && <LembretesView />}
      {aba === "retorno" && <RetornoView onAbrirMes={() => setAba("mes")} />}
      {aba === "mensagens" && <MessagesView />}
      {aba === "ajustes" && <SettingsView />}
    </div>
  );
}
