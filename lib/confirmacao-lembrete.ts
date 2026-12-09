import { prisma } from "@/lib/prisma";
import { agoraSaoPaulo, inicioDia, primeiroNome } from "@/lib/aniversario-automatico";
import { janelaConfirmacao } from "@/lib/janela-confirmacao";
import {
  enviarLembreteConfirmacaoWhatsapp,
  finalTelefone,
  horaLembreteConfirmacao,
  modoLembreteConfirmacao,
} from "@/lib/whatsapp-api";

// 2a chamada de confirmacao, a tarde (padrao 15h): so para quem recebeu a
// confirmacao da manha ha pelo menos 3 horas e nao respondeu (nao tocou em
// "Confirmo", nao pediu para remarcar e nao escreveu nada no WhatsApp).
// Uma vez por horario. As 17h o aviso da equipe mostra quem ainda falta.

const FUSO = "America/Sao_Paulo";
const CATEGORIA_CONFIRMACAO = "Confirmação de agendamento";
export const CATEGORIA_LEMBRETE_CONFIRMACAO = "Lembrete de confirmação";
const ESPERA_MS = 3 * 60 * 60 * 1000;
const LIMITE_POR_RODADA = 40;

function textoHora(data: Date) {
  return new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: FUSO }).format(data);
}

/** "amanhã" quando o horario e no dia seguinte; senao o dia da semana. */
function textoDia(data: Date, hojeISO: string) {
  const [ano, mes, dia] = hojeISO.split("-").map(Number);
  const amanhaISO = new Date(Date.UTC(ano, mes - 1, dia + 1)).toISOString().slice(0, 10);
  const diaISO = data.toLocaleDateString("sv-SE", { timeZone: FUSO });
  if (diaISO === amanhaISO) return "amanhã";
  return new Intl.DateTimeFormat("pt-BR", { weekday: "long", timeZone: FUSO }).format(data);
}

export async function enviarLembretesDeConfirmacao(agora: Date = new Date()) {
  const modo = modoLembreteConfirmacao();
  if (modo === "desligado") return { enviados: 0, motivo: "desligado" };

  const { hojeISO, hora } = agoraSaoPaulo(agora);
  if (modo !== "teste" && (hora < horaLembreteConfirmacao() || hora >= 20)) return { enviados: 0, motivo: "fora do horário" };

  const inicioHoje = inicioDia(hojeISO);
  if (modo === "teste") {
    const jaTestou = await prisma.whatsappEvento.count({
      where: { tipo: "teste-lembrete-confirmacao", acao: { startsWith: "enviado" }, createdAt: { gte: inicioHoje } },
    });
    if (jaTestou > 0) return { enviados: 0, motivo: "teste já enviado hoje" };
  }

  const janela = janelaConfirmacao(hojeISO);
  const limiteEnvio = new Date(agora.getTime() - ESPERA_MS);
  const pendentes = await prisma.agendamento.findMany({
    where: {
      data: { gte: inicioDia(janela.inicioISO), lt: inicioDia(janela.fimExclusivoISO) },
      status: "Agendado",
      aguardandoRemarcacao: false,
      semMensagemAutomatica: false,
      AND: [
        // Recebeu a confirmacao da manha (hoje) ha pelo menos 3 horas...
        { comunicacoes: { some: { categoria: CATEGORIA_CONFIRMACAO, createdAt: { gte: inicioHoje, lte: limiteEnvio } } } },
        // ...e ainda nao recebeu esta 2a chamada.
        { comunicacoes: { none: { categoria: CATEGORIA_LEMBRETE_CONFIRMACAO } } },
      ],
    },
    select: {
      id: true,
      data: true,
      clienteId: true,
      cliente: { select: { nome: true, whatsapp: true, telefone: true } },
    },
    orderBy: { data: "asc" },
    take: LIMITE_POR_RODADA,
  });
  if (pendentes.length === 0) {
    if (modo === "teste") return { enviados: 0, motivo: "ninguém pendente para testar" };
    return { enviados: 0, motivo: "ninguém pendente" };
  }

  // Quem ja respondeu de outro jeito: pediu para remarcar (botao) ou escreveu
  // alguma mensagem hoje (a Vivian ja esta conversando).
  const respostasHoje = await prisma.whatsappEvento.findMany({
    where: {
      createdAt: { gte: inicioHoje },
      OR: [
        { agendamentoId: { in: pendentes.map((item) => item.id) } },
        { tipo: { contains: "received" } },
        { tipo: { contains: "inbound" } },
      ],
    },
    select: { agendamentoId: true, telefone: true, acao: true, tipo: true },
  });
  const pediuRemarcar = new Set(
    respostasHoje.filter((item) => item.agendamentoId && /remarcar/i.test(item.acao || "")).map((item) => item.agendamentoId),
  );
  const escreveram = new Set(
    respostasHoje
      .filter((item) => /received|inbound/i.test(item.tipo) && item.telefone)
      .map((item) => finalTelefone(item.telefone)),
  );

  let enviados = 0;
  for (const item of pendentes) {
    const telefoneCliente = item.cliente.whatsapp || item.cliente.telefone;
    if (!telefoneCliente || pediuRemarcar.has(item.id)) continue;
    if (escreveram.has(finalTelefone(telefoneCliente))) continue;

    const destino = modo === "teste" ? process.env.WHATSAPP_TELEFONE_TESTE! : telefoneCliente;
    const resultado = await enviarLembreteConfirmacaoWhatsapp({
      agendamentoId: item.id,
      telefone: destino,
      primeiroNome: primeiroNome(item.cliente.nome),
      dia: textoDia(item.data, hojeISO),
      horario: textoHora(item.data),
    });

    if (modo === "teste") {
      await prisma.whatsappEvento.create({
        data: {
          tipo: "teste-lembrete-confirmacao",
          telefone: destino,
          agendamentoId: item.id,
          acao: resultado.ok ? `enviado (${resultado.template})` : `erro: ${resultado.erro}`,
          bruto: "{}",
        },
      });
      return { enviados: resultado.ok ? 1 : 0, motivo: "teste" };
    }

    if (!resultado.ok) {
      // Nao insiste: registra a falha (Painel do Dono) e marca como tentado.
      await prisma.whatsappEvento
        .create({ data: { tipo: "lembrete-confirmacao-erro", telefone: telefoneCliente, agendamentoId: item.id, acao: `erro: ${resultado.erro}`, bruto: "{}" } })
        .catch(() => undefined);
    }
    const momento = new Date();
    await prisma.comunicacaoRegistro.create({
      data: {
        clienteId: item.clienteId,
        agendamentoId: item.id,
        destinatarioNome: item.cliente.nome,
        telefone: telefoneCliente,
        categoria: CATEGORIA_LEMBRETE_CONFIRMACAO,
        canal: "WhatsApp",
        mensagem: resultado.ok
          ? `2ª chamada de confirmação automática (${resultado.template})`
          : `2ª chamada de confirmação não saiu: ${resultado.erro}`,
        status: resultado.ok ? "Enviada" : "Falhou",
        usuario: "Envio automático",
        abertoEm: momento,
        enviadoEm: resultado.ok ? momento : null,
      },
    });
    if (resultado.ok) enviados += 1;
  }
  return { enviados, motivo: modo };
}
