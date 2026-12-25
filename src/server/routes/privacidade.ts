// Política de Privacidade pública do facin.app — GET /privacidade.
//
// 100% pública por construção: vive fora de /api/*, e o guarda do dono em
// index.ts só cobre /api/*. Servida pelo Worker (HTML no corpo da
// resposta, sem JS do SPA) — por isso o wrangler.toml inclui
// "/privacidade" no run_worker_first; sem isso o SPA fallback serviria o
// index.html e a política não estaria no HTML. É a URL que o Google pede
// na tela de consentimento OAuth.

export const PRIVACIDADE_HTML = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Política de Privacidade</title>
<style>
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: #F4F1EA;
    color: #181715;
    font-family: Outfit, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    line-height: 1.6;
  }
  main { max-width: 40rem; margin: 0 auto; padding: 2.5rem 1.25rem 3rem; }
  .marca {
    font-size: 1.5rem;
    font-weight: 800;
    letter-spacing: -0.02em;
    color: #12663D;
    margin: 0;
  }
  h1 { font-size: 1.75rem; line-height: 1.25; letter-spacing: -0.02em; margin: 1.5rem 0 0.5rem; }
  h2 { font-size: 1.125rem; margin: 2rem 0 0.5rem; color: #12663D; }
  p, li { margin: 0.5rem 0; }
  ul { padding-left: 1.25rem; }
  a { color: #12663D; }
  .voltar { display: inline-block; margin-top: 2.5rem; font-weight: 600; text-decoration: none; }
  footer { margin-top: 2.5rem; padding-top: 1rem; border-top: 1px solid #D4CEC2; color: #57534C; font-size: 0.875rem; }
</style>
</head>
<body>
<main>
  <p class="marca">facin.app</p>
  <h1>Política de Privacidade</h1>
  <p>psicologos.facin.app é o agendamento do consultório: sessões, horários e o painel de quem atende.</p>

  <h2>Quem cuida dos seus dados</h2>
  <p><strong>O consultório ou o psicólogo onde você agenda é o controlador</strong> dos seus dados (LGPD, art. 5º, VI): é ele quem decide para que os dados servem e quem responde pelo prontuário, como exige o Conselho Federal de Psicologia.</p>
  <p><strong>O facin é o operador</strong> (LGPD, art. 5º, VII): fornece o sistema e guarda os dados em nome do consultório, só para o agendamento e o painel funcionarem, seguindo as instruções dele. O facin não usa os dados do paciente para outra finalidade.</p>

  <h2>Dados que coletamos</h2>
  <ul>
    <li><strong>Do paciente</strong>, que agenda uma sessão: nome, telefone, e-mail quando informado, agendamentos, sessões escolhidas, observações que ele mesmo escreve e a data e a hora em que aceitou o termo de consentimento.</li>
    <li><strong>Registros clínicos</strong> que o psicólogo escreve no painel: prontuário (queixa, histórico, observações) e evolução das sessões. São dados de saúde (dado pessoal sensível, LGPD art. 11), tratados para a prestação do serviço de saúde e a tutela da saúde pelo profissional.</li>
    <li><strong>Do consultório:</strong> nome e e-mail da conta (Google ou e-mail e senha), configurações e chave Pix.</li>
  </ul>

  <h2>Consentimento</h2>
  <p>O termo de consentimento é marcado pelo próprio paciente na agenda, nunca vem marcado e nunca é marcado pelo consultório no lugar dele. Guardamos a data e a hora do aceite.</p>

  <h2>Para que usamos os dados</h2>
  <p>Para o agendamento, o histórico de sessões, os lembretes e o registro clínico do consultório.</p>

  <h2>Prontuário e evolução</h2>
  <p>O prontuário e a evolução ficam só no painel do consultório, protegido pelo login do dono. Eles nunca aparecem na agenda pública. A consulta pública de um agendamento pede o telefone e o código do agendamento, e mostra só data, hora, sessão, psicólogo e situação.</p>

  <h2>Compartilhamento</h2>
  <p>Não vendemos os dados. Para o sistema funcionar, os dados ficam na hospedagem da Cloudflare, e o login do consultório pode usar o Google. Os lembretes que o consultório manda pelo WhatsApp passam pelo WhatsApp, com nome, data e horário da sessão.</p>

  <h2>Seus direitos (titular)</h2>
  <p>Você, titular dos dados, pode pedir acesso, correção, cópia (portabilidade) ou exclusão dos seus dados, e revogar o consentimento (LGPD, art. 18). <strong>Faça o pedido ao consultório onde você agendou</strong>, que é o controlador: o painel permite a ele exportar todos os seus dados num arquivo e apagar você com todos os seus registros (prontuário, evoluções e agendamentos). Registros clínicos podem ter guarda mínima exigida pelo Conselho Federal de Psicologia; nesse caso o consultório explica o prazo.</p>
  <p>Se não conseguir falar com o consultório, escreva para o facin (operador) em <a href="mailto:usefacin@gmail.com">usefacin@gmail.com</a>, com o nome do consultório: encaminhamos o pedido ao consultório e ajudamos a cumprir.</p>

  <h2>Contato</h2>
  <p>Consultório: pelo WhatsApp ou endereço na página de agendamento. facin (operador): <a href="mailto:usefacin@gmail.com">usefacin@gmail.com</a></p>

  <p><a class="voltar" href="/">← Voltar para o agendamento</a></p>
  <footer>psicologos.facin.app. Sessões e horários do consultório.</footer>
</main>
</body>
</html>`;

export function registerPrivacidadeRoute(app: {
  get: (path: string, handler: (c: { html: (body: string) => Response }) => Response) => void;
}): void {
  app.get("/privacidade", (c) => c.html(PRIVACIDADE_HTML));
}
