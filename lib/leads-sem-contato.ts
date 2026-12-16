import { prisma } from "@/lib/prisma";

// Lead "Novo" que ficou 2 dias sem telefone e sem ninguem mexer: a pessoa
// clicou no anuncio mas nao deu chance de conversa. Vai sozinho para
// "Perdido" com o motivo de quem nao chamou (os numeros das campanhas
// continuam certos). Roda ao abrir o funil: uma consulta pequena.
//
// Lead "Novo" COM telefone parado 3 dias (ninguem editou, mudou a etapa nem
// anotou nada, sem horario marcado e sem "proximo contato" para frente): vai
// para "Perdido" com o motivo "Sem resposta". Continua contando na campanha.

export const DIAS_SEM_CONTATO_PARA_PERDIDO = 2;
export const DIAS_PARADO_COM_TELEFONE = 3;
const MOTIVO_PADRAO = "Cliente não chamou";
const MOTIVO_SEM_RESPOSTA = "Sem resposta";

export async function encerrarLeadsSemContato(agora: Date = new Date()) {
  const semTelefone = await encerrarSemTelefone(agora);
  const comTelefone = await encerrarParadosComTelefone(agora);
  return semTelefone + comTelefone;
}

async function encerrarParadosComTelefone(agora: Date) {
  const limite = new Date(agora.getTime() - DIAS_PARADO_COM_TELEFONE * 24 * 60 * 60 * 1000);
  const candidatos = await prisma.lead.findMany({
    where: {
      etapa: "Novo",
      telefone: { not: null },
      agendamentoId: null,
      createdAt: { lt: limite },
      updatedAt: { lt: limite },
      OR: [{ proximoContatoEm: null }, { proximoContatoEm: { lt: agora } }],
    },
    select: { id: true, telefone: true, clienteId: true },
    take: 200,
  });
  const comNumero = candidatos.filter((lead) => (lead.telefone || "").trim() !== "");
  if (comNumero.length === 0) return 0;

  // Anotacao recente no lead ou cliente com horario para frente: nao mexe.
  const clienteIds = comNumero.map((lead) => lead.clienteId).filter((id): id is number => Boolean(id));
  const [anotados, comHorario] = await Promise.all([
    prisma.leadInteracao.findMany({
      where: { leadId: { in: comNumero.map((lead) => lead.id) }, createdAt: { gte: limite } },
      select: { leadId: true },
    }),
    clienteIds.length > 0
      ? prisma.agendamento.findMany({
          where: { clienteId: { in: clienteIds }, data: { gt: agora }, status: { notIn: ["Cancelado", "Faltou"] } },
          select: { clienteId: true },
        })
      : Promise.resolve([] as { clienteId: number }[]),
  ]);
  const pular = new Set(anotados.map((item) => item.leadId));
  const clientesComHorario = new Set(comHorario.map((item) => item.clienteId));
  const ids = comNumero
    .filter((lead) => !pular.has(lead.id) && !(lead.clienteId && clientesComHorario.has(lead.clienteId)))
    .map((lead) => lead.id);
  if (ids.length === 0) return 0;

  const motivo =
    (
      await prisma.motivoPerdaLead.findFirst({
        where: { nome: MOTIVO_SEM_RESPOSTA, status: "Ativo" },
        select: { nome: true },
      })
    )?.nome ?? MOTIVO_SEM_RESPOSTA;

  await prisma.$transaction([
    prisma.lead.updateMany({
      where: { id: { in: ids }, etapa: "Novo" },
      data: { etapa: "Perdido", motivoPerda: motivo, proximoContatoEm: null, perdidoEm: agora },
    }),
    prisma.leadInteracao.createMany({
      data: ids.map((leadId) => ({
        leadId,
        tipo: "Perda",
        descricao: `${motivo} (automático: ${DIAS_PARADO_COM_TELEFONE} dias em Novo sem ninguém mexer).`,
      })),
    }),
  ]);
  return ids.length;
}

async function encerrarSemTelefone(agora: Date) {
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
