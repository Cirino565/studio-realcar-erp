import { prisma } from "@/lib/prisma";
import { enviarPush } from "@/lib/push";

const FUSO = "America/Sao_Paulo";

/**
 * Avisa no celular de quem usa o sistema (menos de quem marcou) que entrou um
 * agendamento novo. Nunca atrapalha a marcacao: qualquer erro e ignorado.
 */
export async function avisarNovoAgendamento(dados: {
  clienteId: number;
  data: Date;
  quantidade?: number;
  usuarioEmail?: string | null;
  usuarioNome?: string | null;
}) {
  try {
    const agendamento = await prisma.agendamento.findFirst({
      where: { clienteId: dados.clienteId, data: dados.data },
      orderBy: { id: "desc" },
      select: {
        procedimento: true,
        naturezaAtendimento: true,
        data: true,
        cliente: { select: { nome: true } },
        profissional: { select: { nome: true } },
      },
    });
    if (!agendamento) return;

    const atendimentosAntes = await prisma.agendamento.count({
      where: { clienteId: dados.clienteId, status: "Atendido" },
    });
    const clienteNova = atendimentosAntes === 0;

    const dia = agendamento.data.toLocaleDateString("pt-BR", {
      timeZone: FUSO,
      weekday: "short",
      day: "2-digit",
      month: "2-digit",
    });
    const hora = agendamento.data.toLocaleTimeString("pt-BR", {
      timeZone: FUSO,
      hour: "2-digit",
      minute: "2-digit",
    });
    const dataISO = agendamento.data.toLocaleDateString("sv-SE", { timeZone: FUSO });

    const partes = [
      `${agendamento.cliente.nome} · ${dia} às ${hora}`,
      `${agendamento.naturezaAtendimento === "RETORNO" ? "Retorno: " : ""}${agendamento.procedimento}`,
      agendamento.profissional?.nome ? `com ${agendamento.profissional.nome}` : null,
      dados.quantidade && dados.quantidade > 1 ? `(${dados.quantidade} horários)` : null,
      dados.usuarioNome ? `marcado por ${dados.usuarioNome}` : null,
    ].filter(Boolean);

    await enviarPush(
      {
        titulo: clienteNova ? "Novo agendamento · cliente nova ✨" : "Novo agendamento",
        corpo: partes.join("\n"),
        url: `/agenda?data=${dataISO}`,
        tag: `agendamento-${dados.clienteId}-${dataISO}`,
      },
      { excetoEmail: dados.usuarioEmail },
    );
  } catch (erro) {
    console.error("[aviso-agendamento] nao foi possivel avisar", erro);
  }
}
