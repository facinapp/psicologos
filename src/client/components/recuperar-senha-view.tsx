export function RecuperarSenhaView(props: { onPin: () => void; onVoltar: () => void }) {
  return (
    <div style={{ maxWidth: 480, margin: "0 auto", padding: "20px" }}>
      <p style={{ fontWeight: 700, fontSize: 28, color: "#12663D", margin: "24px 0 4px" }}>facin</p>
      <h1 style={{ fontSize: 28, margin: "0 0 8px" }}>Recuperar senha</h1>
      <p style={{ color: "#4A4640", margin: "0 0 12px", fontSize: 17 }}>
        A senha da conta não é enviada por e-mail. Para entrar agora, use o PIN do consultório.
      </p>
      <p style={{ color: "#57534C", margin: "0 0 20px" }}>
        O PIN tem de 4 a 8 dígitos e abre o mesmo consultório da conta. Quem criou o acesso na primeira vez é quem lembra dele.
      </p>
      <button type="button" class="btn-primary" onClick={props.onPin}>Entrar com o PIN</button>
      <button type="button" class="btn-ghost" onClick={props.onVoltar}>Voltar para a conta</button>
    </div>
  );
}
