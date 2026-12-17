"use server";

import { revalidatePath } from "next/cache";

import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

/** Configuracoes > Mensagens > Atendente virtual: liga/desliga e instrucoes. */
export async function salvarAtendenteVirtual(dados: { ativo: boolean; instrucoes: string }) {
  const usuario = await requirePermission("configuracoes.gerenciar");
  const instrucoes = String(dados.instrucoes ?? "").trim().slice(0, 2000) || null;
  const ativo = Boolean(dados.ativo);
  const existente = await prisma.configuracaoClinica.findFirst({ select: { id: true } });
  if (existente) {
    await prisma.configuracaoClinica.update({
      where: { id: existente.id },
      data: { atendimentoIaAtivo: ativo, atendimentoIaInstrucoes: instrucoes },
    });
  } else {
    await prisma.configuracaoClinica.create({ data: { atendimentoIaAtivo: ativo, atendimentoIaInstrucoes: instrucoes } });
  }
  await prisma.auditoria.create({
    data: {
      modulo: "Configurações",
      acao: ativo ? "Atendente virtual ligada" : "Atendente virtual desligada",
      entidade: "ConfiguracaoClinica",
      entidadeId: String(existente?.id ?? ""),
      usuario: usuario.email,
      detalhes: instrucoes ? `Instruções: ${instrucoes.slice(0, 300)}` : "Sem instruções extras.",
    },
  });
  revalidatePath("/configuracoes");
  return { ok: true as const };
}
