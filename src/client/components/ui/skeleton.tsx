export function Skeleton(props: { linhas?: number }) {
  const n = props.linhas ?? 3;
  return (
    <div aria-busy="true" aria-live="polite">
      <p class="sr-only">Carregando</p>
      {Array.from({ length: n }, (_, i) => (
        <div key={i} class="skel" style={{ height: i === 0 ? 72 : 56, marginBottom: 12 }} />
      ))}
    </div>
  );
}
