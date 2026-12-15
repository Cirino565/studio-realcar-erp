// Nomes usados na tela (sem banco de dados: pode ir para o navegador).
export type GrupoOrigem = "google" | "instagram" | "indicacao" | "outros";
export const GRUPOS_ORIGEM: GrupoOrigem[] = ["google", "instagram", "indicacao", "outros"];
export const NOMES_ORIGEM: Record<GrupoOrigem, string> = {
  google: "Google",
  instagram: "Instagram",
  indicacao: "Indicação",
  outros: "Outros",
};
