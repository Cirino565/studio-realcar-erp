import { prisma } from "@/lib/prisma";
import type { ItemDetalhe, Numero } from "@/lib/painel-dono";
import type { ComoEstaOMes } from "@/lib/painel-mes-resumo";

export type { ComoEstaOMes } from "@/lib/painel-mes-resumo";

/**
 * "Como esta o mes" (topo do Painel do Dono): sempre o mes atual, em caixa.
 *
 *  - Ja entrou        = receitas pagas do mes ate agora;
 *  - Contas do mes    = despesas pagas do mes + taxas da maquininha + o que
 *                       falta pagar (vencendo no mes, e atrasadas de antes);
 *  - Ja marcado       = horarios marcados daqui ate o fim do mes (valor menos
 *                       o sinal ja pago, que ja esta em "Ja entrou");
 *  - A receber        = vendas lancadas como pendentes (fiado);
 *  - Media por atendimento (ultimos 90 dias) para traduzir o que falta em
 *    numero de clientes.
 *
 * Quatro consultas pequenas, so do mes (nao carrega o historico).
 */


const FUSO = "America/Sao_Paulo";
const UM_DIA = 24 * 60 * 60 * 1000;
const MESES = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];

const arred = (valor: number) => Math.round(valor * 100) / 100;
const minusculo = (texto?: string | null) => (texto ?? "").trim().toLowerCase();

function numero(itens: ItemDetalhe[]): Numero {
  return {
    valor: arred(itens.reduce((soma, item) => soma + (item.valor ?? 0), 0)),
    itens: [...itens].sort((a, b) => (b.data ?? "").localeCompare(a.data ?? "")),
  };
}

function diaMes(data: Date) {
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: FUSO }).format(data);
}

function diaHora(data: Date) {
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: FUSO,
  }).format(data);
}

/** Inicio do mes atual e do proximo, no horario de Sao Paulo. */
export function limitesDoMes(agora: Date) {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: FUSO,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(agora);
  const ano = Number(partes.find((p) => p.type === "year")?.value);
  const mes = Number(partes.find((p) => p.type === "month")?.value);
  const dia = Number(partes.find((p) => p.type === "day")?.value);
  const doisDigitos = (n: number) => String(n).padStart(2, "0");
  const anoSeguinte = mes === 12 ? ano + 1 : ano;
  const mesSeguinte = mes === 12 ? 1 : mes + 1;
  const inicio = new Date(`${ano}-${doisDigitos(mes)}-01T00:00:00-03:00`);
  const proximo = new Date(`${anoSeguinte}-${doisDigitos(mesSeguinte)}-01T00:00:00-03:00`);
  const inicioHoje = new Date(`${ano}-${doisDigitos(mes)}-${doisDigitos(dia)}T00:00:00-03:00`);
  return {
    inicio,
    proximo,
    inicioHoje,
    mesLabel: MESES[mes - 1],
    diasRestantes: Math.max(0, Math.round((proximo.getTime() - inicioHoje.getTime()) / UM_DIA) - 1),
  };
}

