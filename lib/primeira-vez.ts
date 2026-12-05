import { prisma } from "@/lib/prisma";

// "1a vez": a cliente nunca foi atendida antes deste horario (nenhum
// atendimento finalizado antes e nenhuma visita antiga importada). Retorno
// sem custo nunca conta. Duas consultas pequenas, so das clientes da tela.

type Horario = { id: number; clienteId: number; data: Date; naturezaAtendimento?: string | null };

export async function marcarPrimeiraVez(horarios: Horario[]): Promise<Set<number>> {
  const clienteIds = [...new Set(horarios.map((item) => item.clienteId))];
  if (clienteIds.length === 0) return new Set();

  const [primeirosAtendimentos, clientes] = await Promise.all([
    prisma.agendamento.groupBy({
      by: ["clienteId"],
      where: { clienteId: { in: clienteIds }, status: "Atendido" },
      _min: { data: true },
    }),
    prisma.cliente.findMany({
      where: { id: { in: clienteIds }, ultimaVisita: { not: null } },
      select: { id: true, ultimaVisita: true },
    }),
  ]);
  const primeiroAtendimento = new Map(primeirosAtendimentos.map((item) => [item.clienteId, item._min.data]));
  const ultimaVisita = new Map(clientes.map((item) => [item.id, item.ultimaVisita]));

  const primeiraVez = new Set<number>();
  for (const horario of horarios) {
    if (horario.naturezaAtendimento === "RETORNO") continue;
    const atendidaAntes = primeiroAtendimento.get(horario.clienteId);
    if (atendidaAntes && atendidaAntes.getTime() < horario.data.getTime()) continue;
    // Ultima visita registrada em outro dia antes deste (ex.: cadastro
    // importado de antes do sistema): ja e cliente.
    const visita = ultimaVisita.get(horario.clienteId);
    if (visita && visita.toISOString().slice(0, 10) < horario.data.toISOString().slice(0, 10)) continue;
    primeiraVez.add(horario.id);
  }
  return primeiraVez;
}
