import { prisma } from "@/lib/prisma";
import { agoraSaoPaulo, inicioDia, primeiroNome } from "@/lib/aniversario-automatico";
import { chamadasRecentes } from "@/lib/contato-recente";
import { diaSemAtendimento } from "@/lib/janela-confirmacao";
import { guardarMensagemAutomatica } from "@/lib/atendimento-ia";
import {
  enviarLembreteRemarcarWhatsapp,
  enviarModeloNomeProcedimento,
  horaEnvioConfirmacao,
  modoLembreteRemarcar,
  templateDaFalta,
} from "@/lib/whatsapp-api";

// "Vamos remarcar?" sozinho para quem esta na lista "Para remarcar":
//  - sem escolha: 5 dias depois de desmarcar/faltar (so quem desmarcou nos
//    ultimos 30 dias; os mais antigos ficam para a equipe decidir);
//  - "Chamar em": no dia escolhido;
//  - "Ela vai chamar": nunca.
// Uma mensagem so por desmarcacao. Sem resposta em 30 dias: sai da lista
// (sinal guardado fica, para ninguem esquecer dele). Cliente com pacote em
// andamento fica com o lembrete do pacote. Respeita "Nao quer mais", horario
// ja marcado e a trava de 15 dias. Ate 10 por dia, a partir das 10h, em dia
// de atendimento.

export const CATEGORIA_REMARCACAO = "Remarcação";
export const DIAS_ATE_MENSAGEM = 5;
export const DIAS_MAX_SEM_ESCOLHA = 30;
export const DIAS_SAI_DA_LISTA = 30;
const LIMITE_POR_DIA = 10;
const UM_DIA = 24 * 60 * 60 * 1000;

type Pendente = {
  id: number;
  clienteId: number;
  data: Date;
  desmarcadoEm: Date | null;
  remarcarChamarEm: Date | null;
  remarcarElaChama: boolean;
  remarcarMensagemEm: Date | null;
};

/** Dia em que a mensagem automatica sairia (null = nao sai sozinha). */
export function diaDaMensagem(item: Pendente, agora: Date = new Date()): Date | null {
  if (item.remarcarElaChama || item.remarcarMensagemEm) return null;
  if (item.remarcarChamarEm) return item.remarcarChamarEm;
  const desde = item.desmarcadoEm ?? item.data;
  if (desde.getTime() < agora.getTime() - DIAS_MAX_SEM_ESCOLHA * UM_DIA) return null;
  return new Date(desde.getTime() + DIAS_ATE_MENSAGEM * UM_DIA);
}

/** Clientes com pacote em andamento (o lembrete do pacote cuida delas). */
export async function clientesComPacote(clienteIds: number[]) {
  if (clienteIds.length === 0) return new Set<number>();
  const pacotes = await prisma.pacoteCliente.findMany({
    where: { clienteId: { in: clienteIds }, status: { in: ["Aberto", "Quitado"] }, sessoes: { not: null } },
    select: { clienteId: true },
  });
  return new Set(pacotes.map((item) => item.clienteId));
}

