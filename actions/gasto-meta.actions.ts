"use server";

import { revalidatePath } from "next/cache";

import { requirePermission } from "@/lib/auth";
import { aplicarGastoMeta, sincronizarGastoMeta } from "@/lib/gasto-meta-ads";
import { prisma } from "@/lib/prisma";

function revalidar() {
  revalidatePath("/painel-dono");
  revalidatePath("/marketing");
  revalidatePath("/financeiro");
  revalidatePath("/gestao");
  revalidatePath("/relatorios");
  revalidatePath("/");
}

async function exigirPermissoes() {
  const usuario = await requirePermission("marketing.gerenciar");
  await requirePermission("financeiro.gerenciar");
  return usuario;
}

/** Liga uma campanha da Meta a uma campanha do CRM e lanca o gasto dela. */
export async function ligarCampanhaMeta(dados: { metaCampanhaId: string; campanhaId: number }) {
  const usuario = await exigirPermissoes();
  const metaCampanhaId = String(dados.metaCampanhaId ?? "").trim();
  if (!/^\d{1,30}$/.test(metaCampanhaId)) throw new Error("Campanha da Meta inválida.");
  const campanha = await prisma.campanhaMarketing.findUnique({
    where: { id: Number(dados.campanhaId) },
    select: { id: true, nome: true },
  });
  if (!campanha) throw new Error("Escolha a campanha do CRM.");

  await prisma.$transaction([
    prisma.campanhaMarketing.updateMany({
      where: { metaCampanhaId, NOT: { id: campanha.id } },
      data: { metaCampanhaId: null },
    }),
    prisma.campanhaMarketing.update({ where: { id: campanha.id }, data: { metaCampanhaId } }),
  ]);
  const resultado = await aplicarGastoMeta();
  await prisma.auditoria.create({
    data: {
      modulo: "Marketing",
      acao: "Ligou campanha da Meta",
      entidade: "CampanhaMarketing",
      entidadeId: String(campanha.id),
      usuario: usuario.nome || usuario.email || "Usuário",
      detalhes: `Meta ${metaCampanhaId} -> ${campanha.nome}. Lançamentos: ${resultado.criados} novo(s).`,
    },
  });
  revalidar();
  return { ok: true as const, ...resultado };
}

/** Botao "Buscar agora" (por exemplo, depois de renovar a chave). */
export async function buscarGastoMetaAgora() {
  await exigirPermissoes();
  const resultado = await sincronizarGastoMeta({ forcar: true });
  revalidar();
  if (!resultado.rodou) return { ok: false as const, mensagem: "A chave da Meta não está no Railway." };
  if (!resultado.ok) return { ok: false as const, mensagem: resultado.erro };
  return {
    ok: true as const,
    mensagem: `Gasto da Meta atualizado: ${resultado.lancamentos.criados} lançamento(s) novo(s), ${resultado.lancamentos.atualizados} atualizado(s).`,
  };
}
