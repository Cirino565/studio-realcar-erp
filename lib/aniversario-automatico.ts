import { prisma } from "@/lib/prisma";
import { chamadasRecentes } from "@/lib/contato-recente";
import {
  DIAS_VALIDADE_PRESENTE,
  enviarAniversarioWhatsapp,
  horaEnvioConfirmacao,
  modoAniversarioAutomatico,
  presenteDoAniversario,
} from "@/lib/whatsapp-api";

// "Feliz aniversario" com presente, enviado sozinho pelo WhatsApp oficial no
// dia do aniversario (a partir da mesma hora da confirmacao, padrao 10h).
//
// Regras:
//  - uma vez por ano por cliente (o presente tambem);
//  - nao manda para quem tocou em "Nao quero receber" (ou marcou "Nao quer
//    mais" no Retornos) nem para cliente inativa;
//  - respeita a trava de 15 dias (recebeu retorno/promocao ha pouco: pula);
//  - registra em Comunicacoes: o botao do Painel fica cinza ("Enviada") e a
//    Agenda mostra "entregar o presente" no proximo atendimento.

const FUSO = "America/Sao_Paulo";
export const CATEGORIA_ANIVERSARIO = "Aniversário";
/** Comeco do texto do registro: e por ele que a Agenda acha o presente. */
export const PREFIXO_REGISTRO_PRESENTE = "Presente de aniversário";
const LIMITE_POR_RODADA = 30;
const MAX_ERROS_POR_DIA = 2;

export function agoraSaoPaulo(agora: Date) {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: FUSO,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(agora);
  const valor = (tipo: string) => partes.find((parte) => parte.type === tipo)?.value ?? "";
  return {
    ano: Number(valor("year")),
    mes: Number(valor("month")),
    dia: Number(valor("day")),
    hojeISO: `${valor("year")}-${valor("month")}-${valor("day")}`,
    hora: Number(valor("hour")),
  };
}

export function inicioDia(dataISO: string) {
  return new Date(`${dataISO}T00:00:00-03:00`);
}

function anoBissexto(ano: number) {
  return (ano % 4 === 0 && ano % 100 !== 0) || ano % 400 === 0;
}

/** Faz aniversario hoje? Quem nasceu em 29/02 comemora em 28/02 nos anos comuns. */
export function fazAniversarioHoje(nascimento: Date, hoje: { ano: number; mes: number; dia: number }) {
  const mes = nascimento.getUTCMonth() + 1;
  const dia = nascimento.getUTCDate();
  if (mes === hoje.mes && dia === hoje.dia) return true;
  return mes === 2 && dia === 29 && !anoBissexto(hoje.ano) && hoje.mes === 2 && hoje.dia === 28;
}

export function primeiroNome(nome: string) {
  const primeiro = nome.trim().split(/\s+/)[0] || "";
  return primeiro ? primeiro.charAt(0).toLocaleUpperCase("pt-BR") + primeiro.slice(1).toLocaleLowerCase("pt-BR") : "";
}

/** Data limite do presente: hoje + 30 dias ("15/01"). */
export function validadePresente(agora: Date) {
  const limite = new Date(agora.getTime() + DIAS_VALIDADE_PRESENTE * 24 * 60 * 60 * 1000);
  return {
    limite,
    curta: new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: FUSO }).format(limite),
  };
}

/**
 * Manda os aniversarios de hoje que faltam. Seguro rodar varias vezes: quem
 * ja recebeu neste ano nao recebe de novo.
 */
