import { prisma } from "@/lib/prisma";

/**
 * Horarios que NAO recebem a confirmacao da vespera: foram marcados hoje, ou
 * a cliente recebeu hoje a mensagem "Agendamento confirmado" (horario mudou
 * hoje, sinal marcado hoje, pre-reserva confirmada hoje). Ela acabou de
 * combinar o horario; confirmar de novo no mesmo dia nao faz sentido.
 * Uma consulta pequena (so os horarios da lista).
 */
export async function idsMarcadosHoje(
  agendamentos: { id: number; createdAt: Date }[],
  inicioHoje: Date,
): Promise<Set<number>> {
  const ids = new Set(agendamentos.filter((item) => item.createdAt >= inicioHoje).map((item) => item.id));
  const restantes = agendamentos.filter((item) => !ids.has(item.id)).map((item) => item.id);
  if (restantes.length > 0) {
    const mensagensHoje = await prisma.comunicacaoRegistro.findMany({
      where: {
        agendamentoId: { in: restantes },
        categoria: "Agendamento confirmado",
        createdAt: { gte: inicioHoje },
      },
      select: { agendamentoId: true },
    });
    for (const item of mensagensHoje) if (item.agendamentoId) ids.add(item.agendamentoId);
  }
  return ids;
}
