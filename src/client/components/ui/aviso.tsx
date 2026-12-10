export function Aviso(props: { tipo: "erro" | "ok"; texto: string }) {
  if (!props.texto) return null;
  const erro = props.tipo === "erro";
  return (
    <p
      role={erro ? "alert" : "status"}
      style={{
        color: erro ? "#8B1D1D" : "#0D4F2F",
        background: erro ? "#FBE6E4" : "#E3F1EA",
        border: erro ? "1px solid #C8524B" : "none",
        borderRadius: 12,
        padding: 12,
        margin: "0 0 12px",
      }}
    >
      {props.texto}
    </p>
  );
}