export async function enviarAniversariosPendentes(agora: Date = new Date()) {
  const modo = modoAniversarioAutomatico();
  if (modo === "desligado") return { enviados: 0, motivo: "desligado" };

  const hoje = agoraSaoPaulo(agora);
  // So em horario comercial. No modo teste vai so para o celular do dono.
  if (modo !== "teste" && (hoje.hora < horaEnvioConfirmacao() || hoje.hora >= 20)) {
    return { enviados: 0, motivo: "fora do horário" };
  }

  const presente = presenteDoAniversario();
  const validade = validadePresente(agora);

  if (modo === "teste") {
    // Uma mensagem de teste por dia, para o numero de teste (mesmo sem
    // aniversariante hoje), para conferir o modelo e os botoes.
    const jaTestou = await prisma.whatsappEvento.count({
      where: { tipo: "teste-aniversario", acao: { startsWith: "enviado" }, createdAt: { gte: inicioDia(hoje.hojeISO) } },
    });
    if (jaTestou > 0) return { enviados: 0, motivo: "teste já enviado hoje" };

    const destino = process.env.WHATSAPP_TELEFONE_TESTE!;
    const resultado = await enviarAniversarioWhatsapp({
      clienteId: 0,
      telefone: destino,
      primeiroNome: "Teste",
      presente,
      validoAte: validade.curta,
    });
    const acao = resultado.ok ? `enviado (${resultado.template})` : `erro: ${resultado.erro}`;
    await prisma.whatsappEvento.create({
      data: { tipo: "teste-aniversario", telefone: destino, acao, bruto: "{}" },
    });
    console.log(`[whatsapp] teste aniversário: ${acao}`);
    return { enviados: resultado.ok ? 1 : 0, motivo: "teste" };
  }

  const candidatas = await prisma.cliente.findMany({
    where: {
      nascimento: { not: null },
      status: { not: "Inativa" },
      OR: [{ reativacaoSituacao: null }, { reativacaoSituacao: { not: "Não quer mais" } }],
    },
    select: { id: true, nome: true, nascimento: true, whatsapp: true, telefone: true },
  });

  const aniversariantes = candidatas.filter(
    (cliente) => cliente.nascimento && fazAniversarioHoje(cliente.nascimento, hoje),
  );
  if (aniversariantes.length === 0) return { enviados: 0, motivo: "ninguém faz aniversário hoje" };

  const ids = aniversariantes.map((cliente) => cliente.id);
  const [jaReceberam, recentes, errosHoje] = await Promise.all([
    // Ja recebeu a mensagem de aniversario neste ano (manual ou automatica).
    prisma.comunicacaoRegistro.findMany({
      where: {
        clienteId: { in: ids },
        categoria: CATEGORIA_ANIVERSARIO,
        OR: [{ status: "Enviada" }, { enviadoEm: { not: null } }],
        createdAt: { gte: inicioDia(`${hoje.ano}-01-01`) },
      },
      select: { clienteId: true },
    }),
    // Trava de 15 dias (retorno ou promocao recente).
    chamadasRecentes(ids, { ignorar: [CATEGORIA_ANIVERSARIO], agora }),
    // Numero que deu erro hoje: no maximo 2 tentativas (nao fica insistindo).
    prisma.whatsappEvento.findMany({
      where: { tipo: "aniversario-erro", createdAt: { gte: inicioDia(hoje.hojeISO) } },
      select: { telefone: true },
    }),
  ]);

  const recebeu = new Set(jaReceberam.map((item) => item.clienteId));
  const errosPorTelefone = new Map<string, number>();
  for (const erro of errosHoje) {
    if (erro.telefone) errosPorTelefone.set(erro.telefone, (errosPorTelefone.get(erro.telefone) ?? 0) + 1);
  }

  let enviados = 0;
  for (const cliente of aniversariantes.slice(0, LIMITE_POR_RODADA)) {
    if (recebeu.has(cliente.id) || recentes.has(cliente.id)) continue;
    const telefone = (cliente.whatsapp || cliente.telefone || "").trim();
    if (!telefone) continue;
    if ((errosPorTelefone.get(telefone) ?? 0) >= MAX_ERROS_POR_DIA) continue;

    const resultado = await enviarAniversarioWhatsapp({
      clienteId: cliente.id,
      telefone,
      primeiroNome: primeiroNome(cliente.nome),
      presente,
      validoAte: validade.curta,
    });

    if (!resultado.ok) {
      await prisma.whatsappEvento
        .create({ data: { tipo: "aniversario-erro", telefone, acao: `erro: ${resultado.erro}`, bruto: "{}" } })
        .catch(() => undefined);
      continue;
    }

    const momento = new Date();
    await prisma.comunicacaoRegistro.create({
      data: {
        clienteId: cliente.id,
        destinatarioNome: cliente.nome,
        telefone,
        categoria: CATEGORIA_ANIVERSARIO,
        canal: "WhatsApp",
        mensagem: `${PREFIXO_REGISTRO_PRESENTE} (automático, ${resultado.template}): ${presente} · válido até ${validade.curta}`,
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

/**
 * Presentes de aniversario ainda nao entregues: mensagem automatica enviada
 * nos ultimos 30 dias e a cliente ainda nao foi atendida depois dela.
 * Usado pela Agenda (aviso "entregar o presente"). Duas consultas pequenas.
 */
export async function listarPresentesPendentes(agora: Date = new Date()) {
  const UM_DIA = 24 * 60 * 60 * 1000;
  const desde = new Date(agora.getTime() - (DIAS_VALIDADE_PRESENTE + 1) * UM_DIA);

  const registros = await prisma.comunicacaoRegistro.findMany({
    where: {
      categoria: CATEGORIA_ANIVERSARIO,
      mensagem: { startsWith: PREFIXO_REGISTRO_PRESENTE },
      createdAt: { gte: desde },
      clienteId: { not: null },
    },
    select: { clienteId: true, createdAt: true, mensagem: true },
    orderBy: { createdAt: "desc" },
  });

  const ultimoPorCliente = new Map<number, (typeof registros)[number]>();
  for (const registro of registros) {
    if (registro.clienteId && !ultimoPorCliente.has(registro.clienteId)) {
      ultimoPorCliente.set(registro.clienteId, registro);
    }
  }
  if (ultimoPorCliente.size === 0) return [];

  const atendimentos = await prisma.agendamento.findMany({
    where: { clienteId: { in: Array.from(ultimoPorCliente.keys()) }, status: "Atendido", data: { gte: desde } },
    select: { clienteId: true, data: true },
  });

  const pendentes: { clienteId: number; presente: string; validoAte: string }[] = [];
  for (const [clienteId, registro] of ultimoPorCliente) {
    const jaVeio = atendimentos.some((item) => item.clienteId === clienteId && item.data > registro.createdAt);
    if (jaVeio) continue;
    const partes = registro.mensagem.match(/:\s(.+)\s·\sválido até\s(\d{2}\/\d{2})/);
    pendentes.push({
      clienteId,
      presente: partes?.[1] ?? "o presente de aniversário",
      validoAte: partes?.[2] ?? validadePresente(registro.createdAt).curta,
    });
  }
  return pendentes;
}