export async function enviarLembretesRemarcar(agora: Date = new Date()) {
  const modo = modoLembreteRemarcar();
  if (modo === "desligado") return { enviados: 0, motivo: "desligado" };

  const { hojeISO, hora } = agoraSaoPaulo(agora);
  const inicioHoje = inicioDia(hojeISO);

  if (modo === "teste") {
    const jaTestou = await prisma.whatsappEvento.count({
      where: { tipo: "teste-remarcar", acao: { startsWith: "enviado" }, createdAt: { gte: inicioHoje } },
    });
    if (jaTestou > 0) return { enviados: 0, motivo: "teste já enviado hoje" };
    const destino = process.env.WHATSAPP_TELEFONE_TESTE!;
    const resultado = await enviarLembreteRemarcarWhatsapp({
      agendamentoId: 0,
      telefone: destino,
      primeiroNome: "Teste",
      procedimento: "limpeza de pele",
    });
    await prisma.whatsappEvento.create({
      data: {
        tipo: "teste-remarcar",
        telefone: destino,
        acao: resultado.ok ? `enviado (${resultado.template})` : `erro: ${resultado.erro}`,
        bruto: "{}",
      },
    });
    return { enviados: resultado.ok ? 1 : 0, motivo: "teste" };
  }

  if (hora < horaEnvioConfirmacao() || hora >= 20) return { enviados: 0, motivo: "fora do horário" };
  if (diaSemAtendimento(hojeISO).fechado) return { enviados: 0, motivo: "dia sem atendimento" };

  // Sem resposta 30 dias depois da mensagem: sai da lista (sinal guardado fica).
  const corteSaida = new Date(agora.getTime() - DIAS_SAI_DA_LISTA * UM_DIA);
  const vencidos = await prisma.agendamento.findMany({
    where: { aguardandoRemarcacao: true, sinalGuardado: false, remarcarMensagemEm: { lt: corteSaida } },
    select: { id: true, observacoes: true },
    take: 50,
  });
  for (const item of vencidos) {
    await prisma.agendamento.update({
      where: { id: item.id },
      data: {
        aguardandoRemarcacao: false,
        observacoes: [item.observacoes?.trim(), "[Saiu da lista Para remarcar: sem resposta 30 dias depois da mensagem.]"]
          .filter(Boolean)
          .join("\n"),
      },
    });
  }

  const [enviadasHoje, falhasHoje] = await Promise.all([
    prisma.comunicacaoRegistro.count({
      where: { categoria: CATEGORIA_REMARCACAO, usuario: "Envio automático", createdAt: { gte: inicioHoje } },
    }),
    prisma.whatsappEvento.findMany({
      where: { tipo: "remarcar-erro", createdAt: { gte: inicioHoje } },
      select: { agendamentoId: true },
    }),
  ]);
  const restam = LIMITE_POR_DIA - enviadasHoje;
  if (restam <= 0) return { enviados: 0, motivo: "limite do dia" };

  const pendentes = await prisma.agendamento.findMany({
    where: {
      aguardandoRemarcacao: true,
      remarcarElaChama: false,
      remarcarMensagemEm: null,
      semMensagemAutomatica: false,
    },
    select: {
      id: true,
      clienteId: true,
      data: true,
      procedimento: true,
      desmarcadoEm: true,
      remarcarChamarEm: true,
      remarcarElaChama: true,
      remarcarMensagemEm: true,
      cliente: { select: { nome: true, whatsapp: true, telefone: true, status: true, reativacaoSituacao: true } },
    },
    orderBy: { desmarcadoEm: "asc" },
    take: 200,
  });
  const vencem = pendentes.filter((item) => {
    const dia = diaDaMensagem(item, agora);
    return dia !== null && dia.getTime() <= agora.getTime();
  });
  if (vencem.length === 0) return { enviados: 0, motivo: "ninguém hoje" };

  const ids = Array.from(new Set(vencem.map((item) => item.clienteId)));
  const [comHorario, comPacote, recentes] = await Promise.all([
    prisma.agendamento.findMany({
      where: { clienteId: { in: ids }, data: { gte: agora }, status: { notIn: ["Cancelado", "Faltou"] } },
      select: { clienteId: true },
    }),
    clientesComPacote(ids),
    chamadasRecentes(ids, { agora }),
  ]);
  const marcadas = new Set(comHorario.map((item) => item.clienteId));
  const falharam = new Set(falhasHoje.map((item) => item.agendamentoId));
  const jaNestaRodada = new Set<number>();

  let enviados = 0;
  for (const item of vencem) {
    if (enviados >= restam) break;
    if (marcadas.has(item.clienteId) || comPacote.has(item.clienteId) || recentes.has(item.clienteId)) continue;
    if (jaNestaRodada.has(item.clienteId) || falharam.has(item.id)) continue;
    if (item.cliente.status === "Inativa" || item.cliente.reativacaoSituacao === "Não quer mais") continue;
    const telefone = (item.cliente.whatsapp || item.cliente.telefone || "").trim();
    if (!telefone) continue;

    const procedimento = item.procedimento.trim().toLocaleLowerCase("pt-BR");
    const resultado = await enviarLembreteRemarcarWhatsapp({
      agendamentoId: item.id,
      telefone,
      primeiroNome: primeiroNome(item.cliente.nome),
      procedimento,
    });
    if (!resultado.ok) {
      await prisma.whatsappEvento
        .create({ data: { tipo: "remarcar-erro", telefone, agendamentoId: item.id, acao: `erro: ${resultado.erro} (${item.cliente.nome})`, bruto: "{}" } })
        .catch(() => undefined);
      continue;
    }
    jaNestaRodada.add(item.clienteId);
    await prisma.$transaction([
      prisma.agendamento.update({ where: { id: item.id }, data: { remarcarMensagemEm: agora } }),
      prisma.comunicacaoRegistro.create({
        data: {
          clienteId: item.clienteId,
          agendamentoId: item.id,
          destinatarioNome: item.cliente.nome,
          telefone,
          categoria: CATEGORIA_REMARCACAO,
          canal: "WhatsApp",
          mensagem: `Vamos remarcar? (automático, ${resultado.template}): ${procedimento}`,
          status: "Enviada",
          usuario: "Envio automático",
          abertoEm: agora,
          enviadoEm: agora,
        },
      }),
    ]);
    enviados += 1;
  }
  return { enviados, motivo: "ligado" };
}

