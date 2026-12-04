"use server";

import { requirePermission } from "@/lib/auth";
import { revalidatePath } from "next/cache";

import { agoraSaoPaulo, inicioDia, validadePresente } from "@/lib/aniversario-automatico";
import { prisma } from "@/lib/prisma";
import { enviarPush } from "@/lib/push";
import { enviarAniversarioWhatsapp, finalTelefone, presenteDoAniversario } from "@/lib/whatsapp-api";

/** Manda um aviso de teste para TODOS os aparelhos com avisos ativados. */
export async function testarAvisoTodosAparelhos() {
  const usuario = await requirePermission("configuracoes.gerenciar");
  const enviados = await enviarPush({
    titulo: "Teste de aviso do CRM",
    corpo: `${usuario.nome || "Equipe"} mandou um teste. Se você está lendo isto, este celular recebe os avisos (agendamento novo, cliente quer agendar etc.).`,
    url: "/",
    tag: "teste-todos",
  });
  return { enviados };
}

/**
 * Manda agora a mensagem de aniversario de teste para o celular de teste
 * (WHATSAPP_TELEFONE_TESTE), sem esperar o teste automatico do dia.
 * Limite de 5 por dia para evitar custo por engano.
 */
export async function enviarTesteAniversarioAgora() {
  await requirePermission("configuracoes.gerenciar");
  const destino = (process.env.WHATSAPP_TELEFONE_TESTE || "").trim();
  if (!destino) return { ok: false, mensagem: "Falta o celular de teste (WHATSAPP_TELEFONE_TESTE) no Railway." };

  const agora = new Date();
  const hoje = agoraSaoPaulo(agora);
  const testesHoje = await prisma.whatsappEvento.count({
    where: { tipo: "teste-aniversario", createdAt: { gte: inicioDia(hoje.hojeISO) } },
  });
  if (testesHoje >= 5) return { ok: false, mensagem: "Já foram 5 testes hoje. Tente amanhã." };

  const resultado = await enviarAniversarioWhatsapp({
    clienteId: 0,
    telefone: destino,
    primeiroNome: "Teste",
    presente: presenteDoAniversario(),
    validoAte: validadePresente(agora).curta,
  });
  const acao = resultado.ok ? `enviado (${resultado.template}) pelo botão` : `erro: ${resultado.erro}`;
  await prisma.whatsappEvento
    .create({ data: { tipo: "teste-aniversario", telefone: destino, acao, bruto: "{}" } })
    .catch(() => undefined);
  revalidatePath("/whatsapp-registro");
  return resultado.ok
    ? { ok: true, mensagem: `Mensagem de teste enviada para o celular final ${finalTelefone(destino).slice(-4)}. Toque em "Quero agendar" nela.` }
    : { ok: false, mensagem: `Não saiu: ${resultado.erro}` };
}
