"use server";

import { revalidatePath } from "next/cache";

import { canAccess, requireCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const ORIGENS_RAPIDAS = ["Google", "Instagram", "Indicação", "Espontâneo", "Retorno", "Outro"];

/**
 * Seletor rapido "Origem nao informada" (atendimento/venda). So grava se a
 * cliente ainda estiver sem origem: nunca troca uma origem ja preenchida.
 */
export async function definirOrigemCliente(clienteId: number, origem: string) {
  const usuario = await requireCurrentUser();
  if (!["agenda.gerenciar", "financeiro.gerenciar", "clientes.gerenciar"].some((chave) => canAccess(usuario, chave))) {
    throw new Error("Acesso negado para esta operação.");
  }
  if (!ORIGENS_RAPIDAS.includes(origem)) return { ok: false };
  const resultado = await prisma.cliente.updateMany({
    where: { id: Number(clienteId), OR: [{ origem: null }, { origem: "" }] },
    data: { origem },
  });
  if (resultado.count > 0) {
    await prisma.auditoria
      .create({
        data: {
          modulo: "Clientes",
          acao: "Origem preenchida na hora",
          entidade: "Cliente",
          entidadeId: String(clienteId),
          usuario: usuario.nome || usuario.email || "Usuário",
          detalhes: `Origem: ${origem}`,
        },
      })
      .catch(() => undefined);
    revalidatePath(`/clientes/${clienteId}`);
  }
  return { ok: resultado.count > 0 };
}
