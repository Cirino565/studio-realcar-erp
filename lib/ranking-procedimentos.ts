import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/prisma";

/**
 * Ranking dos procedimentos + avisos para decidir preco.
 *
 * Usa so vendas pagas, com valor, no periodo (mesma regra do relatorio).
 * "Sobra por hora" = (preco medio pago - custo de produto) / tempo cadastrado
 * em Configuracoes. E uma conta de apoio: o tempo e o cadastrado, nao o real
 * de cada atendimento, e nao entra aluguel, salario nem imposto.
 * Pacote (nome com "pacote") nao tem sobra por hora: uma venda vale varias sessoes.
 */

export type LinhaRanking = {
  id: number;
  nome: string;
  quantidade: number;
  valor: number;
  precoMedio: number;
  precoTabela: number;
  custoMedio: number;
  duracaoMin: number;
  sobraPorAtendimento: number;
  sobraPorHora: number | null;
  pacote: boolean;
};

export type AvisoDecisao = { tipo: "preco" | "desconto" | "cadastro" | "pouco"; titulo: string; texto: string };

const DATA_OK = /^\d{4}-\d{2}-\d{2}$/;
const MINIMO_PARA_AVISO = 3;

function arredondar(valor: number) {
  return Math.round(valor * 100) / 100;
}

