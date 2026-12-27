import { prisma } from "@/lib/prisma";
import { buscarAtribuicaoPaga, leadTeveCliquePago, movimentoEhDeCliquePago } from "@/lib/atribuicao-campanha";
import { custoDoAtendimento } from "@/lib/custo-atendimento";
import { entradaEhSinal } from "@/lib/receita-campanha";
import {
  calcularMetricasPeriodo,
  gastoBateComGoogle,
  hojeNoFuso,
  limitesDoPeriodo,
  somarDias,
  type MovimentosCampanha,
} from "@/app/(app)/marketing/periodo";

/*
 * Alerta de anuncio que esta dando prejuizo (Painel do Dono e resumo de
 * segunda no WhatsApp). Olha os ultimos 14 dias de cada campanha ATIVA:
 *  - vermelho "Pause este anuncio": anuncio por cliente paga passou do limite
 *    da campanha, ou a sobra com tudo (anuncio, taxas e custo dos
 *    atendimentos) ficou negativa;
 *  - vermelho "Gastou e ninguem fechou": mais de R$ 150 sem cliente paga;
 *  - amarelo "Resultado depende de 1 cliente": uma pessoa trouxe mais da
 *    metade do que a campanha trouxe (mostra quanto daria sem ela);
 *  - amarelo "Chegando no limite": anuncio por cliente acima de 80% do limite.
 * So conta cliente do clique pago (sem as organicas) e o gasto real com
 * impostos (Meta e Google). Calcula UMA vez por dia (fica guardado na memoria
 * do servidor; muda na hora quando alguem troca o limite ou a campanha).
 */

export const LIMITE_PADRAO_POR_CLIENTE = 130;
export const DIAS_DO_ALERTA = 14;
const GASTO_SEM_CLIENTE = 150;
const PERTO_DO_LIMITE = 0.8;
/** O gasto do Google so e conferido a partir daqui (o historico vem desde junho). */
const DESDE_GOOGLE = "2026-06-01";

export type NivelAlerta = "vermelho" | "amarelo";

export type AlertaAnuncio = {
  campanhaId: number;
  campanha: string;
  nivel: NivelAlerta;
  titulo: string;
  motivo: string;
};

export type SituacaoCampanha = "ok" | "atencao" | "pausar" | "sem-gasto";

export type NumerosCampanha = {
  gasto: number;
  clientes: number;
  custoPorCliente: number | null;
  resultado: number;
  agendadas: number;
  /** Clientes do anuncio com horario marcado para frente (sem faltou/desmarcou). */
  agendadasFuturas: number;
  /** Anuncio dividido por pagas + agendadas: quanto cada cliente vai custar se as agendadas vierem. */
  previsaoPorCliente: number | null;
  /** Sinais recebidos no periodo (nao entram em "Entrou" ate o atendimento). */
  sinais: number;
};

export type ResumoCampanhaAlerta = NumerosCampanha & {
  campanhaId: number;
  nome: string;
  canal: string;
  limite: number;
  /** Primeiro dia que entrou na conta (janela de 14 dias ou "medir a partir de"). */
  desde: string;
  /** Data escolhida no card (null = ultimos 14 dias). */
  medirDesde: string | null;
  situacao: SituacaoCampanha;
  /** Campanha do Google cujo gasto no CRM nao bate com o que o Google mandou. */
  googleIncompleto: boolean;
  alertas: AlertaAnuncio[];
};

export type AlertasAnuncios = {
  calculadoEm: string;
  de: string;
  ate: string;
  campanhas: ResumoCampanhaAlerta[];
  alertas: AlertaAnuncio[];
};

declare global {
  var __alertasAnuncios: { dia: string; dados: AlertasAnuncios } | undefined;
}

/** Os alertas de hoje (calcula na primeira vez do dia e guarda). */
export async function obterAlertasAnuncios(agora: Date = new Date()): Promise<AlertasAnuncios> {
  const hoje = hojeNoFuso(agora);
  const guardado = globalThis.__alertasAnuncios;
  if (guardado && guardado.dia === hoje) return guardado.dados;
  const dados = await calcularAlertasAnuncios(agora);
  globalThis.__alertasAnuncios = { dia: hoje, dados };
  return dados;
}

/** Limite ou campanha mudou: a proxima tela recalcula. */
export function esquecerAlertasAnuncios() {
  globalThis.__alertasAnuncios = undefined;
}

export function formatarReais(valor: number) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(valor);
}

export type ConfigAlertaCampanha = { limite: number | null; desde: string | null };