export async function obterComoEstaOMes(agora: Date = new Date()): Promise<ComoEstaOMes> {
  const { inicio, proximo, inicioHoje, mesLabel, diasRestantes } = limitesDoMes(agora);

  const [lancamentosMes, pendentes, horarios, media] = await Promise.all([
    // Tudo que foi lancado no mes (entradas e saidas), menos cancelados.
    prisma.lancamento.findMany({
      where: { data: { gte: inicio, lt: proximo }, statusPagamento: { notIn: ["Cancelado", "cancelado"] } },
      select: {
        id: true,
        descricao: true,
        valor: true,
        taxaPagamento: true,
        tipo: true,
        categoria: true,
        statusPagamento: true,
        data: true,
        clienteId: true,
        venda: { select: { situacao: true } },
      },
    }),
    // Contas ainda nao pagas que vencem ate o fim do mes (inclui atrasadas de
    // meses anteriores) e vendas pendentes (a receber).
    prisma.lancamento.findMany({
      where: {
        statusPagamento: { notIn: ["Pago", "pago", "Cancelado", "cancelado"] },
        OR: [{ vencimento: { lt: proximo } }, { vencimento: null, data: { lt: proximo } }],
      },
      select: { id: true, descricao: true, valor: true, tipo: true, categoria: true, data: true, vencimento: true, venda: { select: { situacao: true } } },
    }),
    // Horarios marcados daqui ate o fim do mes.
    prisma.agendamento.findMany({
      where: {
        data: { gte: agora, lt: proximo },
        status: { notIn: ["Cancelado", "Faltou", "Atendido"] },
        naturezaAtendimento: { not: "RETORNO" },
        OR: [{ preReserva: null }, { preReserva: { not: "LIBERADA" } }],
      },
      select: {
        id: true,
        data: true,
        valor: true,
        procedimento: true,
        sinalPago: true,
        valorSinal: true,
        clienteId: true,
        cliente: { select: { nome: true } },
      },
    }),
    // Media do que cada atendimento deixa (ultimos 90 dias).
    prisma.venda.aggregate({
      where: {
        data: { gte: new Date(agora.getTime() - 90 * UM_DIA), lt: agora },
        situacao: { not: "CANCELADA" },
        statusPagamento: "Pago",
        agendamentoId: { not: null },
        valorTotal: { gt: 0 },
      },
      _sum: { valorTotal: true },
      _count: { _all: true },
    }),
  ]);

  const ativo = (item: { venda: { situacao: string } | null }) => item.venda?.situacao !== "CANCELADA";
  const iso = (data: Date) => data.toISOString();

  const entradasPagas = lancamentosMes.filter(
    (item) => item.tipo === "ENTRADA" && minusculo(item.statusPagamento) === "pago" && ativo(item) && item.data <= agora,
  );
  const entrou = numero(
    entradasPagas.map((item) => ({
      id: `e-${item.id}`,
      data: iso(item.data),
      titulo: item.descricao,
      detalhe: item.categoria,
      valor: item.valor,
      href: item.clienteId ? `/clientes/${item.clienteId}` : null,
    })),
  );

  const contasPagas = numero([
    ...lancamentosMes
      .filter((item) => item.tipo === "SAIDA" && minusculo(item.statusPagamento) === "pago" && ativo(item))
      .map((item) => ({
        id: `s-${item.id}`,
        data: iso(item.data),
        titulo: item.descricao,
        detalhe: item.categoria ? `${item.categoria} · paga em ${diaMes(item.data)}` : `Paga em ${diaMes(item.data)}`,
        valor: item.valor,
        href: "/financeiro",
      })),
    ...entradasPagas
      .filter((item) => item.taxaPagamento > 0)
      .map((item) => ({
        id: `t-${item.id}`,
        data: iso(item.data),
        titulo: `Taxa da maquininha · ${item.descricao}`,
        detalhe: "Descontada do recebimento",
        valor: item.taxaPagamento,
        href: null,
      })),
  ]);

  const contasPendentes = pendentes
    .filter((item) => item.tipo === "SAIDA" && ativo(item))
    .map((item) => {
      const vence = item.vencimento ?? item.data;
      return { item, vence, atrasada: vence < inicioHoje };
    })
    .sort((a, b) => a.vence.getTime() - b.vence.getTime());

  const contasAPagar = numero(
    contasPendentes.map(({ item, vence, atrasada }) => ({
      id: `a-${item.id}`,
      data: iso(vence),
      titulo: item.descricao,
      detalhe: `${atrasada ? "Atrasada · venceu" : "Vence"} ${diaMes(vence)}${item.categoria ? ` · ${item.categoria}` : ""}`,
      valor: item.valor,
      href: "/financeiro",
    })),
  );

  const proxima = contasPendentes[0];
  const aReceber = numero(
    pendentes
      .filter((item) => item.tipo === "ENTRADA" && ativo(item))
      .map((item) => ({
        id: `r-${item.id}`,
        data: iso(item.vencimento ?? item.data),
        titulo: item.descricao,
        detalhe: `Lançada em ${diaMes(item.data)} como pendente`,
        valor: item.valor,
        href: "/financeiro",
      })),
  );

  const agenda = numero(
    horarios
      .map((item) => {
        const sinal = item.sinalPago ? Math.max(item.valorSinal || 0, 0) : 0;
        const falta = Math.max(arred((item.valor || 0) - sinal), 0);
        return {
          id: `h-${item.id}`,
          data: iso(item.data),
          titulo: item.cliente?.nome ?? "Cliente",
          detalhe: `${diaHora(item.data)} · ${item.procedimento}${sinal > 0 ? ` · sinal de R$ ${sinal.toFixed(2).replace(".", ",")} já pago` : ""}`,
          valor: falta,
          href: item.clienteId ? `/clientes/${item.clienteId}` : null,
        };
      })
      .filter((item) => item.valor > 0),
  );

  const quantidade = media._count._all;
  const mediaAtendimento =
    quantidade >= 3 && media._sum.valorTotal ? arred(media._sum.valorTotal / quantidade) : null;

  return {
    mesLabel,
    diasRestantes,
    entrou,
    contasPagas,
    contasAPagar,
    atrasadas: contasPendentes.filter((linha) => linha.atrasada).length,
    proximaConta: proxima
      ? { titulo: proxima.item.descricao, valor: proxima.item.valor, vence: diaMes(proxima.vence), atrasada: proxima.atrasada }
      : null,
    agenda,
    aReceber,
    mediaAtendimento,
  };
}
