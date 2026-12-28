"use server";

import { revalidatePath } from "next/cache";

import { requirePermission } from "@/lib/auth";
import { juntarEnsinadas, lerEnsinadas, limparEnsinadas, MAX_ENSINADAS } from "@/lib/conhecimento-ia";
import { guardarInstrucoes, lerInstrucoes } from "@/lib/instrucoes-ia";
import { prisma } from "@/lib/prisma";

/** Configuracoes > Mensagens > Atendente virtual: liga/desliga e instrucoes. */
export async function salvarAtendenteVirtual(dados: { ativo: boolean; instrucoes: string; horarios?: string }) {
  const usuario = await requirePermission("configuracoes.gerenciar");
  const instrucoesNovas = String(dados.instrucoes ?? "").trim().slice(0, 15000);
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
  const existente = await prisma.configuracaoClinica.findFirst({ select: { id: true, atendimentoIaInstrucoes: true } });
  // As perguntas ensinadas ficam no mesmo texto: salvar as instrucoes nao apaga elas.
  const ensinadas = lerEnsinadas(existente?.atendimentoIaInstrucoes);
  const instrucoes =
    (ensinadas.length && instrucoesNovas.startsWith("{")
      ? juntarEnsinadas(instrucoesNovas, ensinadas)
      : instrucoesNovas) || null;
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

/** Configuracoes > Mensagens > Ensinar a atendente: perguntas e respostas da equipe. */
export async function salvarPerguntasEnsinadas(lista: { p: string; r: string }[]) {
  const usuario = await requirePermission("configuracoes.gerenciar");
  const perguntas = limparEnsinadas(Array.isArray(lista) ? lista.slice(0, MAX_ENSINADAS) : []);
  const existente = await prisma.configuracaoClinica.findFirst({ select: { id: true, atendimentoIaInstrucoes: true } });
  // Mantem as instrucoes como estao (texto antigo vira JSON sem perder nada).
  const base = guardarInstrucoes(lerInstrucoes(existente?.atendimentoIaInstrucoes));
  const texto = juntarEnsinadas(base, perguntas);
  if (existente) {
    await prisma.configuracaoClinica.update({ where: { id: existente.id }, data: { atendimentoIaInstrucoes: texto } });
  } else {
    await prisma.configuracaoClinica.create({ data: { atendimentoIaInstrucoes: texto } });
  }
  await prisma.auditoria.create({
    data: {
      modulo: "Configurações",
      acao: "Atendente virtual: perguntas ensinadas",
      entidade: "ConfiguracaoClinica",
      entidadeId: String(existente?.id ?? ""),
      usuario: usuario.email,
      detalhes: `${perguntas.length} pergunta(s) ensinada(s).`,
    },
  });
  revalidatePath("/configuracoes");
  return { ok: true as const, quantas: perguntas.length };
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

/** Configuracoes > Mensagens: a atendente oferece (ou nao) horario para hoje. */
export async function salvarOfereceHoje(valor: boolean) {
  const usuario = await requirePermission("configuracoes.gerenciar");
  const oferece = Boolean(valor);
  const existente = await prisma.configuracaoClinica.findFirst({ select: { id: true } });
  const id = existente?.id ?? (await prisma.configuracaoClinica.create({ data: {}, select: { id: true } })).id;
  await prisma.$executeRaw`UPDATE "ConfiguracaoClinica" SET "atendimentoIaOfereceHoje" = ${oferece} WHERE "id" = ${id}`;
  await prisma.auditoria
    .create({
      data: {
        modulo: "Configurações",
        acao: oferece ? "Atendente virtual: oferece horário para hoje" : "Atendente virtual: não oferece horário para hoje",
        entidade: "ConfiguracaoClinica",
        entidadeId: String(id),
        usuario: usuario.email,
        detalhes: oferece ? "Ligado." : "Desligado.",
      },
    })
    .catch(() => undefined);
  revalidatePath("/configuracoes");
  return { ok: true as const, oferece };
}
