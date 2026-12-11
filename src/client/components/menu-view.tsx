export const MODULOS = [
  { id: "hoje", nome: "Hoje", texto: "O dia, as próximas sessões e o que já entrou." },
  { id: "agenda", nome: "Agenda", texto: "Marque, confirme e encerre sessões." },
  { id: "sessoes", nome: "Sessões", texto: "Tipos de atendimento, duração e preço." },
  { id: "psicologos", nome: "Psicólogos", texto: "Quem atende, CRP, comissão e folgas." },
  { id: "pacientes", nome: "Pacientes", texto: "Contato, pacote e assinatura de cada pessoa." },
  { id: "prontuarios", nome: "Prontuários", texto: "Queixa, histórico e evolução. Só o consultório vê." },
  { id: "pacotes", nome: "Pacotes", texto: "Sessões vendidas juntas, com validade." },
  { id: "produtos", nome: "Produtos", texto: "Materiais e livros, com estoque." },
  { id: "caixa", nome: "Caixa", texto: "O que entrou no dia, por forma de pagamento." },
  { id: "relatorios", nome: "Relatórios", texto: "Sessões e receita por psicólogo e por tipo." },
  { id: "mes", nome: "Sessões do mês", texto: "O que já foi concluído e o teto do consultório grátis." },
  { id: "lembretes", nome: "Lembretes", texto: "Mensagens prontas para enviar no WhatsApp." },
  { id: "retorno", nome: "Retorno", texto: "Quem faz tempo que não vem." },
  { id: "mensagens", nome: "Mensagens", texto: "Avisos escritos por você, para os pacientes." },
  { id: "ajustes", nome: "Ajustes", texto: "Nome, endereço, horários, sinal e assinatura." },
] as const;

export type ModuloId = (typeof MODULOS)[number]["id"];

function saudacao(): string {
  const h = new Date().getHours();
  if (h < 12) return "Bom dia";
  if (h < 18) return "Boa tarde";
  return "Boa noite";
}

export function MenuView(props: { nome: string; onEscolher: (id: ModuloId) => void }) {
  return (
    <div>
      <p style={{ margin: "8px 0 0", color: "#57534C", fontSize: 14 }}>{saudacao()}</p>
      <h1 style={{ fontSize: 28, margin: "4px 0 4px", letterSpacing: "-0.02em" }}>
        {props.nome || "Consultório"}
      </h1>
      <p style={{ margin: "0 0 16px", color: "#4A4640" }}>
        Tudo do consultório, cada coisa no seu lugar.
      </p>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {MODULOS.map((m) => (
          <button key={m.id} type="button" class="menu-item" onClick={() => props.onEscolher(m.id)}>
            <span class="menu-marca" aria-hidden="true">{m.nome.slice(0, 1)}</span>
            <span>
              <span class="menu-nome">{m.nome}</span>
              <span class="menu-texto">{m.texto}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
