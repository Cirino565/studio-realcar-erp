import { prisma } from "@/lib/prisma";
import { chaveTelefone } from "@/lib/telefone-chave";

/*
 * Leads encerrados como "Sem interesse" que na verdade so sumiram: nunca
 * escreveram nada depois da primeira mensagem. Com "Sem resposta" eles
 * recebem a ultima chamada automatica (uma vez, ate 10 por dia).
 * Quem disse que nao quer escreveu alguma coisa, entao fica de fora.
 */

const DIAS = 30;
const UM_DIA = 24 * 60 * 60 * 1000;

export type CandidatoSemResposta = {
  id: number;
  nome: string;
  interesse: string | null;
  perdidoEm: string | null;
};

export async function listarSemInteresseQueSumiram(agora: Date = new Date()): Promise<CandidatoSemResposta[]> {
  const leads = await prisma.lead.findMany({
    where: {
      etapa: "Perdido",
      motivoPerda: "Sem interesse",
      perdidoEm: { gte: new Date(agora.getTime() - DIAS * UM_DIA) },
      reativacaoEnviadaEm: null,
      telefone: { not: null },
    },
    select: { id: true, nome: true, telefone: true, interesse: true, perdidoEm: true, clienteId: true },
    orderBy: { perdidoEm: "desc" },
    take: 200,
  });
  if (leads.length === 0) return [];

  const chaves = Array.from(new Set(leads.map((lead) => chaveTelefone(lead.telefone)).filter((chave) => chave.length === 10)));
  const clienteIds = leads.map((lead) => lead.clienteId).filter((id): id is number => Boolean(id));
  const [mensagens, atendidas] = await Promise.all([
    chaves.length
      ? prisma.atendimentoIaMensagem.groupBy({
          by: ["chave"],
          where: { chave: { in: chaves }, autor: "CLIENTE" },
          _count: { _all: true },
        })
      : Promise.resolve([] as Array<{ chave: string; _count: { _all: number } }>),
    clienteIds.length
      ? prisma.agendamento.findMany({
          where: { clienteId: { in: clienteIds }, status: "Atendido" },
          select: { clienteId: true },
          distinct: ["clienteId"],
        })
      : Promise.resolve([] as Array<{ clienteId: number }>),
  ]);
  const escreveu = new Map(mensagens.map((item) => [item.chave, item._count._all]));
  const jaCliente = new Set(atendidas.map((item) => item.clienteId));

  return leads
    .filter((lead) => {
      const chave = chaveTelefone(lead.telefone);
      if (chave.length !== 10) return false;
      if (lead.clienteId && jaCliente.has(lead.clienteId)) return false;
      return (escreveu.get(chave) ?? 0) <= 1;
    })
    .map((lead) => ({
      id: lead.id,
      nome: lead.nome,
      interesse: lead.interesse,
      perdidoEm: lead.perdidoEm?.toISOString() ?? null,
    }));
}
