"use server";

import { revalidatePath } from "next/cache";

import { requirePermission } from "@/lib/auth";
import { ORIGEM_WHATSAPP_ORGANICO } from "@/lib/contato-whatsapp";
import { acharPorTelefone } from "@/lib/lead-anuncio-whatsapp";
import { prisma } from "@/lib/prisma";
import { chaveTelefone, formatarTelefoneNacional, telefoneValido } from "@/lib/telefone-chave";
import { ajustarValorPrevistoDoLead } from "@/lib/valor-previsto-lead";

/** "E cliente/lead": o contato vira lead normal (etapa Novo). */
export async function confirmarContatoWhatsapp(id: number) {
  const usuario = await requirePermission("marketing.gerenciar");
  const contato = await prisma.contatoWhatsapp.findUnique({ where: { id: Number(id) } });
  if (!contato || contato.status !== "PENDENTE") return { ok: false, mensagem: "Este contato já foi resolvido." };

  // Pode ter sido cadastrado a mao nesse meio tempo: nao duplica.
  const { lead, cliente } = await acharPorTelefone(contato.telefone);
  if (lead || cliente) {
    await prisma.contatoWhatsapp.update({
      where: { id: contato.id },
      data: { status: "VIROU_LEAD", leadId: lead?.id ?? null },
    });
    revalidatePath("/marketing");
    return { ok: true, mensagem: `${lead?.nome ?? cliente?.nome} já estava no CRM. Nada foi duplicado.` };
  }

  const criado = await prisma.$transaction(async (tx) => {
    const novo = await tx.lead.create({
      data: {
        nome: contato.nome,
        telefone: contato.telefone,
        origem: ORIGEM_WHATSAPP_ORGANICO,
        etapa: "Novo",
        valorPrevisto: 0,
        chamouWhatsapp: "Chamou",
        primeiraMensagemEm: contato.primeiraMensagemEm,
        ultimaMensagemEm: contato.ultimaMensagemEm,
        ultimoContatoEm: contato.ultimaMensagemEm,
      },
      select: { id: true },
    });
    await tx.leadInteracao.create({
      data: {
        leadId: novo.id,
        tipo: "Criação",
        descricao: `Chamou no WhatsApp sem anúncio (orgânico). Confirmado como lead por ${usuario.nome || usuario.email}.`,
      },
    });
    await tx.contatoWhatsapp.update({ where: { id: contato.id }, data: { status: "VIROU_LEAD", leadId: novo.id } });
    await ajustarValorPrevistoDoLead(novo.id, tx);
    return novo;
  });

  revalidatePath("/marketing");
  revalidatePath("/");
  return { ok: true, mensagem: `${contato.nome} virou lead (etapa Novo).`, leadId: criado.id };
}

/** "Nao e cliente": some e o numero vai para a lista de ignorados. */
export async function descartarContatoWhatsapp(id: number) {
  await requirePermission("marketing.gerenciar");
  await prisma.contatoWhatsapp.updateMany({
    where: { id: Number(id), status: "PENDENTE" },
    data: { status: "IGNORADO" },
  });
  revalidatePath("/marketing");
  revalidatePath("/configuracoes");
  return { ok: true };
}

/** Configuracoes: tira o numero da lista de ignorados (se chamar de novo, volta para confirmar). */
export async function removerNumeroIgnorado(id: number) {
  await requirePermission("configuracoes.gerenciar");
  await prisma.contatoWhatsapp.deleteMany({ where: { id: Number(id), status: "IGNORADO" } });
  revalidatePath("/configuracoes");
  return { ok: true };
}

/** Configuracoes: acrescenta um numero a lista de ignorados. */
export async function adicionarNumeroIgnorado(dados: { telefone: string; nome?: string }) {
  await requirePermission("configuracoes.gerenciar");
  const telefone = formatarTelefoneNacional(dados.telefone);
  if (!telefoneValido(telefone)) return { ok: false, mensagem: "Telefone inválido. Use DDD + número." };
  const chave = chaveTelefone(telefone);
  const nome = (dados.nome || "").trim().slice(0, 120) || `WhatsApp · ${telefone}`;
  await prisma.contatoWhatsapp.upsert({
    where: { chave },
    create: { chave, telefone, nome, status: "IGNORADO" },
    update: { status: "IGNORADO" },
  });
  revalidatePath("/configuracoes");
  revalidatePath("/marketing");
  return { ok: true };
}
