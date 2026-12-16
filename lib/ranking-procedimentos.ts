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
  // Taxa da maquininha media por atendimento (a gravada em cada venda).
  taxaMedia: number;
  // Custo real dos anuncios das campanhas deste procedimento / feitos no periodo.
  anuncioPorAtendimento: number;
  sobraPorAtendimento: number;
  sobraPorHora: number | null;
  sobraPorHoraComAnuncio: number | null;
  pacote: boolean;
  // Quem fez pela 1a vez no periodo e depois comprou OUTRO procedimento.
  levou: { pessoas: number; levaram: number; valor: number };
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
  taxa: number;
  precoTabela: number;
  custoTabela: number;
  duracao: number;
};

export function montarRanking(
  linhas: Bruta[],
  anuncioPorProcedimento: Map<number, number> = new Map(),
  levouPorProcedimento: Map<number, { pessoas: number; levaram: number; valor: number }> = new Map(),
): LinhaRanking[] {
  return linhas
    .filter((linha) => linha.quantidade > 0)
    .map((linha) => {
      const pacote = linha.nome.toLowerCase().includes("pacote");
      const precoMedio = linha.valor / linha.quantidade;
      // Custo da venda; sem custo gravado na venda, o custo cadastrado.
      const custoMedio = linha.custo > 0 ? linha.custo / linha.quantidade : linha.custoTabela;
      const taxaMedia = (linha.taxa || 0) / linha.quantidade;
      const anuncioPorAtendimento = (anuncioPorProcedimento.get(linha.id) ?? 0) / linha.quantidade;
      const duracaoMin = linha.duracao > 0 ? linha.duracao : 60;
      const sobraPorAtendimento = precoMedio - taxaMedia - custoMedio;
      const horas = duracaoMin / 60;
      return {
        id: linha.id,
        nome: linha.nome,
        quantidade: linha.quantidade,
        valor: arredondar(linha.valor),
        precoMedio: arredondar(precoMedio),
        precoTabela: arredondar(linha.precoTabela),
        custoMedio: arredondar(custoMedio),
        duracaoMin,
        taxaMedia: arredondar(taxaMedia),
        anuncioPorAtendimento: arredondar(anuncioPorAtendimento),
        sobraPorAtendimento: arredondar(sobraPorAtendimento),
        sobraPorHora: pacote ? null : arredondar(sobraPorAtendimento / horas),
        sobraPorHoraComAnuncio: pacote ? null : arredondar((sobraPorAtendimento - anuncioPorAtendimento) / horas),
        pacote,
        levou: levouPorProcedimento.get(linha.id) ?? { pessoas: 0, levaram: 0, valor: 0 },
      };
    })
    .sort((a, b) => b.valor - a.valor);
}

