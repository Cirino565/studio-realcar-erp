import { campanhaEhInstagram } from "@/lib/campanha-instagram";
import { prisma } from "@/lib/prisma";
import { dataDoDia, diaDe, diaFormatado, diaValido, somarDias } from "@/lib/gasto-google-ads";

/**
 * Gasto diario da Meta (Instagram/Facebook).
 *
 * Uma vez por dia o sistema pergunta a Meta (Marketing API, insights por
 * campanha, dia a dia) quanto cada campanha GASTOU em anuncios. So o gasto
 * real: as recargas de saldo por Pix nao aparecem nesse relatorio.
 *  1) guarda cada dia (GastoMetaDia), sem duplicar: rodar de novo atualiza;
 *  2) para cada campanha do CRM ligada a uma campanha da Meta, lanca no
 *     Financeiro UMA saida paga por dia, a partir de 01/12/2026 (novembro para
 *     tras foi lancado a mao e nunca e tocado).
 *  3) campanha da Meta sem campanha no CRM: nada e criado, so um aviso no
 *     Painel do Dono para ligar.
 *
 * Variaveis no Railway: META_ADS_TOKEN e META_AD_ACCOUNT_ID.
 * So aceita a conta do Studio (act_1735887094406589): qualquer outra e recusada.
 */

export const CONTA_META_PERMITIDA = "act_1735887094406589";
export const INICIO_GASTO_META = "2026-12-01";
export const ORIGEM_GASTO_META = "Meta Ads (automático)";
const PREFIXO_CHAVE = "meta:";
const VERSAO_PADRAO = "v26.0";
const JANELA_DIAS = 30;
const HORA_MINIMA = 6;
const ESPERA_APOS_FALHA_MS = 3 * 60 * 60 * 1000;

export type ErroMetaTipo = "chave" | "conta" | "outro";

class ErroMeta extends Error {
  tipo: ErroMetaTipo;
  constructor(tipo: ErroMetaTipo, mensagem: string) {
    super(mensagem);
    this.tipo = tipo;
  }
}

/* ---------------------------------------------------------------- ajustes */

function tokenMeta() {
  return process.env.META_ADS_TOKEN?.trim() || "";
}

function versaoApi() {
  const versao = process.env.META_ADS_API_VERSION?.trim();
  return versao && /^v\d{2}\.\d$/.test(versao) ? versao : VERSAO_PADRAO;
}

export function normalizarContaMeta(valor: string | undefined | null) {
  const texto = (valor ?? "").trim().replace(/\s+/g, "");
  if (!texto) return "";
  return texto.startsWith("act_") ? texto : `act_${texto}`;
}

export function buscaMetaConfigurada() {
  return Boolean(tokenMeta());
}