function moeda(valor: number) {
  return valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

type Bruta = {
  id: number;
  nome: string;
  quantidade: number;
  valor: number;
  custo: number;
  precoTabela: number;
  custoTabela: number;
  duracao: number;
};

export function montarRanking(linhas: Bruta[]): LinhaRanking[] {
  return linhas
    .filter((linha) => linha.quantidade > 0)
    .map((linha) => {
      const pacote = linha.nome.toLowerCase().includes("pacote");
      const precoMedio = linha.valor / linha.quantidade;
      // Custo da venda; sem custo gravado na venda, o custo cadastrado.
      const custoMedio = linha.custo > 0 ? linha.custo / linha.quantidade : linha.custoTabela;
      const duracaoMin = linha.duracao > 0 ? linha.duracao : 60;
      const sobraPorAtendimento = precoMedio - custoMedio;
      return {
        id: linha.id,
        nome: linha.nome,
        quantidade: linha.quantidade,
        valor: arredondar(linha.valor),
        precoMedio: arredondar(precoMedio),
        precoTabela: arredondar(linha.precoTabela),
        custoMedio: arredondar(custoMedio),
        duracaoMin,
        sobraPorAtendimento: arredondar(sobraPorAtendimento),
        sobraPorHora: pacote ? null : arredondar(sobraPorAtendimento / (duracaoMin / 60)),
        pacote,
      };
    })
    .sort((a, b) => b.valor - a.valor);
}

/** O que o sistema sugere olhar. Poucos avisos, so com dado suficiente. */
export function gerarAvisos(ranking: LinhaRanking[]): AvisoDecisao[] {
  const avisos: AvisoDecisao[] = [];
  const comHora = ranking.filter((item) => item.sobraPorHora !== null && item.quantidade >= MINIMO_PARA_AVISO);
  const totalAtendimentos = ranking.reduce((soma, item) => soma + item.quantidade, 0);

  if (totalAtendimentos < 10) {
    avisos.push({
      tipo: "pouco",
      titulo: "Período curto para tirar conclusão",
      texto: `Só ${totalAtendimentos} atendimento(s) pagos no período. Escolha um período maior (ex.: 3 meses) antes de mudar preço.`,
    });
  }

  // Vendido abaixo do custo de produto: avisa sempre, mesmo com 1 ou 2 casos.
  for (const item of ranking) {
    if (!item.pacote && item.sobraPorAtendimento < 0) {
      avisos.push({
        tipo: "preco",
        titulo: `${item.nome}: saindo abaixo do custo`,
        texto: `Média paga ${moeda(item.precoMedio)}, mas o custo de produto é ${moeda(item.custoMedio)}: cada atendimento sai ${moeda(-item.sobraPorAtendimento)} no prejuízo, sem contar o tempo. Confira o preço cobrado e se o custo cadastrado está certo (ex.: custo de um kit inteiro lançado em cada sessão).`,
      });
    }
  }

  // Compara cada um com a MEDIA DOS OUTROS (o que mais sai nao puxa a media para si).
  const mediaDosOutros = (id: number) => {
    const outros = comHora.filter((item) => item.id !== id);
    const horas = outros.reduce((soma, item) => soma + item.quantidade * (item.duracaoMin / 60), 0);
    if (outros.length === 0 || horas <= 0) return null;
    return outros.reduce((soma, item) => soma + (item.sobraPorHora as number) * item.quantidade * (item.duracaoMin / 60), 0) / horas;
  };

  if (comHora.length >= 2) {
    const maisSai = [...comHora].sort((a, b) => b.quantidade - a.quantidade)[0];
    for (const item of comHora) {
      const media = mediaDosOutros(item.id);
      const hora = item.sobraPorHora as number;
      if (media === null || hora < 0) continue;
      if (item.id === maisSai.id && hora < media * 0.9) {
        const precoParaMedia = media * (item.duracaoMin / 60) + item.custoMedio;
        avisos.push({
          tipo: "preco",
          titulo: `${item.nome}: sai muito, mas rende menos por hora`,
          texto: `É o que mais sai (${item.quantidade} no período), mas sobram ${moeda(hora)} por hora de trabalho, contra ${moeda(media)} por hora na média dos outros procedimentos. Para render como eles, o preço precisaria ficar perto de ${moeda(precoParaMedia)} (hoje a média paga é ${moeda(item.precoMedio)}). Antes de mudar, confira se o tempo cadastrado (${item.duracaoMin} min) é o real.`,
        });
      } else if (item.id !== maisSai.id && hora < media * 0.6) {
        avisos.push({
          tipo: "preco",
          titulo: `${item.nome}: rende bem menos por hora`,
          texto: `Sobram ${moeda(hora)} por hora, contra ${moeda(media)} na média dos outros. Vale rever o preço ou o tempo cadastrado (${item.duracaoMin} min).`,
        });
      }
    }
  }

  for (const item of ranking) {
    if (item.quantidade < MINIMO_PARA_AVISO || item.precoTabela <= 0) continue;
    if (item.precoMedio < item.precoTabela * 0.9) {
      avisos.push({
        tipo: "desconto",
        titulo: `${item.nome}: saindo abaixo do preço da tabela`,
        texto: `Preço da tabela ${moeda(item.precoTabela)}, mas a média paga foi ${moeda(item.precoMedio)} (${moeda(item.precoTabela - item.precoMedio)} a menos por atendimento). Pode ser desconto ou promoção demais.`,
      });
    }
  }

  const semCusto = ranking.filter((item) => item.quantidade >= MINIMO_PARA_AVISO && item.custoMedio <= 0 && !item.pacote);
  if (semCusto.length > 0) {
    avisos.push({
      tipo: "cadastro",
      titulo: "Procedimento sem custo de produto",
      texto: `${semCusto.map((item) => item.nome).join(", ")}: sem custo de produto cadastrado. A sobra aparece maior que a real. Preencha o custo em Configurações > procedimentos.`,
    });
  }

  return avisos.slice(0, 6);
}

/** Media da sobra por hora de todos (pesada pelas horas), para as cores. */
export function mediaSobraPorHora(ranking: LinhaRanking[]): number | null {
  const comHora = ranking.filter((item) => item.sobraPorHora !== null);
  const horas = comHora.reduce((soma, item) => soma + item.quantidade * (item.duracaoMin / 60), 0);
  if (horas <= 0) return null;
  return comHora.reduce((soma, item) => soma + (item.sobraPorHora as number) * item.quantidade * (item.duracaoMin / 60), 0) / horas;
}

export async function obterRankingProcedimentos(inicio: string, fim: string) {
  if (!DATA_OK.test(inicio) || !DATA_OK.test(fim)) return { ranking: [], avisos: [], media: null };
  const de = new Date(`${inicio}T00:00:00-03:00`);
  const ate = new Date(`${fim}T00:00:00-03:00`);
  ate.setUTCDate(ate.getUTCDate() + 1);
  const linhas = await prisma.$queryRaw<Bruta[]>(Prisma.sql`
    SELECT p."id" AS "id", p."nome" AS "nome",
           COALESCE(SUM(vi."quantidade"), 0)::int AS "quantidade",
           COALESCE(SUM(vi."valorTotal"), 0)::float8 AS "valor",
           COALESCE(SUM(vi."custoTotal"), 0)::float8 AS "custo",
           p."valorPadrao"::float8 AS "precoTabela",
           p."custoPadrao"::float8 AS "custoTabela",
           p."duracaoPadrao"::int AS "duracao"
    FROM "VendaItem" vi
    JOIN "Venda" v ON v."id" = vi."vendaId"
    JOIN "ProcedimentoServico" p ON p."id" = vi."procedimentoServicoId"
    WHERE v."situacao" = 'ATIVA' AND v."statusPagamento" = 'Pago' AND vi."valorTotal" > 0
      AND v."data" >= ${de} AND v."data" < ${ate}
    GROUP BY p."id", p."nome", p."valorPadrao", p."custoPadrao", p."duracaoPadrao"`);
  const ranking = montarRanking(linhas);
  return { ranking, avisos: gerarAvisos(ranking), media: mediaSobraPorHora(ranking) };
}
