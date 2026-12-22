import base from "@/data/conhecimento-ia.json";

/*
 * Base de perguntas e respostas do Studio (veio da IA do WhatsApp Business,
 * revisada: sem duplicadas e sem valores em reais, porque preco e sinal vem
 * sempre do sistema). A atendente virtual consulta so as 4 mais parecidas com
 * a pergunta da cliente: barato e rapido (nada vai para a IA sem precisar).
 */

export type Item = { p: string; r: string };

export const MAX_ENSINADAS = 200;

/**
 * Perguntas e respostas ensinadas pela equipe (Configuracoes > Mensagens).
 * Ficam no mesmo texto (JSON) das instrucoes da atendente, na chave
 * "perguntas": sem coluna nova no banco.
 */
export function lerEnsinadas(textoInstrucoes?: string | null): Item[] {
  const valor = (textoInstrucoes || "").trim();
  if (!valor.startsWith("{")) return [];
  try {
    const lista = (JSON.parse(valor) as { perguntas?: unknown }).perguntas;
    return limparEnsinadas(Array.isArray(lista) ? lista : []);
  } catch {
    return [];
  }
}

export function limparEnsinadas(lista: unknown[]): Item[] {
  return lista
    .map((item) => ({
      p: String((item as Item)?.p ?? "").trim().slice(0, 300),
      r: String((item as Item)?.r ?? "").trim().slice(0, 1500),
    }))
    .filter((item) => item.p && item.r)
    .slice(0, MAX_ENSINADAS);
}

/** Junta as instrucoes (JSON) com as perguntas ensinadas, sem perder nenhuma das duas. */
export function juntarEnsinadas(instrucoesJson: string, perguntas: Item[]): string {
  let dados: Record<string, unknown> = {};
  try {
    const lido = JSON.parse(instrucoesJson || "{}") as unknown;
    if (lido && typeof lido === "object" && !Array.isArray(lido)) dados = lido as Record<string, unknown>;
  } catch {
    dados = {};
  }
  const limpas = limparEnsinadas(perguntas);
  if (limpas.length) dados.perguntas = limpas;
  else delete dados.perguntas;
  return JSON.stringify(dados);
}

const PALAVRAS_VAZIAS = new Set(
  "a o as os um uma uns umas de da do das dos em no na nos nas por para pra pro com sem e ou que se eu voce voces vc vcs me te ele ela eles elas meu minha seu sua isso esse essa este esta ja nao sim mais muito qual quais como quando onde porque pq tem ter faz fazer posso pode quero queria gostaria saber oi ola bom boa dia tarde noite tudo bem obrigada obrigado ai la aqui ser e sao foi vai the".split(
    " ",
  ),
);

function palavras(texto: string) {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(/\s+/)
    .filter((palavra) => palavra.length > 2 && !PALAVRAS_VAZIAS.has(palavra))
    // "raiz" simples: "manchas"/"mancha", "cicatrizes"/"cicatriz".
    .map((palavra) => palavra.slice(0, 6));
}

type Indexado = { item: Item; pergunta: Set<string>; resposta: Set<string> };
let indice: Indexado[] | null = null;

function indexar(): Indexado[] {
  indice ??= (base as Item[]).map((item) => ({
    item,
    pergunta: new Set(palavras(item.p)),
    resposta: new Set(palavras(item.r)),
  }));
  return indice;
}

/** As perguntas da base mais parecidas com o que a cliente perguntou. */
export function buscarConhecimento(pergunta: string, limite = 4): Item[] {
  return pontuar(indexar(), pergunta, limite);
}

function pontuar(lista: Indexado[], pergunta: string, limite: number): Item[] {
  const busca = Array.from(new Set(palavras(pergunta)));
  if (busca.length === 0) return [];
  return lista
    .map((linha) => {
      let pontos = 0;
      for (const palavra of busca) {
        if (linha.pergunta.has(palavra)) pontos += 3;
        else if (linha.resposta.has(palavra)) pontos += 1;
      }
      return { linha, pontos };
    })
    .filter((item) => item.pontos >= 3)
    .sort((a, b) => b.pontos - a.pontos)
    .slice(0, limite)
    .map(({ linha }) => linha.item);
}

export function textoDoConhecimento(pergunta: string, ensinadas: Item[] = []) {
  const daEquipe = ensinadas.length
    ? pontuar(
        ensinadas.map((item) => ({ item, pergunta: new Set(palavras(item.p)), resposta: new Set(palavras(item.r)) })),
        pergunta,
        3,
      )
    : [];
  const achados = buscarConhecimento(pergunta, Math.max(2, 4 - daEquipe.length));
  if (achados.length === 0 && daEquipe.length === 0) {
    return "Nada na base do Studio sobre isso. Se não souber, passe para a equipe.";
  }
  return [
    ...(daEquipe.length
      ? [
          "ENSINADAS PELA EQUIPE (valem mais que qualquer outra resposta abaixo):",
          ...daEquipe.map((item) => `P: ${item.p}\nR: ${item.r.slice(0, 1500)}`),
        ]
      : []),
    ...(achados.length
      ? [
          "Respostas que o Studio já usa (valores em reais e sinal: use só a tabela de preços e as instruções):",
          ...achados.map((item) => `P: ${item.p}\nR: ${item.r.slice(0, 700)}`),
        ]
      : []),
  ].join("\n\n");
}
