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

/**
 * Avisa no celular da equipe (menos de quem mexeu) quando um horario e
 * desmarcado, excluido ou muda de dia/hora. So para hoje em diante: mexer em
 * horario que ja passou nao gera aviso. Nunca atrapalha a agenda.
 */
export async function avisarMudancaAgendamento(dados: {
  tipo: "desmarcou" | "excluido" | "horario";
  agendamentoId: number;
  clienteNome: string;
  procedimento: string;
  dataAntiga: Date;
  dataNova?: Date | null;
  usuarioEmail?: string | null;
  usuarioNome?: string | null;
}) {
  try {
    const inicioHoje = new Date(`${new Date().toLocaleDateString("sv-SE", { timeZone: FUSO })}T00:00:00-03:00`);
    const relevante =
      dados.dataAntiga >= inicioHoje || (dados.dataNova ? dados.dataNova >= inicioHoje : false);
    if (!relevante) return;

    const quando = (data: Date) =>
      `${data.toLocaleDateString("pt-BR", { timeZone: FUSO, weekday: "short", day: "2-digit", month: "2-digit" })} às ${data.toLocaleTimeString("pt-BR", { timeZone: FUSO, hour: "2-digit", minute: "2-digit" })}`;
    const quem = dados.usuarioNome ? `por ${dados.usuarioNome}` : null;

    const titulo =
      dados.tipo === "horario"
        ? "Horário alterado"
        : dados.tipo === "excluido"
          ? "Agendamento excluído"
          : "Agendamento desmarcado";
    const linhas =
      dados.tipo === "horario" && dados.dataNova
        ? [
            dados.clienteNome,
            `De ${quando(dados.dataAntiga)}`,
            `para ${quando(dados.dataNova)}`,
            dados.procedimento,
            quem ? `alterado ${quem}` : null,
          ]
        : [
            `${dados.clienteNome} · ${quando(dados.dataAntiga)}`,
            dados.procedimento,
            quem ? `${dados.tipo === "excluido" ? "excluído" : "desmarcado"} ${quem}` : null,
          ];

    const dataDaTela = dados.tipo === "horario" && dados.dataNova ? dados.dataNova : dados.dataAntiga;
    await enviarPush(
      {
        titulo,
        corpo: linhas.filter(Boolean).join("\n"),
        url: `/agenda?data=${dataDaTela.toLocaleDateString("sv-SE", { timeZone: FUSO })}`,
        tag: `mudanca-${dados.agendamentoId}`,
      },
      { excetoEmail: dados.usuarioEmail },
    );
  } catch (erro) {
    console.error("[aviso-agendamento] nao foi possivel avisar a mudanca", erro);
  }
}
