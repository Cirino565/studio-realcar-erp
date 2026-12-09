import { prisma } from "@/lib/prisma";
import { agoraSaoPaulo, inicioDia, primeiroNome } from "@/lib/aniversario-automatico";
import { lerProcedimentosExtras, nomesParaMensagem } from "@/lib/procedimentos-extras";
import {
  enviarAgendamentoConfirmadoWhatsapp,
  modoAgendamentoConfirmado,
  templateDoAgendamento,
  templateDoAgendamentoSemSinal,
} from "@/lib/whatsapp-api";

// "Seu agendamento esta confirmado" sai sozinho pelo WhatsApp oficial quando
// o horario e marcado, quando o sinal e marcado como pago depois, quando o
// horario muda ou quando a pre-reserva e confirmada. Com sinal pago usa o
// modelo que fala do sinal; sem sinal (avaliacao gratuita, sessao de pacote)
// usa o modelo sem essa frase, se estiver configurado. Nao sai para
// pre-reserva pendente, retorno ou horario que ja passou. Uma vez por
// horario: mudar o horario manda de novo, com a nova data.

export const CATEGORIA_AGENDAMENTO_CONFIRMADO = "Agendamento confirmado";
const FUSO = "America/Sao_Paulo";
const STATUS_ATIVOS = ["Agendado", "Confirmado"];
/** Teste: no maximo isto por dia para o celular de teste. */
const LIMITE_TESTES_DIA = 10;

/** Marca do horario dentro do registro: identifica "ja mandei para este horario". */
function marcaDoHorario(data: Date) {
  return `[horario ${data.toISOString().slice(0, 16)}]`;
}

export function textoDataAgendamento(data: Date) {
  return new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "2-digit", month: "2-digit", timeZone: FUSO }).format(data);
}

export function textoHoraAgendamento(data: Date) {
  return new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: FUSO }).format(data);
}

/**
 * Manda a mensagem do agendamento, se for o caso. Nunca lanca erro (quem chama
 * nao espera): o que nao sair fica registrado e aparece no Painel do Dono.
 */
export async function enviarAgendamentoConfirmado(agendamentoId: number, agora: Date = new Date()) {
  try {
    return await enviar(agendamentoId, agora);
  } catch (erro) {
    console.error("[whatsapp] agendamento confirmado", erro);
    return { enviado: false, motivo: "erro inesperado" };
  }
}

async function enviar(agendamentoId: number, agora: Date) {
  const modo = modoAgendamentoConfirmado();
  if (modo === "desligado") return { enviado: false, motivo: "desligado" };

  const agendamento = await prisma.agendamento.findUnique({
    where: { id: agendamentoId },
    select: {
      id: true,
      data: true,
      status: true,
      sinalPago: true,
      preReserva: true,
      aguardandoRemarcacao: true,
      naturezaAtendimento: true,
      procedimento: true,
      procedimentosExtras: true,
      clienteId: true,
      semMensagemAutomatica: true,
      cliente: { select: { nome: true, whatsapp: true, telefone: true } },
    },
  });
  if (!agendamento) return { enviado: false, motivo: "não encontrado" };
  if (agendamento.semMensagemAutomatica) return { enviado: false, motivo: "sem mensagem" };
  if (agendamento.naturezaAtendimento === "RETORNO") return { enviado: false, motivo: "retorno" };
  const templateSemSinal = templateDoAgendamentoSemSinal();
  if (!agendamento.sinalPago && !templateSemSinal) return { enviado: false, motivo: "sem sinal" };
  const template = agendamento.sinalPago ? templateDoAgendamento() : templateSemSinal!;
  if (agendamento.preReserva === "PENDENTE") return { enviado: false, motivo: "pré-reserva" };
  if (agendamento.aguardandoRemarcacao || !STATUS_ATIVOS.includes(agendamento.status)) {
    return { enviado: false, motivo: "não está ativo" };
  }
  // Horario em menos de 1 hora (ou que ja passou): nao faz sentido.
  if (agendamento.data.getTime() < agora.getTime() + 60 * 60 * 1000) return { enviado: false, motivo: "horário próximo" };

  const marca = marcaDoHorario(agendamento.data);
  const procedimento = nomesParaMensagem(
    agendamento.procedimento,
    lerProcedimentosExtras(agendamento.procedimentosExtras),
  );
  const telefoneCliente = agendamento.cliente.whatsapp || agendamento.cliente.telefone;
  const dados = {
    template,
    primeiroNome: primeiroNome(agendamento.cliente.nome),
    data: textoDataAgendamento(agendamento.data),
    horario: textoHoraAgendamento(agendamento.data),
    procedimento,
  };

  if (modo === "teste") {
    const destino = process.env.WHATSAPP_TELEFONE_TESTE!;
    const [jaTestou, testesHoje] = await Promise.all([
      prisma.whatsappEvento.count({
        where: { tipo: "teste-agendamento", agendamentoId: agendamento.id, acao: { contains: marca } },
      }),
      prisma.whatsappEvento.count({
        where: { tipo: "teste-agendamento", createdAt: { gte: inicioDia(agoraSaoPaulo(agora).hojeISO) } },
      }),
    ]);
    if (jaTestou > 0) return { enviado: false, motivo: "teste já enviado" };
    if (testesHoje >= LIMITE_TESTES_DIA) return { enviado: false, motivo: "limite de testes" };
    const resultado = await enviarAgendamentoConfirmadoWhatsapp({ ...dados, telefone: destino });
    await prisma.whatsappEvento.create({
      data: {
        tipo: "teste-agendamento",
        telefone: destino,
        agendamentoId: agendamento.id,
        acao: `${resultado.ok ? `enviado (${resultado.template})` : `erro: ${resultado.erro}`} ${agendamento.cliente.nome} ${marca}`,
        bruto: "{}",
      },
    });
    return { enviado: resultado.ok, motivo: "teste" };
  }

  const jaEnviou = await prisma.comunicacaoRegistro.count({
    where: {
      agendamentoId: agendamento.id,
      categoria: CATEGORIA_AGENDAMENTO_CONFIRMADO,
      mensagem: { contains: marca },
    },
  });
  if (jaEnviou > 0) return { enviado: false, motivo: "já enviado" };

  const registrarFalha = (telefone: string | null, erro: string) =>
    prisma.whatsappEvento
      .create({ data: { tipo: "agendamento-erro", telefone, agendamentoId: agendamento.id, acao: `erro: ${erro}`, bruto: "{}" } })
      .catch(() => undefined);

  if (!telefoneCliente) {
    await registrarFalha(null, "sem telefone cadastrado");
    return { enviado: false, motivo: "sem telefone" };
  }

  const resultado = await enviarAgendamentoConfirmadoWhatsapp({ ...dados, telefone: telefoneCliente });
  if (!resultado.ok) {
    await registrarFalha(telefoneCliente, resultado.erro);
    return { enviado: false, motivo: resultado.erro };
  }

  await prisma.comunicacaoRegistro.create({
    data: {
      clienteId: agendamento.clienteId,
      agendamentoId: agendamento.id,
      destinatarioNome: agendamento.cliente.nome,
      telefone: telefoneCliente,
      categoria: CATEGORIA_AGENDAMENTO_CONFIRMADO,
      canal: "WhatsApp",
      mensagem: `Agendamento confirmado automático (${resultado.template}): ${procedimento}, ${dados.data} às ${dados.horario} ${marca}`,
      status: "Enviada",
      usuario: "Envio automático",
      abertoEm: agora,
      enviadoEm: agora,
    },
  });
  return { enviado: true, motivo: "ligado" };
}
