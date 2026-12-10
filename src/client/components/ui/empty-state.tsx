export function EmptyState(props: {
  titulo: string;
  texto: string;
  acao?: string;
  onAcao?: () => void;
}) {
  return (
    <div class="card empty-state">
      <p class="empty-titulo">{props.titulo}</p>
      <p class="empty-texto">{props.texto}</p>
      {props.acao && props.onAcao && (
        <button type="button" class="btn-primary" style={{ marginTop: 16 }} onClick={props.onAcao}>
          {props.acao}
        </button>
      )}
    </div>
  );
}
