import { prisma } from "@/lib/prisma";
import { janelaConfirmacao } from "@/lib/janela-confirmacao";
import { idsMarcadosHoje } from "@/lib/marcado-agora";
import { lerProcedimentosExtras, nomesParaMensagem } from "@/lib/procedimentos-extras";
import {
  enviarConfirmacaoWhatsapp,
  horaEnvioConfirmacao,
  modoConfirmacaoAutomatica,
} from "@/lib/whatsapp-api";

// Confirmacao da vespera enviada sozinha pelo WhatsApp oficial.
// Usa a mesma regra do "Confirmar amanha" do Dashboard (no sabado ja vao os
// de segunda; feriado pula) e o mesmo registro: quem recebeu fica cinza la.
// Horario marcado (ou remarcado) hoje nao recebe: a cliente acabou de combinar.

const FUSO = "America/Sao_Paulo";
const CATEGORIA = "Confirmação de agendamento";
const LIMITE_POR_RODADA = 60;

function agoraSaoPaulo() {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: FUSO,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const valor = (tipo: string) => partes.find((parte) => parte.type === tipo)?.value ?? "";
  return { hojeISO: `${valor("year")}-${valor("month")}-${valor("day")}`, hora: Number(valor("hour")) };
}

function inicioDia(dataISO: string) {
  return new Date(`${dataISO}T00:00:00-03:00`);
}

function primeiroNome(nome: string) {
  const primeiro = nome.trim().split(/\s+/)[0] || "";
  return primeiro ? primeiro.charAt(0).toLocaleUpperCase("pt-BR") + primeiro.slice(1).toLocaleLowerCase("pt-BR") : "";
}

function procedimentoDaMensagem(agendamento: {
  procedimento: string;
  procedimentosExtras: string | null;
  naturezaAtendimento: string | null;
}) {
  return agendamento.naturezaAtendimento === "RETORNO"
    ? `Retorno, ${agendamento.procedimento}`
    : nomesParaMensagem(agendamento.procedimento, lerProcedimentosExtras(agendamento.procedimentosExtras));
}

/**
 * Manda as confirmacoes que faltam. Seguro rodar varias vezes: quem ja tem a
 * confirmacao registrada nao recebe de novo.
 */
