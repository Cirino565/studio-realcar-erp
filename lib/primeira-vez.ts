import { prisma } from "@/lib/prisma";

// "1a vez": cliente cadastrada junto com a marcacao (cadastro feito ate 30
// dias antes deste horario ser marcado) e que nunca foi atendida antes.
// Cliente antiga ja tem cadastro de antes no sistema, entao nao recebe a
// etiqueta. Retorno sem custo nunca conta. Duas consultas pequenas, so das
// clientes da tela.

export const DIAS_CADASTRO_NOVA = 30;

type Horario = {
  id: number;
  clienteId: number;
  data: Date;
  createdAt: Date;
  naturezaAtendimento?: string | null;
};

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
      where: { id: { in: clienteIds } },
      select: { id: true, createdAt: true, ultimaVisita: true },
    }),
  ]);
  const primeiroAtendimento = new Map(primeirosAtendimentos.map((item) => [item.clienteId, item._min.data]));
  const cadastro = new Map(clientes.map((item) => [item.id, item]));
  const janela = DIAS_CADASTRO_NOVA * 24 * 60 * 60 * 1000;

  const primeiraVez = new Set<number>();
  for (const horario of horarios) {
    if (horario.naturezaAtendimento === "RETORNO") continue;
    const cliente = cadastro.get(horario.clienteId);
    if (!cliente) continue;
    // Cadastro antigo (feito bem antes de marcar este horario): ja e cliente.
    if (horario.createdAt.getTime() - cliente.createdAt.getTime() > janela) continue;
    // Ja atendida antes deste horario.
    const atendidaAntes = primeiroAtendimento.get(horario.clienteId);
    if (atendidaAntes && atendidaAntes.getTime() < horario.data.getTime()) continue;
    // Visita registrada no cadastro em outro dia antes deste.
    if (cliente.ultimaVisita && cliente.ultimaVisita.toISOString().slice(0, 10) < horario.data.toISOString().slice(0, 10)) {
      continue;
    }
    primeiraVez.add(horario.id);
  }
  return primeiraVez;
}
