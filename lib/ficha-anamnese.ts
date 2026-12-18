// Arquivo pequeno (vai para o celular): sem a lista de fichas padrao.
/* ------------------------------------------------------------------------- */
/* Qual ficha usar para um procedimento                                        */
/* ------------------------------------------------------------------------- */

const PALAVRAS_SEM_PESO = new Set([
  "de", "da", "do", "das", "dos", "e", "com", "a", "o", "em",
  "pacote", "pacotes", "avulso", "avulsa", "sessao", "sessoes",
]);

function palavrasDaFicha(texto: string | null | undefined) {
  return (texto || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((p) => p && !/^\d+$/.test(p) && !PALAVRAS_SEM_PESO.has(p));
}

/**
 * Ficha de anamnese de um procedimento.
 * 1) a ficha com o mesmo nome (como sempre foi);
 * 2) senao, a ficha cujo nome esta todo dentro do nome do procedimento,
 *    ex.: "Depilacao rosto inteiro Pacote 6" usa a ficha "Depilacao".
 *    Se mais de uma servir, fica a mais especifica (mais palavras); empate,
 *    a que aparece primeiro no nome do procedimento.
 * Assim nao precisa clonar a ficha para cada procedimento novo.
 */
export function fichaDoProcedimento<T extends { procedimentoNome: string | null }>(
  modelos: T[],
  procedimento: string | null | undefined,
  nomeCanonicoAnamnese: (nome: string | null | undefined) => string = (nome) => nome ?? "",
): T | null {
  const alvo = nomeCanonicoAnamnese(procedimento);
  if (!alvo) return null;
  const exata = modelos.find((modelo) => nomeCanonicoAnamnese(modelo.procedimentoNome) === alvo);
  if (exata) return exata;

  const doProcedimento = palavrasDaFicha(alvo);
  if (doProcedimento.length === 0) return null;
  let melhor: { modelo: T; tamanho: number; posicao: number } | null = null;
  for (const modelo of modelos) {
    const daFicha = palavrasDaFicha(nomeCanonicoAnamnese(modelo.procedimentoNome));
    if (daFicha.length === 0 || !daFicha.every((p) => doProcedimento.includes(p))) continue;
    const posicao = Math.min(...daFicha.map((p) => doProcedimento.indexOf(p)));
    if (
      !melhor ||
      daFicha.length > melhor.tamanho ||
      (daFicha.length === melhor.tamanho && posicao < melhor.posicao)
    ) {
      melhor = { modelo, tamanho: daFicha.length, posicao };
    }
  }
  return melhor?.modelo ?? null;
}
