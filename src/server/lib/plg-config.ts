/**
 * Único lugar dos números do plano do consultório.
 *
 * Proposta até a decisão do Tales. Não é cobrança e não liga nenhum
 * pagamento. Trocar um número aqui muda o teto, a carência e o texto
 * de proposta em todo o produto.
 *
 * O radar de mercado substitui o teto antigo de 40 sessões por 20
 * sessões concluídas no mês (cerca de 5 pacientes em acompanhamento
 * semanal). A trava conta só sessão concluída.
 */
export const PLG = {
  tetoSessoesGratis: 20,
  /** Aviso no painel a partir desta fração do teto, ainda sem pausar. */
  avisoAPartirDe: 0.8,
  carenciaHoras: 72,
  usuariosInclusos: 1,
  /** Proposta de preço do plano pago, em reais. Sem cobrança automática. */
  propostaPlanoMensal: 29.9,
  /** Proposta de psicólogo extra na clínica, em reais por mês. */
  propostaPsicologoExtra: 19.9,
  marca: "Sessão marcada pelo facin.app",
} as const;

export function limiteAviso(): number {
  return Math.ceil(PLG.tetoSessoesGratis * PLG.avisoAPartirDe);
}
