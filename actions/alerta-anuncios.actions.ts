"use server";

import { revalidatePath } from "next/cache";

import { esquecerAlertasAnuncios } from "@/lib/alerta-anuncios";
import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { telefoneInternacional } from "@/lib/whatsapp-api";

/** Card da campanha: maximo que aceita pagar de anuncio por cliente (vazio = R$ 130). */
export async function salvarLimitePorCliente(campanhaId: number, valor: number | null, medirDesde?: string | null) {
  const usuario = await requirePermission("marketing.gerenciar");
  const id = Number(campanhaId);
  if (!Number.isInteger(id) || id <= 0) throw new Error("Campanha inválida.");
  const limite = valor == null || !Number.isFinite(Number(valor)) || Number(valor) <= 0 ? null : Math.round(Number(valor) * 100) / 100;
  if (limite !== null && limite > 100000) throw new Error("Valor alto demais.");
  const desde = medirDesde === undefined ? undefined : medirDesde && /^\d{4}-\d{2}-\d{2}$/.test(medirDesde) ? medirDesde : null;
  const alteradas =
    desde === undefined
      ? await prisma.$executeRaw`UPDATE "CampanhaMarketing" SET "limiteAnuncioPorCliente" = ${limite} WHERE "id" = ${id}`
      : await prisma.$executeRaw`UPDATE "CampanhaMarketing" SET "limiteAnuncioPorCliente" = ${limite}, "medirAlertaDesde" = ${desde} WHERE "id" = ${id}`;
  if (alteradas === 0) throw new Error("Campanha não encontrada.");
  await prisma.auditoria
    .create({
      data: {
        modulo: "Marketing",
        acao: "Limite de anúncio por cliente",
        entidade: "CampanhaMarketing",
        entidadeId: String(id),
        usuario: usuario.email,
        detalhes: `${limite === null ? "Máximo: padrão (R$ 130)" : `Máximo por cliente: R$ ${limite.toFixed(2)}`}${
          desde === undefined ? "" : desde ? `; medir a partir de ${desde}` : "; medir: últimos 14 dias"
        }.`,
      },
    })
    .catch(() => undefined);
  esquecerAlertasAnuncios();
  revalidatePath("/marketing");
  revalidatePath("/painel-dono");
  return { ok: true as const, limite };
}

/** Configuracoes > Mensagens: WhatsApp do dono para os alertas dos anuncios. */
export async function salvarWhatsappDono(numero: string) {
  const usuario = await requirePermission("configuracoes.gerenciar");
  const limpo = String(numero ?? "").trim().slice(0, 30);
  if (limpo && !telefoneInternacional(limpo)) throw new Error("Número inválido. Use DDD + número, ex.: (11) 99999-9999.");
  const valor = limpo || null;
  const existente = await prisma.configuracaoClinica.findFirst({ select: { id: true } });
  if (existente) {
    await prisma.$executeRaw`UPDATE "ConfiguracaoClinica" SET "whatsappDonoAlertas" = ${valor} WHERE "id" = ${existente.id}`;
  } else {
    const criada = await prisma.configuracaoClinica.create({ data: {}, select: { id: true } });
    await prisma.$executeRaw`UPDATE "ConfiguracaoClinica" SET "whatsappDonoAlertas" = ${valor} WHERE "id" = ${criada.id}`;
  }
  await prisma.auditoria
    .create({
      data: {
        modulo: "Configurações",
        acao: "WhatsApp do dono para alertas",
        entidade: "ConfiguracaoClinica",
        entidadeId: String(existente?.id ?? ""),
        usuario: usuario.email,
        detalhes: valor ? `Número: ${valor}` : "Apagado (usa o telefone do administrador).",
      },
    })
    .catch(() => undefined);
  revalidatePath("/configuracoes");
  return { ok: true as const };
}
