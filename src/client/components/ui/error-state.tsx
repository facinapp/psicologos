export function ErrorState(props: { mensagem: string; onRetry: () => void }) {
  return (
    <div class="card error-state" role="alert">
      <p class="empty-titulo">Não foi possível carregar</p>
      <p class="empty-texto">{props.mensagem}</p>
      <button type="button" class="btn-primary" style={{ marginTop: 16 }} onClick={props.onRetry}>
        Tentar de novo
      </button>
    </div>
  );
}
