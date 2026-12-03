import { requirePagePermission } from "@/lib/auth";
import { gerarContasFixasPendentes } from "@/lib/contas-fixas";
import { limitesDoMes } from "@/lib/painel-mes";
import { prisma } from "@/lib/prisma";

import FinanceiroClient from "./components/FinanceiroClient";
import type { PeriodoCarregado } from "./types";

type FinanceiroPageProps = {
  searchParams?:
    | Promise<Record<string, string | string[] | undefined>>
    | Record<string, string | string[] | undefined>;
};

const PERIODOS: PeriodoCarregado[] = ["mes", "anterior", "ano", "tudo"];

/**
 * Datas do periodo escolhido (horario de Sao Paulo). Carrega so os
 * lancamentos desse periodo: a tela fica leve mesmo com anos de historico.
 */
function intervalo(periodo: PeriodoCarregado, agora: Date) {
  const { inicio, proximo } = limitesDoMes(agora);
  if (periodo === "mes") return { gte: inicio, lt: proximo };
  if (periodo === "anterior") return { gte: limitesDoMes(new Date(inicio.getTime() - 60 * 60 * 1000)).inicio, lt: inicio };
  if (periodo === "ano") {
    const anoSP = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric" }).format(agora);
    return {
      gte: new Date(`${anoSP}-01-01T00:00:00-03:00`),
      lt: new Date(`${Number(anoSP) + 1}-01-01T00:00:00-03:00`),
    };
  }
  return null;
}

type SaldoPorConta = { conta: number | null; entradas: number; saidas: number };

export default async function FinanceiroPage({ searchParams }: FinanceiroPageProps) {
  await requirePagePermission("financeiro.visualizar");

  const params = searchParams ? await searchParams : {};
  const pedido = Array.isArray(params.periodo) ? params.periodo[0] : params.periodo;
  const periodo: PeriodoCarregado = PERIODOS.includes(pedido as PeriodoCarregado) ? (pedido as PeriodoCarregado) : "mes";
  const agora = new Date();
  const datas = intervalo(periodo, agora);
  const mesAtual = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
  }).format(agora);

  // Lanca sozinho as contas fixas do mes que ainda faltam (nunca duplica).
  await gerarContasFixasPendentes();

  const incluirRelacoes = {
    contaFinanceira: { select: { id: true, nome: true } },
    campanha: { select: { id: true, nome: true } },
    venda: { select: { id: true, situacao: true } },
  } as const;

  const [lancamentos, contasFixasLancamentos, saldos, contasBase, formasPagamento, campanhas, clientes, contasFixas] =
    await Promise.all([
      prisma.lancamento.findMany({
        where: datas ? { data: datas } : {},
        include: incluirRelacoes,
        orderBy: [{ data: "desc" }, { createdAt: "desc" }],
      }),
      // Contas fixas: as que faltam pagar (inclusive atrasadas) e as pagas do
      // mes - independente do periodo escolhido na lista.
      prisma.lancamento.findMany({
        where: {
          contaFixaId: { not: null },
          OR: [
            { competencia: mesAtual },
            { statusPagamento: { in: ["Pendente", "pendente"] }, competencia: { lte: mesAtual } },
          ],
        },
        include: incluirRelacoes,
        orderBy: [{ data: "desc" }],
      }),
      // Saldo de cada conta (todo o historico), somado pelo banco: nao precisa
      // trazer os lancamentos antigos para a tela.
      prisma.$queryRaw<SaldoPorConta[]>`
        SELECT l."contaFinanceiraId" AS conta,
          COALESCE(SUM(CASE WHEN l."tipo" = 'ENTRADA'
            THEN COALESCE(l."valorLiquido", l."valor" - COALESCE(l."taxaPagamento", 0)) ELSE 0 END), 0)::float8 AS entradas,
          COALESCE(SUM(CASE WHEN l."tipo" = 'SAIDA' THEN l."valor" ELSE 0 END), 0)::float8 AS saidas
        FROM "Lancamento" l
        LEFT JOIN "Venda" v ON v."lancamentoId" = l."id"
        WHERE LOWER(TRIM(l."statusPagamento")) = 'pago'
          AND (v."id" IS NULL OR v."situacao" <> 'CANCELADA')
        GROUP BY l."contaFinanceiraId"
      `,
      prisma.contaFinanceira.findMany({
        where: { status: "Ativa" },
        orderBy: [{ principal: "desc" }, { nome: "asc" }],
      }),
      prisma.formaPagamentoConfig.findMany({
        orderBy: [{ ordem: "asc" }, { nome: "asc" }],
      }),
      prisma.campanhaMarketing.findMany({
        orderBy: [{ status: "asc" }, { nome: "asc" }],
        select: { id: true, nome: true, canal: true, status: true },
      }),
      // Lista leve para vincular um lançamento manual a uma cliente (ex.:
      // adiantamento de pacote fechado na avaliação). Mesmo padrão já usado
      // no seletor de cliente da Agenda - so os campos necessarios para a
      // busca, sem o historico de agendamentos.
      prisma.cliente.findMany({
        where: { status: { not: "Inativa" } },
        select: { id: true, nome: true, telefone: true, whatsapp: true },
        orderBy: { nome: "asc" },
      }),
      prisma.contaFixa.findMany({
        orderBy: [{ status: "asc" }, { diaVencimento: "asc" }, { nome: "asc" }],
      }),
    ]);

  const saldoPorConta = new Map(saldos.map((linha) => [linha.conta, linha]));
  const saldoRealizado = saldos.reduce((total, linha) => total + Number(linha.entradas) - Number(linha.saidas), 0);

  const contas = contasBase.map((conta) => {
    const linha = saldoPorConta.get(conta.id);
    const entradasLiquidas = Number(linha?.entradas ?? 0);
    const saidas = Number(linha?.saidas ?? 0);
    const saldoCalculado = conta.saldoInicial + entradasLiquidas - saidas;
    return {
      ...conta,
      entradasLiquidas,
      saidas,
      saldoCalculado,
      diferencaConciliacao:
        conta.saldoBancoInformado === null
          ? null
          : conta.saldoBancoInformado - saldoCalculado,
    };
  });

  return (
    <FinanceiroClient
      lancamentos={lancamentos}
      lancamentosContasFixas={contasFixasLancamentos}
      periodoCarregado={periodo}
      saldoRealizado={saldoRealizado}
      contas={contas}
      formasPagamento={formasPagamento}
      campanhas={campanhas}
      clientes={clientes}
      contasFixas={contasFixas}
    />
  );
}
