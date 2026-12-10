export function statusSessao(status: string): { bg: string; color: string; label: string } {
  switch (status) {
    case "agendado": return { bg: "#FBF0D9", color: "#78440A", label: "Agendado" };
    case "confirmado": return { bg: "#E3F1EA", color: "#0D4F2F", label: "Confirmado" };
    case "concluido": return { bg: "#E3F1EA", color: "#0D4F2F", label: "Concluído" };
    case "cancelado": return { bg: "#FBE6E4", color: "#8B1D1D", label: "Cancelado" };
    case "lista_espera": return { bg: "#E7E2D7", color: "#4A4640", label: "Lista de espera" };
    default: return { bg: "#E7E2D7", color: "#4A4640", label: "Em aberto" };
  }
}

export function hojeISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
