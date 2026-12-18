"use server";

import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

// Produtos e kits da tela "Finalizar atendimento": so carregam quando alguem
// toca em Finalizar (antes vinham toda vez que a Agenda abria).
export async function produtosEKitsDaAgenda() {
  await requirePermission("agenda.visualizar");
  const [produtos, kits] = await Promise.all([
    prisma.produto.findMany({
      where: { status: "Ativo" },
      orderBy: [{ nome: "asc" }],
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
      where: { status: "Ativo" },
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
  ]);
  return { produtos, kits };
}
