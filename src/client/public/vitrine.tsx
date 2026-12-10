/** Página pública de um consultório em /p/<slug>. */
import { FichaNegocio } from "./ficha-negocio";

export function Vitrine() {
  const slug = window.location.pathname.split("/p/")[1]?.split("/")[0] ?? "";
  return <FichaNegocio tenant={slug} />;
}