/** O que o sistema sugere olhar. Poucos avisos, so com dado suficiente. */
export function gerarAvisos(ranking: LinhaRanking[]): AvisoDecisao[] {
  const avisos: AvisoDecisao[] = [];
  const comHora = ranking.filter((item) => item.sobraPorHoraComAnuncio !== null && item.quantidade >= MINIMO_PARA_AVISO);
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
        texto: `Média paga ${moeda(item.precoMedio)}, mas o custo de produto é ${moeda(item.custoMedio)}${item.taxaMedia > 0 ? ` (mais ${moeda(item.taxaMedia)} de taxa)` : ""}: cada atendimento sai ${moeda(-item.sobraPorAtendimento)} no prejuízo, sem contar o tempo. Confira o preço cobrado e se o custo cadastrado está certo (ex.: custo de um kit inteiro lançado em cada sessão).`,
      });
    }
  }

  // Compara cada um com a MEDIA DOS OUTROS (o que mais sai nao puxa a media para si).
  const mediaDosOutros = (id: number) => {
    const outros = comHora.filter((item) => item.id !== id);
    const horas = outros.reduce((soma, item) => soma + item.quantidade * (item.duracaoMin / 60), 0);
    if (outros.length === 0 || horas <= 0) return null;
    return outros.reduce((soma, item) => soma + (item.sobraPorHoraComAnuncio as number) * item.quantidade * (item.duracaoMin / 60), 0) / horas;
  };

  if (comHora.length >= 2) {
    const maisSai = [...comHora].sort((a, b) => b.quantidade - a.quantidade)[0];
    for (const item of comHora) {
      const media = mediaDosOutros(item.id);
      const hora = item.sobraPorHoraComAnuncio as number;
      if (media === null || hora < 0) continue;
      if (item.id === maisSai.id && hora < media * 0.9) {
        const precoParaMedia = media * (item.duracaoMin / 60) + item.custoMedio + item.taxaMedia + item.anuncioPorAtendimento;
        avisos.push({
          tipo: "preco",
          titulo: `${item.nome}: sai muito, mas rende menos por hora`,
          texto: `É o que mais sai (${item.quantidade} no período), mas, já tirando anúncio, taxa e produto, sobram ${moeda(hora)} por hora de trabalho, contra ${moeda(media)} por hora na média dos outros procedimentos. Para render como eles, o preço precisaria ficar perto de ${moeda(precoParaMedia)} (hoje a média paga é ${moeda(item.precoMedio)}). Antes de mudar, confira se o tempo cadastrado (${item.duracaoMin} min) é o real.`,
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

/** Media da sobra por hora COM anuncio de todos (pesada pelas horas), para as cores. */
export function mediaSobraPorHora(ranking: LinhaRanking[]): number | null {
  const comHora = ranking.filter((item) => item.sobraPorHoraComAnuncio !== null);
  const horas = comHora.reduce((soma, item) => soma + item.quantidade * (item.duracaoMin / 60), 0);
  if (horas <= 0) return null;
  return comHora.reduce((soma, item) => soma + (item.sobraPorHoraComAnuncio as number) * item.quantidade * (item.duracaoMin / 60), 0) / horas;
}

const PALAVRAS_FORA = new Set(["pesq", "pmax", "taboao", "whatsapp", "instagram", "google", "meta", "facebook", "ads", "site", "lp", "busca", "display", "remarketing"]);

function normalizar(texto: string) {
  return texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * Reparte o custo de cada campanha entre os procedimentos do nome dela
 * ("PESQ | Limpeza de Pele | Taboao" -> procedimentos que tem "limpeza de pele"),
 * na proporcao de quantos foram feitos no periodo.
 */
export type CampanhaSemLigacao = { id: number; nome: string; custo: number; motivo: string };

export function repartirAnuncios(
  campanhas: { id?: number; nome: string; custo: number; procedimentoId?: number | null }[],
  procedimentos: { id: number; nome: string; quantidade: number }[],
) {
  const porProcedimento = new Map<number, number>();
  let semProcedimento = 0;
  const semLigacao: CampanhaSemLigacao[] = [];
  for (const campanha of campanhas) {
    if (campanha.custo <= 0) continue;
    // Escolhido a mao na campanha: vale isso.
    if (campanha.procedimentoId) {
      const escolhido = procedimentos.find((item) => item.id === campanha.procedimentoId && item.quantidade > 0);
      if (escolhido) {
        porProcedimento.set(escolhido.id, (porProcedimento.get(escolhido.id) ?? 0) + campanha.custo);
      } else {
        semProcedimento += campanha.custo;
        semLigacao.push({
          id: campanha.id ?? 0,
          nome: campanha.nome,
          custo: arredondar(campanha.custo),
          motivo: "o procedimento escolhido não teve atendimento pago no período",
        });
      }
      continue;
    }
    const partes = campanha.nome
      .split("|")
      .map((parte) => normalizar(parte))
      .filter((parte) => parte.length >= 4 && !PALAVRAS_FORA.has(parte));
    const alvos = procedimentos.filter(
      (item) => item.quantidade > 0 && partes.some((parte) => normalizar(item.nome).includes(parte)),
    );
    const total = alvos.reduce((soma, item) => soma + item.quantidade, 0);
    if (total === 0) {
      semProcedimento += campanha.custo;
      semLigacao.push({
        id: campanha.id ?? 0,
        nome: campanha.nome,
        custo: arredondar(campanha.custo),
        motivo: "sem procedimento escolhido e o nome não cita um procedimento feito",
      });
      continue;
    }
    for (const alvo of alvos) {
      porProcedimento.set(alvo.id, (porProcedimento.get(alvo.id) ?? 0) + (campanha.custo * alvo.quantidade) / total);
    }
  }
  return {
    porProcedimento,
    semProcedimento: arredondar(semProcedimento),
    semLigacao: semLigacao.sort((a, b) => b.custo - a.custo),
  };
}

export async function obterRankingProcedimentos(inicio: string, fim: string) {
  const vazio = {
    ranking: [] as LinhaRanking[],
    avisos: [] as AvisoDecisao[],
    media: null as number | null,
    anuncioSemProcedimento: 0,
    campanhasSemLigacao: [] as CampanhaSemLigacao[],
  };
  if (!DATA_OK.test(inicio) || !DATA_OK.test(fim)) return vazio;
  const de = new Date(`${inicio}T00:00:00-03:00`);
  const ate = new Date(`${fim}T00:00:00-03:00`);
  ate.setUTCDate(ate.getUTCDate() + 1);

  const [linhas, campanhas, levou] = await Promise.all([
    prisma.$queryRaw<Bruta[]>(Prisma.sql`
      SELECT p."id" AS "id", p."nome" AS "nome",
             COALESCE(SUM(vi."quantidade"), 0)::int AS "quantidade",
             COALESCE(SUM(vi."valorTotal"), 0)::float8 AS "valor",
             COALESCE(SUM(vi."custoTotal"), 0)::float8 AS "custo",
             COALESCE(SUM(CASE WHEN v."valorTotal" > 0 THEN v."taxaPagamento" * vi."valorTotal" / v."valorTotal" ELSE 0 END), 0)::float8 AS "taxa",
             p."valorPadrao"::float8 AS "precoTabela",
             p."custoPadrao"::float8 AS "custoTabela",
             p."duracaoPadrao"::int AS "duracao"
      FROM "VendaItem" vi
      JOIN "Venda" v ON v."id" = vi."vendaId"
      JOIN "ProcedimentoServico" p ON p."id" = vi."procedimentoServicoId"
      WHERE v."situacao" = 'ATIVA' AND v."statusPagamento" = 'Pago' AND vi."valorTotal" > 0
        AND v."data" >= ${de} AND v."data" < ${ate}
      GROUP BY p."id", p."nome", p."valorPadrao", p."custoPadrao", p."duracaoPadrao"`),
    // Custo real dos anuncios (ja com impostos) de cada campanha no periodo.
    prisma.$queryRaw<{ id: number; nome: string; custo: number; procedimentoId: number | null }[]>(Prisma.sql`
      SELECT cm."id" AS "id", cm."nome" AS "nome", cm."procedimentoServicoId" AS "procedimentoId",
             COALESCE(SUM(l."valor"), 0)::float8 AS "custo"
      FROM "Lancamento" l
      JOIN "CampanhaMarketing" cm ON cm."id" = l."campanhaId"
      WHERE l."tipo" = 'SAIDA' AND l."statusPagamento" <> 'Cancelado'
        AND l."data" >= ${de} AND l."data" < ${ate}
      GROUP BY cm."id", cm."nome", cm."procedimentoServicoId"`),
    // Quem fez o procedimento pela 1a vez no periodo e, depois (ate hoje),
    // comprou OUTRO procedimento: quantas pessoas e quanto deixaram nesses outros.
    prisma.$queryRaw<{ id: number; pessoas: number; levaram: number; valor: number }[]>(Prisma.sql`
      WITH itens AS (
        SELECT v."clienteId" AS cid, vi."procedimentoServicoId" AS pid, v."data" AS d, vi."valorTotal" AS val
        FROM "VendaItem" vi
        JOIN "Venda" v ON v."id" = vi."vendaId"
        WHERE v."situacao" = 'ATIVA' AND v."statusPagamento" = 'Pago' AND vi."valorTotal" > 0
          AND v."clienteId" IS NOT NULL AND vi."procedimentoServicoId" IS NOT NULL
      ),
      primeira AS (SELECT cid, pid, MIN(d) AS d FROM itens GROUP BY cid, pid),
      novos AS (SELECT cid, pid, d FROM primeira WHERE d >= ${de} AND d < ${ate}),
      outros AS (
        SELECT n.pid, n.cid, SUM(i.val) AS val
        FROM novos n
        JOIN itens i ON i.cid = n.cid AND i.pid <> n.pid AND i.d > n.d
        GROUP BY n.pid, n.cid
      )
      SELECT n.pid::int AS "id", COUNT(*)::int AS "pessoas", COUNT(o.cid)::int AS "levaram",
             COALESCE(SUM(o.val), 0)::float8 AS "valor"
      FROM novos n
      LEFT JOIN outros o ON o.pid = n.pid AND o.cid = n.cid
      GROUP BY n.pid`),
  ]);

  const anuncios = repartirAnuncios(campanhas, linhas);
  const levouPorProcedimento = new Map(
    levou.map((item) => [item.id, { pessoas: item.pessoas, levaram: item.levaram, valor: arredondar(item.valor) }]),
  );
  const ranking = montarRanking(linhas, anuncios.porProcedimento, levouPorProcedimento);
  return {
    ranking,
    avisos: gerarAvisos(ranking),
    media: mediaSobraPorHora(ranking),
    anuncioSemProcedimento: anuncios.semProcedimento,
    campanhasSemLigacao: anuncios.semLigacao,
  };
}
