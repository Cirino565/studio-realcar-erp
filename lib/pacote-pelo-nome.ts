/**
 * Descobre quais pacotes da cliente correspondem ao procedimento do horario,
 * pelo nome. Ex.: horario "Depilacao Virilha + Perianal Pacote 6" marca o
 * pacote "Depilacao Virilha + Perianal Pacote 6", mas nao o "Depilacao Axila".
 *
 * Regra: todas as palavras importantes do nome do pacote precisam aparecer
 * no nome de algum procedimento feito hoje. Na duvida, nao marca (a Vivian
 * continua podendo tocar no pacote).
 */

const PALAVRAS_IGNORADAS = new Set([
  "pacote",
  "pacotes",
  "sessao",
  "sessoes",
  "de",
  "da",
  "do",
  "das",
  "dos",
  "com",
  "e",
  "em",
  "a",
  "o",
  "x",
]);

function palavras(texto: string): string[] {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((p) => p && !/^\d+$/.test(p) && !PALAVRAS_IGNORADAS.has(p));
}

export function pacotesPeloNome(
  pacotes: { id: number; descricao: string }[],
  nomesDoAtendimento: string[],
): number[] {
  const procedimentos = nomesDoAtendimento
    .map((nome) => new Set(palavras(nome || "")))
    .filter((conjunto) => conjunto.size > 0);
  if (procedimentos.length === 0) return [];

  return pacotes
    .filter((pacote) => {
      const doPacote = palavras(pacote.descricao || "");
      if (doPacote.length === 0) return false;
      return procedimentos.some((conjunto) => doPacote.every((p) => conjunto.has(p)));
    })
    .map((pacote) => pacote.id);
}