/** Limite e "medir a partir de" de cada campanha (colunas novas: lidas direto do banco). */
export async function configAlertaDasCampanhas(): Promise<Map<number, ConfigAlertaCampanha>> {
  type Linha = { id: number; limite: number | null; desde: string | null };
  const linhas = await prisma
    .$queryRaw<Linha[]>`SELECT "id", "limiteAnuncioPorCliente" AS "limite", "medirAlertaDesde" AS "desde" FROM "CampanhaMarketing"`
    .catch(() => [] as Linha[]);
  return new Map(
    linhas.map((linha) => [
      Number(linha.id),
      {
        limite: linha.limite == null ? null : Number(linha.limite),
        desde: linha.desde && /^\d{4}-\d{2}-\d{2}$/.test(linha.desde) ? linha.desde : null,
      },
    ]),
  );
}

/** Inicio da conta de uma campanha: "medir a partir de" quando e mais recente que a janela. */
export function inicioDaMedicao(janelaDe: string, desde: string | null | undefined) {
  return desde && desde > janelaDe ? desde : janelaDe;
}

function diaCurtoBR(dia: string) {
  return `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
}

export function limiteDaCampanha(valor: number | null | undefined) {
  return valor != null && valor > 0 ? valor : LIMITE_PADRAO_POR_CLIENTE;
}

export type DadosJanela = {
  movimentos: MovimentosCampanha;
  leads: Array<{ campanhaId: number | null; etapa: string; createdAt: Date; cliquePago: boolean; agendadoFuturo: boolean }>;
  clientes: Array<{ id: number; campanhaAquisicaoId: number | null; createdAt: Date; porIndicacao: boolean }>;
  /** Por campanha e cliente: o que a pessoa trouxe (bruto, liquido e custo do atendimento). */
  vendasPorCliente: Array<{
    campanhaId: number;
    clienteId: number | null;
    data: Date;
    bruto: number;
    liquido: number;
    custo: number;
  }>;
  nomes: Map<number, string>;
};

export async function calcularAlertasAnuncios(agora: Date = new Date()): Promise<AlertasAnuncios> {
  return (await calcularComDados(agora)).alertas;
}

async function calcularComDados(
  agora: Date,
): Promise<{ alertas: AlertasAnuncios; dados: DadosJanela | null }> {
  const hoje = hojeNoFuso(agora);
  const de = somarDias(hoje, -(DIAS_DO_ALERTA - 1));
  const [campanhas, limites] = await Promise.all([
    prisma.campanhaMarketing.findMany({
      where: { status: "Ativa" },
      select: { id: true, nome: true, canal: true, googleAdsCampanhaId: true },
      orderBy: { nome: "asc" },
    }),
    configAlertaDasCampanhas(),
  ]);
  if (campanhas.length === 0) {
    return { alertas: { calculadoEm: agora.toISOString(), de, ate: hoje, campanhas: [], alertas: [] }, dados: null };
  }

  // Carrega 14 dias (o resumo da semana usa os ultimos 7 destes).
  const dados = await carregarJanela(
    campanhas.map((campanha) => campanha.id),
    de,
    hoje,
  );
  const googleIncompletos = await conferirGoogle(campanhas, hoje);

  const resumos: ResumoCampanhaAlerta[] = campanhas.map((campanha) => {
    const config = limites.get(campanha.id);
    const limite = limiteDaCampanha(config?.limite);
    // "Medir a partir de": ignora o que aconteceu antes (dentro dos 14 dias).
    const deCampanha = inicioDaMedicao(de, config?.desde);
    const numeros = numerosDaCampanha(campanha.id, deCampanha, hoje, dados);
    const alertas = alertasDaCampanha(campanha, limite, numeros, deCampanha, hoje, dados);
    const googleIncompleto = googleIncompletos.has(campanha.id);
    return {
      campanhaId: campanha.id,
      nome: campanha.nome,
      canal: campanha.canal,
      limite,
      desde: deCampanha,
      medirDesde: config?.desde ?? null,
      ...numeros,
      situacao: alertas.some((alerta) => alerta.nivel === "vermelho")
        ? "pausar"
        : alertas.length > 0
          ? "atencao"
          : numeros.gasto > 0
            ? "ok"
            : "sem-gasto",
      googleIncompleto,
      alertas,
    };
  });

  const alertas = resumos
    .flatMap((resumo) => resumo.alertas)
    .sort((a, b) => (a.nivel === b.nivel ? 0 : a.nivel === "vermelho" ? -1 : 1));
  return { alertas: { calculadoEm: agora.toISOString(), de, ate: hoje, campanhas: resumos, alertas }, dados };
}

export type LinhaDaSemana = NumerosCampanha & {
  nome: string;
  limite: number;
  /** Quando a campanha so conta a partir de uma data dentro da semana. */
  medindoDesde?: string | null;
  situacao: SituacaoCampanha;
  alertas: AlertaAnuncio[];
  googleIncompleto: boolean;
};

/**
 * Resumo da semana passada (segunda a domingo) de cada campanha ativa, com a
 * situacao dos ultimos 14 dias. Recalcula na hora e ja guarda como os
 * alertas do dia.
 */
export async function resumoDaSemana(agora: Date = new Date()): Promise<{ de: string; ate: string; linhas: LinhaDaSemana[] }> {
  const hoje = hojeNoFuso(agora);
  const de = somarDias(hoje, -7);
  const ate = somarDias(hoje, -1);
  const { alertas, dados } = await calcularComDados(agora);
  globalThis.__alertasAnuncios = { dia: hoje, dados: alertas };
  const vazio = { gasto: 0, clientes: 0, custoPorCliente: null, resultado: 0, agendadas: 0, agendadasFuturas: 0, previsaoPorCliente: null, sinais: 0 };
  const linhas = alertas.campanhas.map((campanha) => {
    const deCampanha = inicioDaMedicao(de, campanha.medirDesde);
    return {
    ...(dados && deCampanha <= ate ? numerosDaCampanha(campanha.campanhaId, deCampanha, ate, dados) : vazio),
    medindoDesde: deCampanha > de ? deCampanha : null,
    nome: campanha.nome,
    limite: campanha.limite,
    situacao: campanha.situacao,
    alertas: campanha.alertas,
    googleIncompleto: campanha.googleIncompleto,
    };
  });
  return { de, ate, linhas };
}

/** Numeros de uma campanha num intervalo de dias (dentro da janela carregada). */
export function numerosDaCampanha(campanhaId: number, de: string, ate: string, dados: DadosJanela): NumerosCampanha {
  const { inicio, fim } = limitesDoPeriodo(de, ate);
  const m = calcularMetricasPeriodo({
    campanhaId,
    inicio,
    fim,
    movimentos: dados.movimentos,
    leads: dados.leads,
    clientes: dados.clientes,
  });
  const gasto = arredondar(m.custoReal);
  // Agendadas para frente: lead do clique pago desta campanha (chegou no
  // periodo) com horario marcado que ainda nao aconteceu. Faltou, desmarcou ou
  // cancelou sai da conta na hora.
  const agendadasFuturas = dados.leads.filter((lead) => {
    const tempo = lead.createdAt.getTime();
    return lead.campanhaId === campanhaId && lead.cliquePago && lead.agendadoFuturo && tempo >= inicio && tempo <= fim;
  }).length;
  const pessoas = m.clientes + agendadasFuturas;
  const sinais = m.sinais;
  return {
    gasto,
    clientes: m.clientes,
    custoPorCliente: m.clientes > 0 ? arredondar(m.custoReal / m.clientes) : null,
    resultado: arredondar(m.resultado),
    agendadas: m.agendadas,
    agendadasFuturas,
    previsaoPorCliente: agendadasFuturas > 0 && pessoas > 0 ? arredondar(m.custoReal / pessoas) : null,
    sinais: arredondar(sinais),
  };
}

/** "Se as agendadas vierem: R$ 95,00 por cliente (limite R$ 130,00)." */
export function textoPrevisao(n: NumerosCampanha, limite: number) {
  if (n.previsaoPorCliente === null) return "";
  return `Se as agendadas vierem: ${formatarReais(n.previsaoPorCliente)} por cliente (limite ${formatarReais(limite)}).`;
}

export function alertasDaCampanha(
  campanha: { id: number; nome: string },
  limite: number,
  n: NumerosCampanha,
  de: string,
  ate: string,
  dados: DadosJanela,
): AlertaAnuncio[] {
  const base = { campanhaId: campanha.id, campanha: campanha.nome };
  const janelaPadrao = somarDias(ate, -(DIAS_DO_ALERTA - 1));
  const periodo = de > janelaPadrao ? `desde ${diaCurtoBR(de)}` : `em ${DIAS_DO_ALERTA} dias`;
  const reais = formatarReais;
  const lista: AlertaAnuncio[] = [];

  const previsao = textoPrevisao(n, limite);
  const agendadasTexto = `${n.agendadasFuturas} agendada${n.agendadasFuturas === 1 ? "" : "s"}`;

  if (n.clientes === 0) {
    if (n.gasto > GASTO_SEM_CLIENTE) {
      if (n.agendadasFuturas > 0) {
        // Tem gente marcada: ainda nao da para dizer que ninguem fechou.
        lista.push({
          ...base,
          nivel: "amarelo",
          titulo: "Ainda sem atendimento",
          motivo: `Gastou ${reais(n.gasto)} ${periodo}, ainda sem atendimento, mas com ${agendadasTexto}. ${previsao}`,
        });
      } else {
        lista.push({
          ...base,
          nivel: "vermelho",
          titulo: "Gastou e ninguém fechou",
          motivo: `${reais(n.gasto)} de anúncio ${periodo}, nenhuma cliente paga e ninguém agendado.`,
        });
      }
    }
    return lista;
  }

  const porCliente = n.custoPorCliente ?? 0;
  const passouLimite = porCliente > limite;
  const sobraNegativa = n.gasto > 0 && n.resultado < 0;
  // Passou do limite so por enquanto: com as agendadas fica dentro.
  const agendadasSalvam =
    passouLimite && !sobraNegativa && n.previsaoPorCliente !== null && n.previsaoPorCliente <= limite;
  if (agendadasSalvam) {
    lista.push({
      ...base,
      nivel: "amarelo",
      titulo: "Acima do limite por enquanto",
      motivo: `Cada cliente paga custou ${reais(porCliente)} de anúncio (limite ${reais(limite)}), mas há ${agendadasTexto}. ${previsao}`,
    });
    return lista;
  }
  if (passouLimite || sobraNegativa) {
    const partes: string[] = [];
    if (passouLimite) partes.push(`cada cliente custou ${reais(porCliente)} de anúncio (seu limite é ${reais(limite)})`);
    if (sobraNegativa) partes.push(`depois do anúncio, das taxas e do custo dos atendimentos faltaram ${reais(Math.abs(n.resultado))}`);
    lista.push({
      ...base,
      nivel: "vermelho",
      titulo: "Pause este anúncio",
      motivo: `${primeiraMaiuscula(partes.join("; e "))}. Foram ${reais(n.gasto)} de anúncio e ${n.clientes} cliente${
        n.clientes === 1 ? "" : "s"
      } ${periodo}.${previsao ? ` ${previsao}` : ""}`,
    });
    return lista;
  }

  // Uma pessoa trouxe mais da metade: o "lucro" pode ser sorte.
  const dependencia = maiorCliente(campanha.id, de, ate, dados);
  if (dependencia && n.clientes >= 1) {
    const semEla = arredondar(n.resultado - (dependencia.liquido - dependencia.custo));
    lista.push({
      ...base,
      nivel: "amarelo",
      titulo: "Resultado depende de 1 cliente",
      motivo: `${dependencia.nome} trouxe ${reais(dependencia.bruto)} de ${reais(dependencia.total)} (mais da metade). Com tudo sobrou ${reais(
        n.resultado,
      )}; sem ${dependencia.nome} daria ${reais(semEla)}.`,
    });
  }

  if (porCliente > limite * PERTO_DO_LIMITE) {
    lista.push({
      ...base,
      nivel: "amarelo",
      titulo: "Chegando no limite",
      motivo: `Cada cliente está custando ${reais(porCliente)} de anúncio; o seu limite é ${reais(limite)}.${previsao ? ` ${previsao}` : ""}`,
    });
  }
  return lista;
}

function maiorCliente(campanhaId: number, de: string, ate: string, dados: DadosJanela) {
  const { inicio, fim } = limitesDoPeriodo(de, ate);
  const porCliente = new Map<number, { bruto: number; liquido: number; custo: number }>();
  let total = 0;
  for (const item of dados.vendasPorCliente) {
    const tempo = item.data.getTime();
    if (item.campanhaId !== campanhaId || tempo < inicio || tempo > fim) continue;
    total += item.bruto;
    if (item.clienteId == null) continue;
    const atual = porCliente.get(item.clienteId) ?? { bruto: 0, liquido: 0, custo: 0 };
    atual.bruto += item.bruto;
    atual.liquido += item.liquido;
    atual.custo += item.custo;
    porCliente.set(item.clienteId, atual);
  }
  let maior: { clienteId: number; bruto: number; liquido: number; custo: number } | null = null;
  for (const [clienteId, valores] of porCliente) {
    if (!maior || valores.bruto > maior.bruto) maior = { clienteId, ...valores };
  }
  if (!maior || total <= 0 || maior.bruto <= total / 2) return null;
  const nome = dados.nomes.get(maior.clienteId) ?? "Uma cliente";
  return { ...maior, total, nome: primeiroNome(nome) };
}

/**
 * Vendas, lancamentos e leads das campanhas num intervalo de dias, com as
 * MESMAS regras do card da campanha (clique pago, sinal, custo do
 * atendimento). ids = null: todas as campanhas. Usado tambem pela Gestao.
 */
export async function carregarMovimentosDoPeriodo(ids: number[] | null, de: string, ate: string): Promise<DadosJanela> {
  return carregarJanela(ids, de, ate);
}

// Faltou, desmarcou, cancelou ou ja atendida: nao e agendada para frente.
const STATUS_FORA_DA_AGENDA = new Set(["Atendido", "Cancelado", "Faltou", "Desmarcado", "Remarcado"]);

async function carregarJanela(ids: number[] | null, de: string, ate: string): Promise<DadosJanela> {
  const { inicio, fim } = limitesDoPeriodo(de, ate);
  const inicioDeHoje = new Date(limitesDoPeriodo(hojeNoFuso(), hojeNoFuso()).inicio);
  const daCampanha = ids ? { in: ids } : { not: null };
  const intervalo = { gte: new Date(inicio), lte: new Date(fim) };
  const [{ todos: idsPagos, porIndicacao }, vendas, lancamentos, leads] = await Promise.all([
    buscarAtribuicaoPaga(),
    prisma.venda.findMany({
      where: { campanhaId: daCampanha, situacao: { not: "CANCELADA" }, statusPagamento: "Pago", data: intervalo },
      select: {
        campanhaId: true,
        clienteId: true,
        data: true,
        valorTotal: true,
        totalServicos: true,
        totalProdutos: true,
        taxaPagamento: true,
        valorLiquido: true,
        custoTotal: true,
        itens: {
          where: { tipo: "SERVICO" },
          select: {
            quantidade: true,
            valorTotal: true,
            custoTotal: true,
            procedimentoServico: { select: { custoPadrao: true } },
          },
        },
      },
    }),
    prisma.lancamento.findMany({
      where: { campanhaId: daCampanha, statusPagamento: "Pago", data: intervalo },
      select: {
        campanhaId: true,
        clienteId: true,
        data: true,
        tipo: true,
        categoria: true,
        origem: true,
        valor: true,
        valorLiquido: true,
        taxaPagamento: true,
        impostoIncluido: true,
        venda: { select: { id: true } },
      },
    }),
    prisma.lead.findMany({
      where: { campanhaId: daCampanha, createdAt: intervalo },
      select: {
        campanhaId: true,
        etapa: true,
        createdAt: true,
        gclid: true,
        origem: true,
        agendamento: { select: { data: true, status: true, aguardandoRemarcacao: true } },
      },
    }),
  ]);

  const movimentos: MovimentosCampanha = {
    vendas: vendas.map(({ itens, custoTotal, ...venda }) => ({
      ...venda,
      cliquePago: movimentoEhDeCliquePago(venda.clienteId, idsPagos),
      custoAtendimento: custoDoAtendimento(custoTotal, itens),
    })),
    lancamentos: lancamentos.map((item) => ({
      cliquePago: movimentoEhDeCliquePago(item.clienteId, idsPagos),
      campanhaId: item.campanhaId,
      clienteId: item.clienteId,
      tipo: item.tipo,
      categoria: item.categoria,
      data: item.data,
      valor: item.valor,
      valorLiquido: item.valorLiquido,
      taxaPagamento: item.taxaPagamento,
      impostoIncluido: item.impostoIncluido,
      temVenda: Boolean(item.venda),
      contaNaReceita: !entradaEhSinal(item),
    })),
  };

  // O que cada pessoa trouxe (as mesmas regras do card: clique pago, sem sinal).
  const vendasPorCliente: DadosJanela["vendasPorCliente"] = [];
  for (const venda of movimentos.vendas) {
    if (venda.cliquePago === false || venda.campanhaId == null) continue;
    vendasPorCliente.push({
      campanhaId: venda.campanhaId,
      clienteId: venda.clienteId ?? null,
      data: new Date(venda.data),
      bruto: venda.valorTotal,
      liquido: venda.valorLiquido ?? venda.valorTotal - venda.taxaPagamento,
      custo: Math.max(0, venda.custoAtendimento ?? 0),
    });
  }
  for (const item of movimentos.lancamentos) {
    if (
      item.campanhaId == null ||
      item.tipo !== "ENTRADA" ||
      item.temVenda ||
      item.cliquePago === false ||
      item.contaNaReceita === false
    )
      continue;
    vendasPorCliente.push({
      campanhaId: item.campanhaId,
      clienteId: item.clienteId ?? null,
      data: new Date(item.data),
      bruto: item.valor,
      liquido: item.valorLiquido ?? item.valor - item.taxaPagamento,
      custo: 0,
    });
  }

  const idsClientes = Array.from(
    new Set(vendasPorCliente.map((item) => item.clienteId).filter((id): id is number => id != null)),
  );
  const clientesBase = idsClientes.length
    ? await prisma.cliente.findMany({
        where: { id: { in: idsClientes } },
        select: { id: true, nome: true, campanhaAquisicaoId: true, createdAt: true },
      })
    : [];

  return {
    movimentos,
    leads: leads.map((lead) => ({
      campanhaId: lead.campanhaId,
      etapa: lead.etapa,
      createdAt: lead.createdAt,
      cliquePago: leadTeveCliquePago(lead),
      agendadoFuturo: Boolean(
        lead.agendamento &&
          !lead.agendamento.aguardandoRemarcacao &&
          !STATUS_FORA_DA_AGENDA.has(lead.agendamento.status) &&
          lead.agendamento.data.getTime() >= inicioDeHoje.getTime(),
      ),
    })),
    clientes: clientesBase.map((cliente) => ({
      id: cliente.id,
      campanhaAquisicaoId: cliente.campanhaAquisicaoId,
      createdAt: cliente.createdAt,
      porIndicacao: porIndicacao.has(cliente.id),
    })),
    vendasPorCliente,
    nomes: new Map(clientesBase.map((cliente) => [cliente.id, cliente.nome])),
  };
}

export function ehCampanhaDoGoogle(canal?: string | null) {
  return (canal || "").toLowerCase().includes("google");
}

/**
 * Campanhas do Google cujo gasto no CRM nao bate com o que o Google mandou
 * (desde 01/06/2026 ate ontem), ou que nem estao ligadas ao Google.
 */
async function conferirGoogle(
  campanhas: Array<{ id: number; canal: string; googleAdsCampanhaId: string | null }>,
  hoje: string,
): Promise<Set<number>> {
  const doGoogle = campanhas.filter((campanha) => ehCampanhaDoGoogle(campanha.canal));
  const resultado = new Set<number>();
  if (doGoogle.length === 0) return resultado;
  const ontem = somarDias(hoje, -1);
  for (const campanha of doGoogle) {
    if (!campanha.googleAdsCampanhaId) {
      resultado.add(campanha.id);
      continue;
    }
    const comparacao = await compararGastoGoogle(campanha.id, campanha.googleAdsCampanhaId, ontem).catch(() => null);
    if (comparacao && !gastoBateComGoogle(comparacao.crm, comparacao.google)) resultado.add(campanha.id);
  }
  return resultado;
}

/** Soma do Google x soma do CRM (sem o imposto) nos dias que o Google mandou. */
export async function compararGastoGoogle(campanhaId: number, googleCampanhaId: string, ate: string) {
  const dias = await prisma.gastoGoogleAdsDia.findMany({
    where: { googleCampanhaId, data: { gte: DESDE_GOOGLE, lte: ate } },
    select: { data: true, custo: true },
    orderBy: { data: "asc" },
  });
  if (dias.length === 0) return null;
  const primeiro = dias[0].data;
  const { inicio, fim } = limitesDoPeriodo(primeiro, ate);
  const crm = await prisma.lancamento.aggregate({
    where: {
      campanhaId,
      tipo: "SAIDA",
      statusPagamento: "Pago",
      data: { gte: new Date(inicio), lte: new Date(fim) },
    },
    _sum: { valor: true, impostoIncluido: true },
  });
  const google = dias.reduce((total, dia) => total + dia.custo, 0);
  return {
    google: arredondar(google),
    crm: arredondar((crm._sum.valor ?? 0) - (crm._sum.impostoIncluido ?? 0)),
  };
}

function arredondar(valor: number) {
  return Math.round(valor * 100) / 100;
}

function primeiraMaiuscula(texto: string) {
  return texto ? texto[0].toUpperCase() + texto.slice(1) : texto;
}

function primeiroNome(nome: string) {
  return nome.trim().split(/\s+/)[0] || nome;
}
