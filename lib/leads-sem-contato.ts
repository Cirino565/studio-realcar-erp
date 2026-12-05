import { prisma } from "@/lib/prisma";

// Lead "Novo" que ficou 2 dias sem telefone e sem ninguem mexer: a pessoa
// clicou no anuncio mas nao deu chance de conversa. Vai sozinho para
// "Perdido" com o motivo de quem nao chamou (os numeros das campanhas
// continuam certos). Roda ao abrir o funil: uma consulta pequena.

export const DIAS_SEM_CONTATO_PARA_PERDIDO = 2;
const MOTIVO_PADRAO = "Cliente não chamou";

export async function encerrarLeadsSemContato(agora: Date = new Date()) {
  const limite = new Date(agora.getTime() - DIAS_SEM_CONTATO_PARA_PERDIDO * 24 * 60 * 60 * 1000);
  const parados = await prisma.lead.findMany({
    where: {
      etapa: "Novo",
      OR: [{ telefone: null }, { telefone: "" }],
      chamouWhatsapp: { not: "Chamou" },
      clienteId: null,
      agendamentoId: null,
      createdAt: { lt: limite },
      updatedAt: { lt: limite },
    },
    select: { id: true },
    take: 200,
  });
  if (parados.length === 0) return 0;

  const motivo =
    (
      await prisma.motivoPerdaLead.findFirst({
        where: { naoChamou: true, status: "Ativo" },
        orderBy: { ordem: "asc" },
        select: { nome: true },
      })
    )?.nome ?? MOTIVO_PADRAO;
  const ids = parados.map((lead) => lead.id);

  await prisma.$transaction([
    // "A verificar" vira "Nao chamou"; quem ja estava "Nao chamou" fica igual.
    prisma.lead.updateMany({
      where: { id: { in: ids }, chamouWhatsapp: "A verificar" },
      data: { chamouWhatsapp: "Não chamou" },
    }),
    prisma.lead.updateMany({
      where: { id: { in: ids } },
      data: { etapa: "Perdido", motivoPerda: motivo, proximoContatoEm: null, perdidoEm: agora },
    }),
    prisma.leadInteracao.createMany({
      data: ids.map((leadId) => ({
        leadId,
        tipo: "Perda",
        descricao: `${motivo} (automático: ${DIAS_SEM_CONTATO_PARA_PERDIDO} dias em Novo sem telefone).`,
      })),
    }),
  ]);
  return ids.length;
}
