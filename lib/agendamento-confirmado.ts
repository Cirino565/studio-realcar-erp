import { prisma } from "@/lib/prisma";
import { guardarMensagemAutomatica } from "@/lib/atendimento-ia";
import { enviarPush } from "@/lib/push";
import { chaveTelefone } from "@/lib/telefone-chave";
import { CUIDADOS_PRE_DEPILACAO, normalizeBrazilianPhone, procedimentoEhDepilacao } from "@/lib/whatsapp";
import { agoraSaoPaulo, inicioDia, primeiroNome } from "@/lib/aniversario-automatico";
import { lerProcedimentosExtras, nomesParaMensagem } from "@/lib/procedimentos-extras";
import {
  enviarAgendamentoConfirmadoWhatsapp,
  enviarTextoWhatsapp,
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

  // Depilacao marcada para hoje/amanha: a confirmacao da vespera (que leva os
  // cuidados) nao vai sair, entao os cuidados vao agora.
  const nomes = [agendamento.procedimento, ...lerProcedimentosExtras(agendamento.procedimentosExtras).map((extra) => extra.nome)];
  if (nomes.some((nome) => procedimentoEhDepilacao(nome)) && semConfirmacaoDaVespera(agendamento.data, agora)) {
    await enviarCuidadosDepilacao({
      agendamentoId: agendamento.id,
      clienteId: agendamento.clienteId,
      nome: agendamento.cliente.nome,
      telefone: telefoneCliente,
      agora,
    }).catch((erro) => console.error("[whatsapp] cuidados da depilação", erro));
  }
  return { enviado: true, motivo: "ligado" };
}

const CATEGORIA_CUIDADOS = "Cuidados pré-depilação";

function diaSP(data: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: FUSO, year: "numeric", month: "2-digit", day: "2-digit" }).format(data);
}

/**
 * A confirmacao da vespera nao sai para horario marcado hoje. Ela sai no dia
 * anterior (no sabado ja vao as de segunda). Entao: atendimento hoje, amanha,
 * ou na segunda quando hoje e sabado = nao vai ter confirmacao da vespera.
 */
export function semConfirmacaoDaVespera(dataAtendimento: Date, agora: Date) {
  const hoje = diaSP(agora);
  const dia = diaSP(dataAtendimento);
  const [a, m, d] = hoje.split("-").map(Number);
  const somar = (n: number) => new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10);
  const sabado = new Date(Date.UTC(a, m - 1, d)).getUTCDay() === 6;
  return dia <= somar(1) || (sabado && dia <= somar(2));
}

/**
 * Manda os cuidados pre-depilacao como mensagem de texto. O WhatsApp so deixa
 * mandar texto livre ate 24 h depois da ultima mensagem da cliente; fora disso
 * avisa a equipe para mandar pelo aplicativo.
 */
async function enviarCuidadosDepilacao(dados: {
  agendamentoId: number;
  clienteId: number;
  nome: string;
  telefone: string;
  agora: Date;
}) {
  const jaFoi = await prisma.comunicacaoRegistro.count({
    where: { agendamentoId: dados.agendamentoId, categoria: CATEGORIA_CUIDADOS },
  });
  if (jaFoi > 0) return;

  const chave = chaveTelefone(dados.telefone);
  const ultimaDela = chave.length === 10
    ? await prisma.atendimentoIaMensagem.findFirst({
        where: { chave, autor: "CLIENTE", createdAt: { gte: new Date(dados.agora.getTime() - 23 * 60 * 60 * 1000) } },
        select: { id: true },
      })
    : null;

  const texto = `${primeiroNome(dados.nome)}, como sua sessão é logo, já te mando os cuidados para ela 💜\n\n${CUIDADOS_PRE_DEPILACAO}`;
  const resultado = ultimaDela
    ? await enviarTextoWhatsapp(normalizeBrazilianPhone(dados.telefone) || dados.telefone, texto)
    : { ok: false as const, erro: "fora da janela de 24 h do WhatsApp" };

  if (!resultado.ok) {
    await enviarPush({
      titulo: "Mande os cuidados da depilação",
      corpo: `${dados.nome}: a sessão é logo e os cuidados não saíram sozinhos (${resultado.erro}). Mande pelo WhatsApp.`,
      url: "/agenda",
      tag: `cuidados-${dados.agendamentoId}`,
    }).catch(() => undefined);
    await prisma.whatsappEvento
      .create({ data: { tipo: "cuidados-erro", telefone: dados.telefone, agendamentoId: dados.agendamentoId, acao: `erro: ${resultado.erro}`, bruto: "{}" } })
      .catch(() => undefined);
    return;
  }

  await prisma.comunicacaoRegistro.create({
    data: {
      clienteId: dados.clienteId,
      agendamentoId: dados.agendamentoId,
      destinatarioNome: dados.nome,
      telefone: dados.telefone,
      categoria: CATEGORIA_CUIDADOS,
      canal: "WhatsApp",
      mensagem: texto,
      status: "Enviada",
      usuario: "Envio automático",
      abertoEm: dados.agora,
      enviadoEm: dados.agora,
    },
  });
  await guardarMensagemAutomatica(dados.telefone, texto);
}
