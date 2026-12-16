import { canAccess, isAdminUser, requirePagePermission } from "@/lib/auth";
import { avaliarVendasGoogleAds } from "@/lib/conversoes-marketing";
import { prisma } from "@/lib/prisma";
import VendasClient from "./components/VendasClient";

export default async function VendasPage() {
  const usuario = await requirePagePermission("financeiro.visualizar");

  const [clientes, produtos, kits, vendas, formasPagamento] = await Promise.all([
    prisma.cliente.findMany({
      where: { status: { not: "Inativa" } },
      orderBy: { nome: "asc" },
      select: {
        id: true,
        nome: true,
        telefone: true,
        whatsapp: true,
        campanhaAquisicaoId: true,
        origem: true,
      },
    }),
    prisma.produto.findMany({
      where: { status: "Ativo" },
      orderBy: { nome: "asc" },
      select: {
        id: true,
        nome: true,
        categoria: true,
        unidade: true,
        quantidade: true,
        valorCompra: true,
        valorVenda: true,
        status: true,
      },
    }),
    prisma.kitProduto.findMany({
      where: {
        status: "Ativo",
        itens: {
          every: {
            produto: { status: "Ativo" },
          },
        },
      },
      orderBy: { nome: "asc" },
      include: {
        itens: {
          orderBy: [{ ordem: "asc" }, { id: "asc" }],
          include: {
            produto: {
              select: {
                id: true,
                nome: true,
                categoria: true,
                unidade: true,
                quantidade: true,
                valorCompra: true,
                valorVenda: true,
                status: true,
              },
            },
          },
        },
      },
    }),
    prisma.venda.findMany({
      orderBy: [{ data: "desc" }, { id: "desc" }],
      take: 60,
      include: {
        cliente: { select: { id: true, nome: true } },
        itens: {
          orderBy: { id: "asc" },
          select: {
            id: true,
            tipo: true,
            produtoId: true,
            kitProdutoId: true,
            descricao: true,
            quantidade: true,
            valorUnitario: true,
            custoUnitario: true,
            valorTotal: true,
            custoTotal: true,
            grupoKitId: true,
            kitNomeHistorico: true,
            kitTipoHistorico: true,
            acrescimoUnitario: true,
          },
        },
      },
    }),
    prisma.formaPagamentoConfig.findMany({
      where: { status: "Ativa" },
      orderBy: [{ ordem: "asc" }, { nome: "asc" }],
      select: { id: true, nome: true, taxaPercentual: true, taxaFixa: true, prazoDias: true, status: true },
    }),
  ]);

  // Situacao do envio ao Google Ads de cada venda mostrada. Se der problema
  // aqui, a tela de vendas continua funcionando normalmente, sem o indicador.
  const googleAds = new Map(
    (
      await avaliarVendasGoogleAds({ ids: vendas.map((venda) => venda.id) }).catch(() => ({
        avaliacoes: [],
      }))
    ).avaliacoes.map((item) => [item.vendaId, { status: item.status, motivo: item.motivo }]),
  );

  return (
    <VendasClient
      clientes={clientes}
      produtos={produtos}
      kits={kits}
      formasPagamento={formasPagamento}
      vendas={vendas.map((venda) => ({
        ...venda,
        googleAds: googleAds.get(venda.id),
        data: venda.data.toISOString(),
        canceladaEm: venda.canceladaEm?.toISOString() ?? null,
      }))}
      podeGerenciar={canAccess(usuario, "financeiro.gerenciar")}
      podeAutorizarEstoqueNegativo={isAdminUser(usuario)}
      podeAdministrarVendas={isAdminUser(usuario)}
    />
  );
}
