import { prisma } from "@/lib/prisma";
import { agoraSaoPaulo, inicioDia, primeiroNome } from "@/lib/aniversario-automatico";
import { textoDataAgendamento, textoHoraAgendamento } from "@/lib/agendamento-confirmado";
import { diaSemAtendimento } from "@/lib/janela-confirmacao";
import { DIAS_PARA_CONFIRMAR } from "@/lib/pre-reserva";
import { lerProcedimentosExtras, nomesParaMensagem } from "@/lib/procedimentos-extras";
import { enviarPreReservaWhatsapp, horaEnvioConfirmacao, modoPreReserva } from "@/lib/whatsapp-api";

// Pre-reserva pendente: 7 dias antes (ou assim que marcada, se ja estiver
// dentro dos 7 dias) a cliente recebe "Seu horario esta reservado. Podemos
// confirmar?" com "Confirmo o horário" e "Preciso remarcar". Uma vez por
// horario. Horario em menos de 1 dia fica com a confirmacao da vespera.

export const CATEGORIA_PRE_RESERVA = "Confirmação de pré-reserva";
const UM_DIA_MS = 24 * 60 * 60 * 1000;
const LIMITE_POR_RODADA = 30;

function marca(data: Date) {
  return `[horario ${data.toISOString().slice(0, 16)}]`;
}

export async function enviarPreReservasPendentes(agora: Date = new Date()) {
  const modo = modoPreReserva();
  if (modo === "desligado") return { enviados: 0, motivo: "desligado" };

  const { hojeISO, hora } = agoraSaoPaulo(agora);
  const inicioHoje = inicioDia(hojeISO);
  if (modo !== "teste") {
    if (hora < horaEnvioConfirmacao() || hora >= 20) return { enviados: 0, motivo: "fora do horário" };
    if (diaSemAtendimento(hojeISO).fechado) return { enviados: 0, motivo: "dia sem atendimento" };
  } else {
    const jaTestou = await prisma.whatsappEvento.count({
      where: { tipo: "teste-pre-reserva", acao: { startsWith: "enviado" }, createdAt: { gte: inicioHoje } },
    });
    if (jaTestou > 0) return { enviados: 0, motivo: "teste já enviado hoje" };
  }

  const pendentes = await prisma.agendamento.findMany({
    where: {
      preReserva: "PENDENTE",
      status: { in: ["Agendado", "Confirmado"] },
      aguardandoRemarcacao: false,
      semMensagemAutomatica: false,
      data: { gt: new Date(agora.getTime() + UM_DIA_MS), lt: new Date(inicioHoje.getTime() + (DIAS_PARA_CONFIRMAR + 1) * UM_DIA_MS) },
      comunicacoes: { none: { categoria: CATEGORIA_PRE_RESERVA } },
    },
    select: {
      id: true,
      data: true,
      clienteId: true,
      procedimento: true,
      procedimentosExtras: true,
      naturezaAtendimento: true,
      cliente: { select: { nome: true, whatsapp: true, telefone: true } },
    },
    orderBy: { data: "asc" },
    take: LIMITE_POR_RODADA,
  });

  let enviados = 0;
  for (const item of pendentes) {
    const telefoneCliente = item.cliente.whatsapp || item.cliente.telefone;
    if (!telefoneCliente && modo !== "teste") continue;
    const procedimentoBase = nomesParaMensagem(item.procedimento, lerProcedimentosExtras(item.procedimentosExtras));
    const procedimento = item.naturezaAtendimento === "RETORNO" ? `Retorno, ${procedimentoBase}` : procedimentoBase;
    const destino = modo === "teste" ? process.env.WHATSAPP_TELEFONE_TESTE! : telefoneCliente!;
    const resultado = await enviarPreReservaWhatsapp({
      agendamentoId: item.id,
      telefone: destino,
      primeiroNome: primeiroNome(item.cliente.nome),
      data: textoDataAgendamento(item.data),
      horario: textoHoraAgendamento(item.data),
      procedimento,
    });

    if (modo === "teste") {
      await prisma.whatsappEvento.create({
        data: {
          tipo: "teste-pre-reserva",
          telefone: destino,
          agendamentoId: item.id,
          acao: resultado.ok ? `enviado (${resultado.template})` : `erro: ${resultado.erro}`,
          bruto: "{}",
        },
      });
      return { enviados: resultado.ok ? 1 : 0, motivo: "teste" };
    }

    if (!resultado.ok) {
      await prisma.whatsappEvento
        .create({ data: { tipo: "pre-reserva-erro", telefone: telefoneCliente, agendamentoId: item.id, acao: `erro: ${resultado.erro}`, bruto: "{}" } })
        .catch(() => undefined);
      continue; // tenta de novo na proxima rodada (aparece no Painel do Dono)
    }
    const momento = new Date();
    await prisma.comunicacaoRegistro.create({
      data: {
        clienteId: item.clienteId,
        agendamentoId: item.id,
        destinatarioNome: item.cliente.nome,
        telefone: telefoneCliente,
        categoria: CATEGORIA_PRE_RESERVA,
        canal: "WhatsApp",
        mensagem: `Confirmação de pré-reserva automática (${resultado.template}): ${procedimento} ${marca(item.data)}`,
        status: "Enviada",
        usuario: "Envio automático",
        abertoEm: momento,
        enviadoEm: momento,
      },
    });
    enviados += 1;
  }
  if (modo === "teste") return { enviados: 0, motivo: "nenhuma pré-reserva para testar" };
  return { enviados, motivo: modo };
}
