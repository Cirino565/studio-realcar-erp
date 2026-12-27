import { requirePagePermission } from "@/lib/auth";
import AbasPainelDono from "@/components/layout/AbasPainelDono";
import RelatoriosClient from "./components/RelatoriosClient";
import { prisma } from "@/lib/prisma";
import type { RelatoriosData } from "./types";
import { diaSaoPaulo } from "./retorno";

export default async function RelatoriosPage() {
  await requirePagePermission("relatorios.visualizar");
  const [clientes, agendamentos, lancamentos, produtos, leads, campanhas] =
    await Promise.all([
      prisma.cliente.findMany({ orderBy: { createdAt: "desc" } }),
      prisma.agendamento.findMany({
        include: {
          cliente: {
            select: {
              nome: true,
              telefone: true,
              whatsapp: true,
            },
          },
        },
        orderBy: { data: "desc" },
      }),
      prisma.lancamento.findMany({
        where: {
          statusPagamento: { not: "Cancelado" },
          // Conta fixa ainda nao paga nao e despesa realizada.
          NOT: { tipo: "SAIDA", statusPagamento: "Pendente" },
        },
        orderBy: { data: "desc" },
      }),
      prisma.produto.findMany({
        include: {
          fornecedor: {
            select: {
              nome: true,
            },
          },
        },
        orderBy: { nome: "asc" },
      }),
      prisma.lead.findMany({ orderBy: { createdAt: "desc" } }),
      prisma.campanhaMarketing.findMany({ orderBy: { createdAt: "desc" } }),
    ]);

  // Dados do indicador de retorno (aba Retorno): so o necessario, bem enxuto.
  const [atendidosRetorno, clientesRetorno, vendasRetorno] = await Promise.all([
    prisma.agendamento.findMany({
      where: { status: "Atendido", naturezaAtendimento: { not: "RETORNO" } },
      select: { clienteId: true, procedimento: true, data: true },
      orderBy: { data: "asc" },
    }),
    prisma.cliente.findMany({
      select: {
        id: true,
        origem: true,
        campanhaAquisicao: { select: { nome: true } },
      },
    }),
    prisma.venda.findMany({
      where: { situacao: "ATIVA", clienteId: { not: null } },
      select: { clienteId: true, data: true, valorTotal: true },
    }),
  ]);

  const data: RelatoriosData = {
    clientes: clientes.map((cliente) => ({
      id: cliente.id,
      nome: cliente.nome,
      telefone: cliente.telefone,
      whatsapp: cliente.whatsapp,
      status: cliente.status,
      procedimento: cliente.procedimento,
      valorGasto: cliente.valorGasto,
      ultimaVisita: cliente.ultimaVisita?.toISOString() ?? null,
      createdAt: cliente.createdAt.toISOString(),
    })),
    agendamentos: agendamentos.map((agendamento) => ({
      id: agendamento.id,
      clienteId: agendamento.clienteId,
      clienteNome: agendamento.cliente.nome,
      clienteTelefone: agendamento.cliente.telefone,
      clienteWhatsapp: agendamento.cliente.whatsapp,
      procedimento: agendamento.procedimento,
      data: agendamento.data.toISOString(),
      status: agendamento.status,
    })),
    lancamentos: lancamentos.map((lancamento) => ({
      id: lancamento.id,
      descricao: lancamento.descricao,
      valor: lancamento.valor,
      tipo: lancamento.tipo,
      categoria: lancamento.categoria,
      data: lancamento.data.toISOString(),
    })),
    produtos: produtos.map((produto) => ({
      id: produto.id,
      nome: produto.nome,
      categoria: produto.categoria,
      unidade: produto.unidade,
      quantidade: produto.quantidade,
      estoqueMinimo: produto.estoqueMinimo,
      valorCompra: produto.valorCompra,
      valorVenda: produto.valorVenda,
      status: produto.status,
      fornecedorNome: produto.fornecedor?.nome ?? null,
    })),
    leads: leads.map((lead) => ({
      id: lead.id,
      nome: lead.nome,
      origem: lead.origem,
      interesse: lead.interesse,
      etapa: lead.etapa,
      valorPrevisto: lead.valorPrevisto,
      createdAt: lead.createdAt.toISOString(),
    })),
    campanhas: campanhas.map((campanha) => ({
      id: campanha.id,
      nome: campanha.nome,
      canal: campanha.canal,
      investimento: campanha.investimento,
      leads: campanha.leads,
      status: campanha.status,
      inicio: campanha.inicio?.toISOString() ?? null,
      fim: campanha.fim?.toISOString() ?? null,
    })),
    retorno: {
      visitas: atendidosRetorno.map((item) => ({
        clienteId: item.clienteId,
        dia: diaSaoPaulo(item.data),
        procedimento: item.procedimento,
      })),
      clientes: clientesRetorno.map((item) => ({
        id: item.id,
        origem: item.origem,
        campanha: item.campanhaAquisicao?.nome ?? null,
      })),
      vendas: vendasRetorno.flatMap((item) =>
        item.clienteId === null
          ? []
          : [
              {
                clienteId: item.clienteId,
                dia: diaSaoPaulo(item.data),
                valor: item.valorTotal,
              },
            ],
      ),
    },
  };

  return (
    <div className="min-w-0 space-y-4">
      <AbasPainelDono ativa="relatorios" />
      <RelatoriosClient data={data} />
    </div>
  );
}
