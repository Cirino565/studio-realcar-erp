"use server";

import { requireCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { chavePublicaPush, enviarPush } from "@/lib/push";

export async function obterChavePublicaPush() {
  await requireCurrentUser();
  return chavePublicaPush();
}

/** Este aparelho passa a receber os avisos (ou atualiza o dono dele). */
export async function salvarInscricaoPush(dados: {
  endpoint: string;
  p256dh: string;
  auth: string;
  aparelho?: string;
}) {
  const usuario = await requireCurrentUser();
  const endpoint = String(dados.endpoint || "").trim();
  if (!endpoint.startsWith("https://") || !dados.p256dh || !dados.auth) {
    return { ok: false as const };
  }
  const info = {
    p256dh: String(dados.p256dh),
    auth: String(dados.auth),
    usuarioEmail: usuario.email,
    usuarioNome: usuario.nome || usuario.email,
    aparelho: dados.aparelho ? String(dados.aparelho).slice(0, 120) : null,
  };
  await prisma.pushInscricao.upsert({
    where: { endpoint },
    update: info,
    create: { endpoint, ...info },
  });
  return { ok: true as const };
}

export async function removerInscricaoPush(endpoint: string) {
  await requireCurrentUser();
  await prisma.pushInscricao.deleteMany({ where: { endpoint: String(endpoint || "") } });
  return { ok: true as const };
}

/** Manda um aviso de teste so para este aparelho. */
export async function testarAvisoPush(endpoint: string) {
  const usuario = await requireCurrentUser();
  const enviados = await enviarPush(
    {
      titulo: "Avisos ativados ✅",
      corpo: `Tudo certo, ${usuario.nome || "equipe"}! Este aparelho vai avisar quando entrar um agendamento novo.`,
      url: "/agenda",
      tag: "teste",
    },
    { somenteEndpoint: String(endpoint || "") },
  );
  return { ok: enviados > 0 };
}