export async function enviarConfirmacoesPendentes() {
  const modo = modoConfirmacaoAutomatica();
  if (modo === "desligado") return { enviados: 0, motivo: "desligado" };

  const { hojeISO, hora } = agoraSaoPaulo();
  // So em horario comercial (nada de mensagem de madrugada).
  // No modo teste vai so para o celular do dono, entao pode a qualquer hora.
  if (modo !== "teste" && (hora < horaEnvioConfirmacao() || hora >= 20)) return { enviados: 0, motivo: "fora do horário" };

  // Hoje e dia sem atendimento? Entao ninguem manda (como no Dashboard).
  const janela = janelaConfirmacao(hojeISO);
  const inicio = inicioDia(janela.inicioISO);
  const fim = inicioDia(janela.fimExclusivoISO);

  if (modo === "teste") {
    // Modo teste: uma unica mensagem por dia, para o numero de teste.
    const jaTestou = await prisma.whatsappEvento.count({
      // Teste que deu erro nao conta: tenta de novo na proxima rodada.
      where: { tipo: "teste-enviado", acao: { startsWith: "enviado" }, createdAt: { gte: inicioDia(hojeISO) } },
    });
    if (jaTestou > 0) return { enviados: 0, motivo: "teste já enviado hoje" };
  }

  const todos = await prisma.agendamento.findMany({
    where: {
      data: { gte: inicio, lt: fim },
      status: "Agendado",
      semMensagemAutomatica: false,
      comunicacoes: {
        none: {
          categoria: CATEGORIA,
          createdAt: { gte: new Date(inicioDia(hojeISO).getTime() - 3 * 24 * 60 * 60 * 1000) },
        },
      },
    },
    select: {
      id: true,
      data: true,
      procedimento: true,
      procedimentosExtras: true,
      naturezaAtendimento: true,
      clienteId: true,
      createdAt: true,
      cliente: { select: { nome: true, whatsapp: true, telefone: true } },
    },
    orderBy: { data: "asc" },
    take: LIMITE_POR_RODADA,
  });
  // Marcado hoje para o proximo dia de atendimento: nao confirma.
  const marcadosHoje = todos.length > 0 ? await idsMarcadosHoje(todos, inicioDia(hojeISO)) : new Set<number>();
  const agendamentos = todos.filter((item) => !marcadosHoje.has(item.id)).slice(0, modo === "teste" ? 1 : LIMITE_POR_RODADA);

  if (modo === "teste" && agendamentos.length === 0) {
    console.log("[whatsapp] teste: nenhum agendamento 'Agendado' para o próximo dia de atendimento");
  }

  // Falhas de hoje por agendamento: no maximo 2 tentativas por dia (nao fica
  // insistindo a cada 15 minutos) e cada falha aparece no Painel do Dono.
  const falhasHoje =
    modo === "teste" || agendamentos.length === 0
      ? []
      : await prisma.whatsappEvento.findMany({
          where: {
            tipo: "confirmacao-erro",
            agendamentoId: { in: agendamentos.map((item) => item.id) },
            createdAt: { gte: inicioDia(hojeISO) },
          },
          select: { agendamentoId: true },
        });
  const falhasPorAgendamento = new Map<number, number>();
  for (const falha of falhasHoje) {
    if (falha.agendamentoId) {
      falhasPorAgendamento.set(falha.agendamentoId, (falhasPorAgendamento.get(falha.agendamentoId) ?? 0) + 1);
    }
  }
  const registrarFalha = (agendamentoId: number, telefone: string | null, erro: string) =>
    prisma.whatsappEvento
      .create({ data: { tipo: "confirmacao-erro", telefone, agendamentoId, acao: `erro: ${erro}`, bruto: "{}" } })
      .catch(() => undefined);

  let enviados = 0;
  for (const agendamento of agendamentos) {
    const telefoneCliente = agendamento.cliente.whatsapp || agendamento.cliente.telefone;
    const destino = modo === "teste" ? process.env.WHATSAPP_TELEFONE_TESTE! : telefoneCliente;
    const falhas = falhasPorAgendamento.get(agendamento.id) ?? 0;
    if (modo !== "teste" && falhas >= 2) continue;
    if (!destino) {
      if (falhas === 0) await registrarFalha(agendamento.id, null, "sem telefone cadastrado");
      falhasPorAgendamento.set(agendamento.id, 2);
      continue;
    }

    const procedimento = procedimentoDaMensagem(agendamento);
    const resultado = await enviarConfirmacaoWhatsapp({
      agendamentoId: agendamento.id,
      telefone: destino,
      primeiroNome: primeiroNome(agendamento.cliente.nome),
      procedimento,
      data: new Intl.DateTimeFormat("pt-BR", {
        weekday: "long",
        day: "2-digit",
        month: "2-digit",
        timeZone: FUSO,
      }).format(agendamento.data),
      horario: new Intl.DateTimeFormat("pt-BR", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
        timeZone: FUSO,
      }).format(agendamento.data),
    });

    if (modo === "teste") {
      await prisma.whatsappEvento.create({
        data: {
          tipo: "teste-enviado",
          telefone: destino,
          agendamentoId: agendamento.id,
          acao: resultado.ok ? `enviado (${resultado.template})` : `erro: ${resultado.erro}`,
          bruto: "{}",
        },
      });
      console.log(`[whatsapp] teste: ${resultado.ok ? `enviado (${resultado.template})` : `erro: ${resultado.erro}`}`);
      if (resultado.ok) enviados += 1;
      break;
    }

    if (!resultado.ok) {
      await registrarFalha(agendamento.id, destino, resultado.erro);
      continue;
    }
    const agora = new Date();
    await prisma.comunicacaoRegistro.create({
      data: {
        clienteId: agendamento.clienteId,
        agendamentoId: agendamento.id,
        destinatarioNome: agendamento.cliente.nome,
        telefone: telefoneCliente,
        categoria: CATEGORIA,
        canal: "WhatsApp",
        mensagem: `Confirmação automática (${resultado.template}): ${procedimento}`,
        status: "Enviada",
        usuario: "Envio automático",
        abertoEm: agora,
        enviadoEm: agora,
      },
    });
    enviados += 1;
  }

  return { enviados, motivo: modo };
}
