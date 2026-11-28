import webpush from "web-push";

import { prisma } from "@/lib/prisma";

// Avisos no celular (Web Push). As chaves do servidor sao geradas uma vez e
// ficam no banco: nao precisa configurar nada no Railway.
const ASSUNTO = "https://app.studiorealcar.com.br";

async function chavesPush() {
  const existente = await prisma.pushChave.findUnique({ where: { id: 1 } });
  if (existente) return existente;
  const novas = webpush.generateVAPIDKeys();
  return prisma.pushChave.upsert({
    where: { id: 1 },
    update: {},
    create: { id: 1, publica: novas.publicKey, privada: novas.privateKey },
  });
}

export async function chavePublicaPush() {
  return (await chavesPush()).publica;
}

export type AvisoPush = {
  titulo: string;
  corpo: string;
  url?: string;
  tag?: string;
};

/**
 * Manda o aviso para os aparelhos inscritos. "excetoEmail" tira quem fez a
 * acao (nao precisa avisar a si mesmo); "somenteEndpoint" serve para o teste.
 * Aparelhos que nao existem mais (desinstalou, trocou de celular) saem da lista.
 */
export async function enviarPush(
  aviso: AvisoPush,
  filtro: { excetoEmail?: string | null; somenteEndpoint?: string } = {},
) {
  const inscricoes = await prisma.pushInscricao.findMany({
    where: filtro.somenteEndpoint
      ? { endpoint: filtro.somenteEndpoint }
      : filtro.excetoEmail
        ? { OR: [{ usuarioEmail: null }, { usuarioEmail: { not: filtro.excetoEmail } }] }
        : {},
  });
  if (inscricoes.length === 0) return 0;

  const chaves = await chavesPush();
  const conteudo = JSON.stringify(aviso);
  const resultados = await Promise.allSettled(
    inscricoes.map((inscricao) =>
      webpush.sendNotification(
        { endpoint: inscricao.endpoint, keys: { p256dh: inscricao.p256dh, auth: inscricao.auth } },
        conteudo,
        {
          vapidDetails: { subject: ASSUNTO, publicKey: chaves.publica, privateKey: chaves.privada },
          TTL: 60 * 60 * 12,
          urgency: "high",
          timeout: 8000,
        },
      ),
    ),
  );

  const semUso = inscricoes.filter((_, indice) => {
    const resultado = resultados[indice];
    if (resultado.status !== "rejected") return false;
    const codigo = (resultado.reason as { statusCode?: number } | undefined)?.statusCode;
    return codigo === 404 || codigo === 410;
  });
  if (semUso.length > 0) {
    await prisma.pushInscricao.deleteMany({ where: { id: { in: semUso.map((item) => item.id) } } });
  }

  return resultados.filter((resultado) => resultado.status === "fulfilled").length;
}
