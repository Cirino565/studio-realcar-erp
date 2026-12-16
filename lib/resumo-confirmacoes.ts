import { prisma } from "@/lib/prisma";
import { agoraSaoPaulo, inicioDia, primeiroNome } from "@/lib/aniversario-automatico";
import { diaSemAtendimento, janelaConfirmacao } from "@/lib/janela-confirmacao";
import { idsMarcadosHoje } from "@/lib/marcado-agora";
import { enviarPush } from "@/lib/push";

// Aviso das 17h no celular da equipe: quem do proximo dia de atendimento ainda
// nao tocou em "Confirmo". Uma vez por dia; no domingo e feriado nao sai.
// Uma consulta pequena (so os horarios de amanha).

export const HORA_RESUMO_CONFIRMACOES = 17;
const FUSO = "America/Sao_Paulo";
const MAX_NOMES = 6;

function hora(data: Date) {
  const texto = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: FUSO }).format(data);
  return texto.endsWith(":00") ? `${Number(texto.slice(0, 2))}h` : texto.replace(":", "h");
}

export async function enviarResumoDasConfirmacoes(agora: Date = new Date()) {
  const { hojeISO, hora: horaAgora } = agoraSaoPaulo(agora);
  if (horaAgora < HORA_RESUMO_CONFIRMACOES || horaAgora >= 21) return { enviado: false, motivo: "fora do horário" };
  if (diaSemAtendimento(hojeISO).fechado) return { enviado: false, motivo: "dia sem atendimento" };

  const jaEnviou = await prisma.whatsappEvento.count({
    where: { tipo: "resumo-confirmacoes", createdAt: { gte: inicioDia(hojeISO) } },
  });
  if (jaEnviou > 0) return { enviado: false, motivo: "já enviado hoje" };

  const janela = janelaConfirmacao(hojeISO);
  const todosHorarios = await prisma.agendamento.findMany({
    where: {
      data: { gte: inicioDia(janela.inicioISO), lt: inicioDia(janela.fimExclusivoISO) },
      status: { in: ["Agendado", "Confirmado"] },
      aguardandoRemarcacao: false,
      // Sem mensagem automatica: ninguem espera a confirmacao pelo WhatsApp.
      semMensagemAutomatica: false,
    },
    select: { id: true, data: true, status: true, createdAt: true, cliente: { select: { nome: true } } },
    orderBy: { data: "asc" },
  });
  // Marcado hoje: nao recebeu confirmacao (acabou de combinar), entao nao conta.
  const marcadosHoje = todosHorarios.length > 0 ? await idsMarcadosHoje(todosHorarios, inicioDia(hojeISO)) : new Set<number>();
  const horarios = todosHorarios.filter((item) => !marcadosHoje.has(item.id));

  const faltam = horarios.filter((item) => item.status === "Agendado");
  const total = horarios.length;
  let corpo: string | null = null;
  if (total > 0 && faltam.length === 0) {
    corpo = total === 1 ? "A cliente de amanhã já confirmou." : `Todas as ${total} clientes já confirmaram.`;
  } else if (faltam.length > 0) {
    const nomes = faltam.slice(0, MAX_NOMES).map((item) => `${primeiroNome(item.cliente.nome)} ${hora(item.data)}`);
    const resto = faltam.length - nomes.length;
    corpo = `Faltam ${faltam.length} de ${total}: ${nomes.join(", ")}${resto > 0 ? ` e mais ${resto}` : ""}.`;
  }

  // Registra mesmo sem aviso (dia sem horarios) para nao consultar de novo hoje.
  await prisma.whatsappEvento.create({
    data: { tipo: "resumo-confirmacoes", acao: corpo ? `aviso: ${corpo}` : "sem horários", bruto: "{}" },
  });
  if (!corpo) return { enviado: false, motivo: "sem horários" };

  await enviarPush({
    titulo: faltam.length > 0 ? `Confirmações de ${janela.rotulo}` : `Confirmações de ${janela.rotulo} ✅`,
    corpo,
    url: "/",
    tag: "resumo-confirmacoes",
  });
  return { enviado: true, motivo: corpo };
}
