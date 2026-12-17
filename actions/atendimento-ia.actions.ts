"use server";

import { revalidatePath } from "next/cache";

import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

/** Configuracoes > Mensagens > Atendente virtual: liga/desliga e instrucoes. */
export async function salvarAtendenteVirtual(dados: { ativo: boolean; instrucoes: string; horarios?: string }) {
  const usuario = await requirePermission("configuracoes.gerenciar");
  const instrucoes = String(dados.instrucoes ?? "").trim().slice(0, 15000) || null;
  const ativo = Boolean(dados.ativo);
  const horarios =
    dados.horarios === undefined
      ? undefined
      : String(dados.horarios)
          .split(/[,;\s]+/)
          .map((item) => item.trim())
          .filter(Boolean)
          .join(",")
          .slice(0, 200);
  const existente = await prisma.configuracaoClinica.findFirst({ select: { id: true } });
  if (existente) {
    await prisma.configuracaoClinica.update({
      where: { id: existente.id },
      data: {
        atendimentoIaAtivo: ativo,
        atendimentoIaInstrucoes: instrucoes,
        ...(horarios !== undefined ? { atendimentoIaHorarios: horarios } : {}),
      },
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

/** Tira as pausas de 12 horas: a atendente volta a responder todas as conversas. */
export async function voltarAResponderTodas() {
  const usuario = await requirePermission("configuracoes.gerenciar");
  const { liberarConversasPausadas } = await import("@/lib/atendimento-ia");
  const quantas = await liberarConversasPausadas();
  await prisma.auditoria.create({
    data: {
      modulo: "Configurações",
      acao: "Atendente virtual: voltou a responder todas",
      entidade: "AtendimentoIaConversa",
      entidadeId: "",
      usuario: usuario.email,
      detalhes: `${quantas} conversa(s) pausada(s) liberada(s).`,
    },
  });
  revalidatePath("/configuracoes");
  return { ok: true as const, quantas };
}