/** Nome comparavel: "IG Limpeza de Pele - Taboão" -> "ig_limpeza_de_pele_taboao". */
export function nomeComparavel(texto: string | null | undefined) {
  return (texto ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function horaSaoPaulo(agora: Date) {
  return Number(
    new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", hour12: false }).format(agora),
  ) % 24;
}

/* ----------------------------------------------------------- busca na Meta */

export type LinhaGastoMeta = { metaCampanhaId: string; campanha: string; data: string; custo: number };

type RespostaMeta = {
  data?: Array<Record<string, unknown>>;
  paging?: { next?: string };
  error?: { message?: string; code?: number; error_subcode?: number; type?: string };
};

function erroDaMeta(status: number, corpo: RespostaMeta | null): ErroMeta {
  const erro = corpo?.error;
  const codigo = Number(erro?.code);
  const texto = (erro?.message ?? `A Meta respondeu ${status}`).slice(0, 300);
  if (codigo === 190 || codigo === 102 || status === 401) {
    return new ErroMeta("chave", `Chave da Meta vencida ou inválida, renovar. (${texto})`);
  }
  if (codigo === 10 || codigo === 200 || codigo === 294 || (codigo >= 200 && codigo < 300)) {
    return new ErroMeta("chave", `A chave da Meta não tem permissão para ler esta conta (ads_read). (${texto})`);
  }
  if (codigo === 4 || codigo === 17 || codigo === 32 || codigo === 613 || codigo === 80004) {
    return new ErroMeta("outro", `A Meta pediu para esperar (limite de consultas). Tenta de novo sozinho. (${texto})`);
  }
  return new ErroMeta("outro", texto);
}

async function lerJson(resposta: Response): Promise<RespostaMeta | null> {
  try {
    return (await resposta.json()) as RespostaMeta;
  } catch {
    return null;
  }
}

/** Busca o gasto por campanha, dia a dia, entre dois dias (inclusive). */
export async function buscarGastoNaMeta(
  inicio: string,
  fim: string,
  fetcher: typeof fetch = fetch,
): Promise<LinhaGastoMeta[]> {
  const token = tokenMeta();
  if (!token) throw new ErroMeta("chave", "Falta a chave da Meta (META_ADS_TOKEN) no Railway.");

  const conta = normalizarContaMeta(process.env.META_AD_ACCOUNT_ID);
  if (conta !== CONTA_META_PERMITIDA) {
    throw new ErroMeta(
      "conta",
      `A conta da Meta no Railway (META_AD_ACCOUNT_ID) não é a conta do Studio (${CONTA_META_PERMITIDA}). Nada foi buscado.`,
    );
  }

  const parametros = new URLSearchParams({
    level: "campaign",
    fields: "account_id,campaign_id,campaign_name,spend",
    time_increment: "1",
    time_range: JSON.stringify({ since: inicio, until: fim }),
    limit: "500",
    access_token: token,
  });
  let endereco: string | null =
    `https://graph.facebook.com/${versaoApi()}/${CONTA_META_PERMITIDA}/insights?${parametros.toString()}`;

  const porChave = new Map<string, LinhaGastoMeta>();
  let paginas = 0;
  while (endereco && paginas < 50) {
    paginas += 1;
    let resposta: Response;
    try {
      resposta = await fetcher(endereco, { cache: "no-store", signal: AbortSignal.timeout(30000) });
    } catch {
      throw new ErroMeta("outro", "A Meta não respondeu (sem conexão). Tenta de novo sozinho.");
    }
    const corpo = await lerJson(resposta);
    if (!resposta.ok || corpo?.error) throw erroDaMeta(resposta.status, corpo);

    for (const item of corpo?.data ?? []) {
      // Seguranca extra: so a conta do Studio.
      const contaLinha = normalizarContaMeta(String(item.account_id ?? ""));
      if (contaLinha && contaLinha !== CONTA_META_PERMITIDA) continue;
      const metaCampanhaId = String(item.campaign_id ?? "").trim();
      const data = String(item.date_start ?? "").trim();
      const custo = Number(item.spend ?? 0);
      if (!/^\d{1,30}$/.test(metaCampanhaId) || !diaValido(data) || !Number.isFinite(custo) || custo < 0) continue;
      const chave = `${metaCampanhaId}:${data}`;
      const atual = porChave.get(chave);
      if (atual) {
        atual.custo = Math.round((atual.custo + custo) * 100) / 100;
      } else {
        porChave.set(chave, {
          metaCampanhaId,
          campanha: String(item.campaign_name ?? "").trim().slice(0, 200) || `Campanha ${metaCampanhaId}`,
          data,
          custo: Math.round(custo * 100) / 100,
        });
      }
    }
    endereco = corpo?.paging?.next ?? null;
  }
  return Array.from(porChave.values());
}

/** Quando a chave vence (se a Meta informar). Falhar aqui nao atrapalha nada. */
async function buscarVencimentoDaChave(fetcher: typeof fetch): Promise<Date | null> {
  const token = tokenMeta();
  if (!token) return null;
  try {
    const parametros = new URLSearchParams({ input_token: token, access_token: token });
    const resposta = await fetcher(`https://graph.facebook.com/${versaoApi()}/debug_token?${parametros.toString()}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    if (!resposta.ok) return null;
    const corpo = (await resposta.json()) as { data?: { expires_at?: number; data_access_expires_at?: number } };
    const datas = [corpo.data?.expires_at, corpo.data?.data_access_expires_at]
      .map(Number)
      .filter((valor) => Number.isFinite(valor) && valor > 0);
    if (datas.length === 0) return null;
    return new Date(Math.min(...datas) * 1000);
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------- gravacao */

/** Guarda os dias (atualiza se ja existia). Dia que sumiu da Meta vira 0. */
export async function salvarGastoMeta(linhas: LinhaGastoMeta[], inicio: string, fim: string) {
  const recebidas = new Set(linhas.map((linha) => `${linha.metaCampanhaId}:${linha.data}`));
  const existentes = await prisma.gastoMetaDia.findMany({
    where: { data: { gte: inicio, lte: fim }, custo: { gt: 0 } },
    select: { id: true, metaCampanhaId: true, data: true },
  });
  const zerar = existentes.filter((item) => !recebidas.has(`${item.metaCampanhaId}:${item.data}`));

  const operacoes = [
    ...linhas.map((linha) =>
      prisma.gastoMetaDia.upsert({
        where: { metaCampanhaId_data: { metaCampanhaId: linha.metaCampanhaId, data: linha.data } },
        create: { metaCampanhaId: linha.metaCampanhaId, campanhaNome: linha.campanha, data: linha.data, custo: linha.custo },
        update: { campanhaNome: linha.campanha, custo: linha.custo },
      }),
    ),
    ...zerar.map((item) => prisma.gastoMetaDia.update({ where: { id: item.id }, data: { custo: 0 } })),
  ];
  for (let i = 0; i < operacoes.length; i += 200) {
    await prisma.$transaction(operacoes.slice(i, i + 200));
  }
}

/**
 * Liga sozinha a campanha da Meta a campanha do CRM com o mesmo nome ou o
 * mesmo identificador (utm), quando ha UMA so candidata livre. Na duvida, nao liga.
 */
export async function ligarCampanhasPeloNome() {
  const [semLigacao, campanhasCrm] = await Promise.all([
    campanhasMetaSemLigacao(),
    prisma.campanhaMarketing.findMany({
      where: { metaCampanhaId: null },
      select: { id: true, nome: true, utmCampaign: true },
    }),
  ]);
  let ligadas = 0;
  const usadas = new Set<number>();
  for (const meta of semLigacao) {
    const nome = nomeComparavel(meta.nome);
    if (!nome) continue;
    const candidatas = campanhasCrm.filter(
      (campanha) =>
        !usadas.has(campanha.id) &&
        (nomeComparavel(campanha.utmCampaign) === nome || nomeComparavel(campanha.nome) === nome),
    );
    if (candidatas.length !== 1) continue;
    usadas.add(candidatas[0].id);
    await prisma.campanhaMarketing.update({
      where: { id: candidatas[0].id },
      data: { metaCampanhaId: meta.metaCampanhaId },
    });
    ligadas += 1;
  }
  return ligadas;
}

async function contaPrincipalId() {
  const conta = await prisma.contaFinanceira.findFirst({
    where: { principal: true, status: "Ativa" },
    select: { id: true },
  });
  return conta?.id ?? null;
}

export type ResultadoGastoMeta = { criados: number; atualizados: number; removidos: number; semConta: boolean };

export const IMPOSTO_META_PADRAO = 12.15;

/** Percentual de impostos da Meta (Configuracoes). Fora de 0 a 50: usa o padrao. */
export function percentualImpostoValido(valor: unknown) {
  const numero = Number(valor);
  return Number.isFinite(numero) && numero >= 0 && numero < 50 ? numero : IMPOSTO_META_PADRAO;
}

/** Gasto da API (sem impostos) -> custo real com impostos, e a parte do imposto. */
export function custoComImposto(gasto: number, percentual: number) {
  const anuncio = Math.round(gasto * 100) / 100;
  const total = Math.round((anuncio / (1 - percentual / 100)) * 100) / 100;
  return { anuncio, imposto: Math.round((total - anuncio) * 100) / 100, total };
}

async function percentualImpostoMeta() {
  const configuracao = await prisma.configuracaoClinica
    .findFirst({ select: { metaImpostoPercentual: true } })
    .catch(() => null);
  return percentualImpostoValido(configuracao?.metaImpostoPercentual ?? IMPOSTO_META_PADRAO);
}

/**
 * Lanca (ou atualiza) uma saida paga por dia para cada campanha ligada a Meta,
 * de 01/12/2026 em diante. Nunca duplica (chave unica por campanha + dia).
 * Lancamento cancelado no Financeiro continua cancelado.
 */
export async function aplicarGastoMeta(): Promise<ResultadoGastoMeta> {
  const resultado: ResultadoGastoMeta = { criados: 0, atualizados: 0, removidos: 0, semConta: false };

  const campanhas = await prisma.campanhaMarketing.findMany({
    where: { metaCampanhaId: { not: null } },
    select: { id: true, nome: true, metaCampanhaId: true },
  });
  const idsLigados = new Set(campanhas.map((campanha) => campanha.id));

  // Campanha que foi desligada da Meta: tira os lancamentos automaticos dela.
  const orfaos = await prisma.lancamento.findMany({
    where: { chaveGasto: { startsWith: PREFIXO_CHAVE }, statusPagamento: { not: "Cancelado" } },
    select: { id: true, campanhaId: true },
  });
  for (const item of orfaos) {
    if (item.campanhaId && idsLigados.has(item.campanhaId)) continue;
    await prisma.lancamento.delete({ where: { id: item.id } });
    resultado.removidos += 1;
  }
  if (campanhas.length === 0) return resultado;

  const contaId = await contaPrincipalId();
  if (!contaId) {
    resultado.semConta = true;
    return resultado;
  }
  const percentual = await percentualImpostoMeta();

  for (const campanha of campanhas) {
    const prefixo = `${PREFIXO_CHAVE}${campanha.id}:`;
    const [dias, existentes] = await Promise.all([
      prisma.gastoMetaDia.findMany({
        where: { metaCampanhaId: campanha.metaCampanhaId!, data: { gte: INICIO_GASTO_META } },
        select: { data: true, custo: true },
      }),
      prisma.lancamento.findMany({
        where: { chaveGasto: { startsWith: prefixo } },
        select: {
          id: true,
          chaveGasto: true,
          valor: true,
          impostoIncluido: true,
          statusPagamento: true,
          descricao: true,
        },
      }),
    ]);

    const porChave = new Map(existentes.map((item) => [item.chaveGasto as string, item]));
    const comGasto = new Set<string>();

    for (const dia of dias) {
      if (dia.data < INICIO_GASTO_META) continue;
      const chave = `${prefixo}${dia.data}`;
      const existente = porChave.get(chave);
      // O gasto da API vem sem os impostos da Meta: o lancamento e o custo real.
      const { anuncio, imposto, total: valor } = custoComImposto(dia.custo, percentual);
      if (anuncio <= 0) continue;
      comGasto.add(chave);
      const descricao = `Meta Ads · ${campanha.nome} · ${diaFormatado(dia.data)}`;

      if (existente) {
        if (existente.statusPagamento === "Cancelado") continue;
        if (
          existente.valor !== valor ||
          existente.impostoIncluido !== imposto ||
          existente.descricao !== descricao
        ) {
          await prisma.lancamento.update({
            where: { id: existente.id },
            data: { valor, valorLiquido: valor, impostoIncluido: imposto, descricao },
          });
          resultado.atualizados += 1;
        }
        continue;
      }

      await prisma.lancamento.create({
        data: {
          descricao,
          valor,
          valorLiquido: valor,
          tipo: "SAIDA",
          categoria: "Marketing",
          data: dataDoDia(dia.data),
          statusPagamento: "Pago",
          origem: ORIGEM_GASTO_META,
          campanhaId: campanha.id,
          contaFinanceiraId: contaId,
          chaveGasto: chave,
          impostoIncluido: imposto,
          observacoes: "Gasto do dia nos anúncios da Meta (Instagram/Facebook) com os impostos da Meta, lançado automaticamente.",
        },
      });
      resultado.criados += 1;
    }

    // Dia que deixou de ter gasto (ou campanha trocada): tira o automatico.
    for (const item of existentes) {
      const chave = item.chaveGasto as string;
      if (comGasto.has(chave) || item.statusPagamento === "Cancelado") continue;
      await prisma.lancamento.delete({ where: { id: item.id } });
      resultado.removidos += 1;
    }
  }

  return resultado;
}

/**
 * Gastos da Meta lancados A MAO (ex.: novembro/2026, ou "Lancar custo" numa
 * campanha do Instagram): o valor digitado e o do anuncio, sem os impostos da
 * Meta. Soma o imposto com a mesma regra do automatico. Nunca duplica: guarda
 * a parte do imposto (impostoIncluido) e, se o percentual mudar, recalcula a
 * partir do valor do anuncio. Google Ads e outros canais nao sao tocados.
 */
export async function aplicarImpostoMetaManuais(opcoes: { campanhaId?: number } = {}) {
  const resultado = { atualizados: 0 };
  const campanhas = await prisma.campanhaMarketing.findMany({
    where: opcoes.campanhaId ? { id: opcoes.campanhaId } : undefined,
    select: { id: true, nome: true, canal: true, metaCampanhaId: true },
  });
  const idsMeta = campanhas
    .filter((campanha) => campanha.metaCampanhaId || campanhaEhInstagram(campanha))
    .map((campanha) => campanha.id);
  if (idsMeta.length === 0) return resultado;

  const percentual = await percentualImpostoMeta();
  const manuais = await prisma.lancamento.findMany({
    where: {
      campanhaId: { in: idsMeta },
      tipo: "SAIDA",
      chaveGasto: null,
      statusPagamento: { not: "Cancelado" },
    },
    select: { id: true, valor: true, impostoIncluido: true, observacoes: true },
  });

  for (const item of manuais) {
    const base = item.impostoIncluido != null ? item.valor - item.impostoIncluido : item.valor;
    if (base <= 0) continue;
    const { imposto, total } = custoComImposto(base, percentual);
    if (item.impostoIncluido === imposto && item.valor === total) continue;
    const aviso = "Valor com os impostos da Meta somados (o valor lançado era o do anúncio).";
    await prisma.lancamento.update({
      where: { id: item.id },
      data: {
        valor: total,
        valorLiquido: total,
        impostoIncluido: imposto,
        observacoes: item.observacoes?.includes(aviso)
          ? item.observacoes
          : [item.observacoes, aviso].filter(Boolean).join(" "),
      },
    });
    resultado.atualizados += 1;
  }

  if (resultado.atualizados > 0) {
    await prisma.auditoria
      .create({
        data: {
          modulo: "Financeiro",
          acao: "Impostos da Meta nos gastos lançados à mão",
          entidade: "Lancamento",
          usuario: "Sistema",
          detalhes: `${resultado.atualizados} lançamento(s) de gasto da Meta atualizados com ${percentual}% de impostos.`,
        },
      })
      .catch(() => undefined);
  }
  return resultado;
}

/* --------------------------------------------------------- rodada diaria */

async function gravarStatus(dados: {
  ultimaTentativa?: Date;
  ultimoSucesso?: Date;
  erroTipo?: string | null;
  erro?: string | null;
  tokenVenceEm?: Date | null;
}) {
  await prisma.sincronizacaoMeta.upsert({ where: { id: 1 }, create: { id: 1, ...dados }, update: dados });
}

export type ResultadoSincronizacao =
  | { rodou: false; motivo: string }
  | { rodou: true; ok: true; dias: number; ligadas: number; lancamentos: ResultadoGastoMeta }
  | { rodou: true; ok: false; erro: string };

/**
 * Busca o gasto da Meta uma vez por dia (depois das 6h). Depois de uma falha,
 * tenta de novo so 3 horas depois. "forcar" ignora essas travas (botao
 * "Buscar agora").
 */
export async function sincronizarGastoMeta(
  opcoes: { forcar?: boolean; agora?: Date; fetcher?: typeof fetch } = {},
): Promise<ResultadoSincronizacao> {
  if (!buscaMetaConfigurada()) return { rodou: false, motivo: "sem chave" };
  const agora = opcoes.agora ?? new Date();
  const fetcher = opcoes.fetcher ?? fetch;
  const hoje = diaDe(agora);

  if (!opcoes.forcar) {
    if (horaSaoPaulo(agora) < HORA_MINIMA) return { rodou: false, motivo: "cedo" };
    const status = await prisma.sincronizacaoMeta.findUnique({ where: { id: 1 } });
    if (status?.ultimoSucesso && diaDe(status.ultimoSucesso) === hoje) return { rodou: false, motivo: "já buscou hoje" };
    if (
      status?.ultimaTentativa &&
      status.erro &&
      agora.getTime() - status.ultimaTentativa.getTime() < ESPERA_APOS_FALHA_MS
    ) {
      return { rodou: false, motivo: "esperando para tentar de novo" };
    }
  }

  const fim = somarDias(hoje, -1);
  const janela = somarDias(hoje, -JANELA_DIAS);
  const inicio = janela > INICIO_GASTO_META ? janela : INICIO_GASTO_META;

  try {
    let dias = 0;
    if (fim >= inicio) {
      const linhas = await buscarGastoNaMeta(inicio, fim, fetcher);
      await salvarGastoMeta(linhas, inicio, fim);
      dias = linhas.length;
    }
    const ligadas = await ligarCampanhasPeloNome();
    const lancamentos = await aplicarGastoMeta();
    const tokenVenceEm = await buscarVencimentoDaChave(fetcher);
    await gravarStatus({ ultimaTentativa: agora, ultimoSucesso: agora, erroTipo: null, erro: null, tokenVenceEm });
    await prisma.auditoria
      .create({
        data: {
          modulo: "Marketing",
          acao: "Gasto da Meta buscado",
          entidade: "GastoMetaDia",
          usuario: "Sistema",
          detalhes: `${dias} dia(s) de ${diaFormatado(inicio)} a ${diaFormatado(fim)}. Campanhas ligadas pelo nome: ${ligadas}. Lançamentos: ${lancamentos.criados} novo(s), ${lancamentos.atualizados} atualizado(s), ${lancamentos.removidos} removido(s).${lancamentos.semConta ? " ATENÇÃO: sem conta financeira principal ativa, nada foi lançado." : ""}`,
        },
      })
      .catch(() => undefined);
    return { rodou: true, ok: true, dias, ligadas, lancamentos };
  } catch (falha) {
    const erro = falha instanceof ErroMeta ? falha : new ErroMeta("outro", falha instanceof Error ? falha.message : "Falha ao buscar o gasto da Meta.");
    await gravarStatus({ ultimaTentativa: agora, erroTipo: erro.tipo, erro: erro.message.slice(0, 500) }).catch(() => undefined);
    return { rodou: true, ok: false, erro: erro.message };
  }
}

/* ------------------------------------------------------ aviso no Painel */

export type CampanhaMetaSemLigacao = { metaCampanhaId: string; nome: string; total: number };

/** Campanhas da Meta com gasto desde 01/12/2026 que nao estao ligadas no CRM. */
export async function campanhasMetaSemLigacao(): Promise<CampanhaMetaSemLigacao[]> {
  const [gastos, ligadas] = await Promise.all([
    prisma.gastoMetaDia.groupBy({
      by: ["metaCampanhaId"],
      where: { data: { gte: INICIO_GASTO_META }, custo: { gt: 0 } },
      _sum: { custo: true },
    }),
    prisma.campanhaMarketing.findMany({ where: { metaCampanhaId: { not: null } }, select: { metaCampanhaId: true } }),
  ]);
  const idsLigados = new Set(ligadas.map((item) => item.metaCampanhaId));
  const faltando = gastos.filter((item) => !idsLigados.has(item.metaCampanhaId));
  if (faltando.length === 0) return [];
  const nomes = await prisma.gastoMetaDia.findMany({
    where: { metaCampanhaId: { in: faltando.map((item) => item.metaCampanhaId) } },
    orderBy: { data: "desc" },
    distinct: ["metaCampanhaId"],
    select: { metaCampanhaId: true, campanhaNome: true },
  });
  const nomePorId = new Map(nomes.map((item) => [item.metaCampanhaId, item.campanhaNome]));
  return faltando
    .map((item) => ({
      metaCampanhaId: item.metaCampanhaId,
      nome: nomePorId.get(item.metaCampanhaId) ?? `Campanha ${item.metaCampanhaId}`,
      total: Math.round((item._sum.custo ?? 0) * 100) / 100,
    }))
    .sort((a, b) => b.total - a.total);
}

export type AvisoMeta = {
  problema: { titulo: string; detalhe: string } | null;
  semLigacao: CampanhaMetaSemLigacao[];
  campanhas: { id: number; nome: string }[];
};

/** O que mostrar no Painel do Dono. null = tudo certo (nada aparece). */
export async function obterAvisoMeta(agora: Date = new Date()): Promise<AvisoMeta | null> {
  if (!buscaMetaConfigurada()) return null;
  try {
    const [status, semLigacao] = await Promise.all([
      prisma.sincronizacaoMeta.findUnique({ where: { id: 1 } }),
      campanhasMetaSemLigacao(),
    ]);

    let problema: AvisoMeta["problema"] = null;
    if (status?.erro) {
      problema =
        status.erroTipo === "chave"
          ? { titulo: "Chave da Meta vencida, renovar", detalhe: status.erro }
          : status.erroTipo === "conta"
            ? { titulo: "Conta da Meta errada no Railway", detalhe: status.erro }
            : { titulo: "O gasto da Meta não foi buscado", detalhe: status.erro };
    } else if (status?.ultimoSucesso && agora.getTime() - status.ultimoSucesso.getTime() > 2.5 * 24 * 60 * 60 * 1000) {
      problema = {
        titulo: "O gasto da Meta não é buscado há alguns dias",
        detalhe: `Última busca em ${diaFormatado(diaDe(status.ultimoSucesso))}. Toque em "Buscar agora".`,
      };
    } else if (status?.tokenVenceEm) {
      const dias = Math.ceil((status.tokenVenceEm.getTime() - agora.getTime()) / (24 * 60 * 60 * 1000));
      if (dias <= 7) {
        problema = {
          titulo: dias <= 0 ? "Chave da Meta vencida, renovar" : `Chave da Meta vence em ${dias} dia(s), renovar`,
          detalhe: `Vence em ${diaFormatado(diaDe(status.tokenVenceEm))}. Gere uma chave nova e troque META_ADS_TOKEN no Railway (depois clique em Deploy).`,
        };
      }
    }

    if (!problema && semLigacao.length === 0) return null;

    const campanhas = semLigacao.length
      ? await prisma.campanhaMarketing.findMany({
          where: { metaCampanhaId: null },
          orderBy: [{ status: "asc" }, { nome: "asc" }],
          select: { id: true, nome: true },
          take: 300,
        })
      : [];
    return { problema, semLigacao, campanhas };
  } catch (erro) {
    // Tabela ainda nao criada ou banco ocupado: nao atrapalha o Painel.
    console.error("[meta-ads] aviso", erro);
    return null;
  }
}