/**
 * "Sentimos sua falta hoje" (modelo cliente_faltou), na hora em que a equipe
 * marca "Faltou" na Agenda. So no mesmo dia do horario (o texto diz "hoje"),
 * das 8h as 21h, com o "Vamos remarcar?" ligado. Conta como a mensagem de
 * remarcar (nao sai outra 5 dias depois). Devolve true quando foi enviada;
 * false = a equipe manda a mensagem pronta pelo WhatsApp, como antes.
 */
export async function enviarFaltaAutomatica(agendamentoId: number, agora: Date = new Date()) {
  if (modoLembreteRemarcar() !== "ligado") return false;
  const { hojeISO, hora } = agoraSaoPaulo(agora);
  if (hora < 8 || hora >= 21) return false;

  const item = await prisma.agendamento.findUnique({
    where: { id: agendamentoId },
    select: {
      id: true,
      data: true,
      status: true,
      clienteId: true,
      procedimento: true,
      semMensagemAutomatica: true,
      remarcarMensagemEm: true,
      cliente: { select: { nome: true, whatsapp: true, telefone: true, status: true, reativacaoSituacao: true } },
    },
  });
  if (!item || item.status !== "Faltou" || item.semMensagemAutomatica || item.remarcarMensagemEm) return false;
  if (item.data.toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" }) !== hojeISO) return false;
  if (item.cliente.status === "Inativa" || item.cliente.reativacaoSituacao === "Não quer mais") return false;
  const telefone = (item.cliente.whatsapp || item.cliente.telefone || "").trim();
  const nome = primeiroNome(item.cliente.nome);
  if (!telefone || !nome) return false;

  const procedimento = item.procedimento.trim().toLocaleLowerCase("pt-BR");
  const resultado = await enviarModeloNomeProcedimento({
    template: templateDaFalta(),
    telefone,
    primeiroNome: nome,
    procedimento,
    botoes: [`REMARCAR_SIM:${item.id}`, `REMARCAR_DEPOIS:${item.id}`],
  });
  if (!resultado.ok) {
    await prisma.whatsappEvento
      .create({ data: { tipo: "falta-erro", telefone, agendamentoId: item.id, acao: `erro: ${resultado.erro} (${item.cliente.nome})`, bruto: "{}" } })
      .catch(() => undefined);
    return false;
  }
  const texto = `Oi, ${nome}! Sentimos sua falta hoje no horário de ${procedimento} 💛 Imprevistos acontecem! Quer que a gente separe um novo horário pra você? [Quero remarcar] [Agora não]`;
  await prisma.$transaction([
    prisma.agendamento.update({ where: { id: item.id }, data: { remarcarMensagemEm: agora } }),
    prisma.comunicacaoRegistro.create({
      data: {
        clienteId: item.clienteId,
        agendamentoId: item.id,
        destinatarioNome: item.cliente.nome,
        telefone,
        categoria: "Falta",
        canal: "WhatsApp",
        mensagem: `Falta (automático, ${resultado.template}): ${texto}`,
        status: "Enviada",
        usuario: "Envio automático",
        abertoEm: agora,
        enviadoEm: agora,
      },
    }),
  ]);
  await guardarMensagemAutomatica(telefone, texto);
  return true;
}
