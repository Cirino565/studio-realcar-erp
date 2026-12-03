"use server";

import { revalidatePath } from "next/cache";

import { registrarReativacao } from "@/actions/reativacao.actions";
import { primeiroNome } from "@/lib/aniversario-automatico";
import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { listarRetornos, SEM_PROCEDIMENTO } from "@/lib/retornos";
import { fraseDaSaudade } from "@/lib/saudade-frase";
import { enviarSaudadeWhatsapp, modoSaudade } from "@/lib/whatsapp-api";

// Envio do "Saudade de voce" pelo WhatsApp oficial a partir da pagina
// Retornos. Antes de mandar, a lista e recalculada no servidor: quem saiu da
// lista nesse meio tempo (marcou horario, recebeu outra mensagem, pediu para
// nao receber) nao recebe. Cada envio conta como a mensagem de retorno
// (mesma regra do botao manual: a cliente vai para "Em espera").

const MAXIMO_POR_ENVIO = 30;

export type ResultadoSaudade = {
  enviados: number;
  pulados: number;
  falhas: Array<{ nome: string; erro: string }>;
  teste: boolean;
};

export async function enviarSaudadeOficial(clienteIds: number[]): Promise<ResultadoSaudade> {
  await requirePermission("dashboard.visualizar");

  const modo = modoSaudade();
  if (modo === "desligado") {
    throw new Error("O envio pelo WhatsApp oficial está desligado (variável WHATSAPP_SAUDADE no Railway).");
  }

  const pedidos = Array.from(new Set(clienteIds.filter((id) => Number.isInteger(id) && id > 0)));
  if (pedidos.length === 0) throw new Error("Escolha pelo menos uma cliente.");
  if (pedidos.length > MAXIMO_POR_ENVIO) {
    throw new Error(`Envie no máximo ${MAXIMO_POR_ENVIO} por vez.`);
  }

  const { itens } = await listarRetornos();
  const porId = new Map(itens.map((item) => [item.clienteId, item]));

  // Modo teste: 1 mensagem para o celular de teste, com a frase da 1a cliente.
  if (modo === "teste") {
    const exemplo = porId.get(pedidos[0]);
    const procedimento = exemplo?.procedimentos[0]?.nome ?? null;
    const resultado = await enviarSaudadeWhatsapp({
      clienteId: 0,
      telefone: process.env.WHATSAPP_TELEFONE_TESTE!,
      primeiroNome: "Teste",
      frase: fraseDaSaudade(procedimento === SEM_PROCEDIMENTO ? null : procedimento),
    });
    await prisma.whatsappEvento
      .create({
        data: {
          tipo: "teste-saudade",
          telefone: process.env.WHATSAPP_TELEFONE_TESTE!,
          acao: resultado.ok ? `enviado (${resultado.template})` : `erro: ${resultado.erro}`,
          bruto: "{}",
        },
      })
      .catch(() => undefined);
    return {
      enviados: resultado.ok ? 1 : 0,
      pulados: 0,
      falhas: resultado.ok ? [] : [{ nome: "Celular de teste", erro: resultado.erro }],
      teste: true,
    };
  }

  let enviados = 0;
  let pulados = 0;
  const falhas: ResultadoSaudade["falhas"] = [];

  for (const id of pedidos) {
    const item = porId.get(id);
    const telefone = (item?.whatsapp || item?.telefone || "").trim();
    if (!item || !telefone) {
      pulados += 1;
      continue;
    }
    const procedimento = item.procedimentos[0]?.nome ?? null;
    const frase = fraseDaSaudade(procedimento === SEM_PROCEDIMENTO ? null : procedimento);

    const resultado = await enviarSaudadeWhatsapp({
      clienteId: item.clienteId,
      telefone,
      primeiroNome: primeiroNome(item.nome),
      frase,
    });
    if (!resultado.ok) {
      falhas.push({ nome: item.nome, erro: resultado.erro });
      continue;
    }

    // Mesma regra do envio manual: conta a tentativa e manda para "Em espera".
    await registrarReativacao(
      item.clienteId,
      "CONTATADA",
      undefined,
      `Saudade de você (WhatsApp oficial, ${resultado.template}): já está na época de ${frase}.`,
    );
    enviados += 1;
  }

  revalidatePath("/retornos");
  return { enviados, pulados, falhas, teste: false };
}
