import { prisma } from "@/lib/prisma";
import { agoraSaoPaulo, inicioDia, primeiroNome } from "@/lib/aniversario-automatico";
import { CATEGORIA_AVALIACAO_GOOGLE } from "@/lib/avaliacao-google";
import { lerProcedimentosExtras, nomesParaMensagem } from "@/lib/procedimentos-extras";
import { enviarAvaliacaoWhatsapp, horaEnvioConfirmacao, modoAvaliacao } from "@/lib/whatsapp-api";

// Pedido de avaliacao no Google sozinho pelo WhatsApp oficial, no dia
// seguinte ao atendimento (o modelo fala "ontem"). Para quem tinha horario
// ontem e NAO foi marcada como falta ou cancelada: finalizada ou nao (a
// recepcao marca "Faltou" na hora; se continua no horario, veio). Uma vez por
// cliente na vida: usa o mesmo registro do "Ja pedi" do Dashboard.

const LIMITE_POR_RODADA = 40;

function somarDiasISO(dataISO: string, dias: number) {
  const [ano, mes, dia] = dataISO.split("-").map(Number);
  return new Date(Date.UTC(ano, mes - 1, dia + dias)).toISOString().slice(0, 10);
}

export async function enviarAvaliacoesPendentes(agora: Date = new Date()) {
  const modo = modoAvaliacao();
  if (modo === "desligado") return { enviados: 0, motivo: "desligado" };

  const { hojeISO, hora } = agoraSaoPaulo(agora);
  if (modo !== "teste" && (hora < horaEnvioConfirmacao() || hora >= 20)) return { enviados: 0, motivo: "fora do horário" };

  const inicioOntem = inicioDia(somarDiasISO(hojeISO, -1));
  const inicioHoje = inicioDia(hojeISO);

  if (modo === "teste") {
    const jaTestou = await prisma.whatsappEvento.count({
      where: { tipo: "teste-avaliacao", acao: { startsWith: "enviado" }, createdAt: { gte: inicioHoje } },
    });
    if (jaTestou > 0) return { enviados: 0, motivo: "teste já enviado hoje" };
  }

  const atendidas = await prisma.agendamento.findMany({
    where: {
      data: { gte: inicioOntem, lt: inicioHoje },
      status: { in: ["Atendido", "Agendado", "Confirmado", "Em atendimento"] },
      semMensagemAutomatica: false,
      ...(modo === "teste" ? {} : { cliente: { comunicacoes: { none: { categoria: CATEGORIA_AVALIACAO_GOOGLE } } } }),
    },
    select: {
      id: true,
      procedimento: true,
      procedimentosExtras: true,
      clienteId: true,
      cliente: { select: { nome: true, whatsapp: true, telefone: true } },
    },
    orderBy: { data: "asc" },
    take: modo === "teste" ? 1 : LIMITE_POR_RODADA,
  });

  if (modo === "teste") {
    const destino = process.env.WHATSAPP_TELEFONE_TESTE!;
    const exemplo = atendidas[0];
    const resultado = await enviarAvaliacaoWhatsapp({
      telefone: destino,
      primeiroNome: exemplo ? primeiroNome(exemplo.cliente.nome) : "Teste",
      procedimento: exemplo
        ? nomesParaMensagem(exemplo.procedimento, lerProcedimentosExtras(exemplo.procedimentosExtras))
        : "Limpeza de pele",
    });
    await prisma.whatsappEvento.create({
      data: {
        tipo: "teste-avaliacao",
        telefone: destino,
        acao: resultado.ok ? `enviado (${resultado.template})` : `erro: ${resultado.erro}`,
        bruto: "{}",
      },
    });
    return { enviados: resultado.ok ? 1 : 0, motivo: "teste" };
  }

  if (atendidas.length === 0) return { enviados: 0, motivo: "ninguém para pedir" };

  // Uma cliente com dois horarios ontem recebe um pedido so. Falhas: no maximo
  // 2 tentativas por dia por cliente (aparecem no Painel do Dono).
  const falhasHoje = await prisma.whatsappEvento.findMany({
    where: { tipo: "avaliacao-erro", createdAt: { gte: inicioHoje } },
    select: { agendamentoId: true },
  });
  const falhasPorAgendamento = new Map<number, number>();
  for (const falha of falhasHoje) {
    if (falha.agendamentoId) falhasPorAgendamento.set(falha.agendamentoId, (falhasPorAgendamento.get(falha.agendamentoId) ?? 0) + 1);
  }

  const vistas = new Set<number>();
  let enviados = 0;
  for (const item of atendidas) {
    if (vistas.has(item.clienteId)) continue;
    vistas.add(item.clienteId);
    if ((falhasPorAgendamento.get(item.id) ?? 0) >= 2) continue;

    const telefone = item.cliente.whatsapp || item.cliente.telefone;
    const registrarFalha = (erro: string) =>
      prisma.whatsappEvento
        .create({ data: { tipo: "avaliacao-erro", telefone: telefone || null, agendamentoId: item.id, acao: `erro: ${erro}`, bruto: "{}" } })
        .catch(() => undefined);

    if (!telefone) {
      if (!falhasPorAgendamento.has(item.id)) await registrarFalha("sem telefone cadastrado");
      continue;
    }

    const procedimento = nomesParaMensagem(item.procedimento, lerProcedimentosExtras(item.procedimentosExtras));
    const resultado = await enviarAvaliacaoWhatsapp({ telefone, primeiroNome: primeiroNome(item.cliente.nome), procedimento });
    if (!resultado.ok) {
      await registrarFalha(resultado.erro);
      continue;
    }
    const momento = new Date();
    await prisma.comunicacaoRegistro.create({
      data: {
        clienteId: item.clienteId,
        agendamentoId: item.id,
        destinatarioNome: item.cliente.nome,
        telefone,
        categoria: CATEGORIA_AVALIACAO_GOOGLE,
        canal: "WhatsApp",
        mensagem: `Pedido de avaliação automático (${resultado.template}): ${procedimento}`,
        status: "Enviada",
        usuario: "Envio automático",
        abertoEm: momento,
        enviadoEm: momento,
      },
    });
    enviados += 1;
  }

  return { enviados, motivo: modo };
}
