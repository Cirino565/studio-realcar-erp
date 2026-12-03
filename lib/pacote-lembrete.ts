import { prisma } from "@/lib/prisma";
import { agoraSaoPaulo, inicioDia, primeiroNome } from "@/lib/aniversario-automatico";
import { chamadasRecentes } from "@/lib/contato-recente";
import {
  enviarLembretePacoteWhatsapp,
  horaEnvioConfirmacao,
  modoLembretePacote,
} from "@/lib/whatsapp-api";

// Lembrete de sessoes do pacote, enviado sozinho pelo WhatsApp oficial
// (modelo de Utilidade: fala de algo que a cliente ja comprou).
//
// Quem recebe: cliente com pacote (Aberto ou Quitado) que ainda tem sessoes,
// sem horario marcado, e que nao vem ha mais tempo que o prazo do
// procedimento (o cadastrado em Configuracoes; sem prazo, 30 dias).
//
// Regras para nao incomodar:
//  - no maximo 1 lembrete a cada 30 dias por cliente;
//  - no maximo 3 lembretes seguidos sem ela voltar (depois para);
//  - respeita "Nao quero receber" / "Nao quer mais" e a trava de 15 dias
//    (recebeu retorno, aniversario ou promocao ha pouco: espera).

export const CATEGORIA_PACOTE = "Pacote";
const UM_DIA = 24 * 60 * 60 * 1000;
const PRAZO_PADRAO_DIAS = 30;
const DIAS_ENTRE_LEMBRETES = 30;
const MAX_LEMBRETES_SEGUIDOS = 3;
const LIMITE_POR_RODADA = 30;
const MAX_ERROS_POR_DIA = 2;

function normalizar(texto: string) {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

export function textoSessoes(restantes: number) {
  return restantes === 1 ? "1 sessão" : `${restantes} sessões`;
}

/** Prazo do procedimento cujo nome aparece no nome do pacote (o mais longo ganha). */
export function prazoDoPacote(descricao: string, prazos: Array<{ nome: string; dias: number }>) {
  const texto = normalizar(descricao);
  const achados = prazos
    .filter((item) => item.dias > 0 && texto.includes(normalizar(item.nome)))
    .sort((a, b) => b.nome.length - a.nome.length);
  return achados[0]?.dias ?? PRAZO_PADRAO_DIAS;
}

export type CandidataPacote = {
  clienteId: number;
  nome: string;
  telefone: string;
  pacote: string;
  restantes: number;
};

/** Quem deve receber o lembrete hoje (sem enviar nada). */
export async function listarLembretesPacotePendentes(agora: Date = new Date()): Promise<CandidataPacote[]> {
  const hoje = agoraSaoPaulo(agora);
  const inicioHoje = inicioDia(hoje.hojeISO);

  const pacotes = await prisma.pacoteCliente.findMany({
    where: {
      status: { in: ["Aberto", "Quitado"] },
      sessoes: { not: null },
      cliente: {
        status: { not: "Inativa" },
        OR: [{ reativacaoSituacao: null }, { reativacaoSituacao: { not: "Não quer mais" } }],
      },
    },
    select: {
      id: true,
      clienteId: true,
      descricao: true,
      sessoes: true,
      sessoesFeitas: true,
      createdAt: true,
      cliente: { select: { nome: true, whatsapp: true, telefone: true } },
    },
    orderBy: { createdAt: "asc" },
  });

  // Um lembrete por cliente: o pacote com mais sessoes sobrando.
  const porCliente = new Map<number, (typeof pacotes)[number] & { restantes: number }>();
  for (const pacote of pacotes) {
    const restantes = (pacote.sessoes ?? 0) - pacote.sessoesFeitas;
    if (restantes <= 0) continue;
    const atual = porCliente.get(pacote.clienteId);
    if (!atual || restantes > atual.restantes) porCliente.set(pacote.clienteId, { ...pacote, restantes });
  }
  if (porCliente.size === 0) return [];

  const ids = Array.from(porCliente.keys());
  const [prazos, futuros, ultimasVisitas, lembretes, recentes] = await Promise.all([
    prisma.procedimentoServico.findMany({
      where: { intervaloRetornoDias: { not: null } },
      select: { nome: true, intervaloRetornoDias: true },
    }),
    // Quem ja tem horario de hoje em diante nao precisa de lembrete.
    prisma.agendamento.findMany({
      where: { clienteId: { in: ids }, data: { gte: inicioHoje }, status: { notIn: ["Cancelado", "Faltou"] } },
      select: { clienteId: true },
      distinct: ["clienteId"],
    }),
    prisma.agendamento.groupBy({
      by: ["clienteId"],
      where: { clienteId: { in: ids }, status: "Atendido" },
      _max: { data: true },
    }),
    prisma.comunicacaoRegistro.findMany({
      where: {
        clienteId: { in: ids },
        categoria: CATEGORIA_PACOTE,
        OR: [{ status: "Enviada" }, { enviadoEm: { not: null } }],
      },
      select: { clienteId: true, createdAt: true },
    }),
    chamadasRecentes(ids, { ignorar: [CATEGORIA_PACOTE], agora }),
  ]);

  const listaPrazos = prazos.map((item) => ({ nome: item.nome, dias: item.intervaloRetornoDias ?? 0 }));
  const comHorario = new Set(futuros.map((item) => item.clienteId));
  const ultimaVisita = new Map(ultimasVisitas.map((item) => [item.clienteId, item._max.data]));

  const resultado: CandidataPacote[] = [];
  for (const [clienteId, pacote] of porCliente) {
    if (comHorario.has(clienteId) || recentes.has(clienteId)) continue;
    const telefone = (pacote.cliente.whatsapp || pacote.cliente.telefone || "").trim();
    if (!telefone) continue;

    const visita = ultimaVisita.get(clienteId);
    const desde = visita && visita > pacote.createdAt ? visita : pacote.createdAt;
    const prazo = prazoDoPacote(pacote.descricao, listaPrazos);
    if (agora.getTime() - desde.getTime() < prazo * UM_DIA) continue;

    const enviados = lembretes.filter((item) => item.clienteId === clienteId && item.createdAt > desde);
    if (enviados.length >= MAX_LEMBRETES_SEGUIDOS) continue;
    const ultimo = enviados.reduce<Date | null>((maior, item) => (!maior || item.createdAt > maior ? item.createdAt : maior), null);
    if (ultimo && agora.getTime() - ultimo.getTime() < DIAS_ENTRE_LEMBRETES * UM_DIA) continue;

    resultado.push({
      clienteId,
      nome: pacote.cliente.nome,
      telefone,
      pacote: pacote.descricao.trim(),
      restantes: pacote.restantes,
    });
  }
  return resultado;
}

/** Manda os lembretes de hoje. Seguro rodar varias vezes. */
export async function enviarLembretesPacotePendentes(agora: Date = new Date()) {
  const modo = modoLembretePacote();
  if (modo === "desligado") return { enviados: 0, motivo: "desligado" };

  const hoje = agoraSaoPaulo(agora);
  if (modo !== "teste" && (hoje.hora < horaEnvioConfirmacao() || hoje.hora >= 20)) {
    return { enviados: 0, motivo: "fora do horário" };
  }

  if (modo === "teste") {
    const jaTestou = await prisma.whatsappEvento.count({
      where: { tipo: "teste-pacote", acao: { startsWith: "enviado" }, createdAt: { gte: inicioDia(hoje.hojeISO) } },
    });
    if (jaTestou > 0) return { enviados: 0, motivo: "teste já enviado hoje" };
    const destino = process.env.WHATSAPP_TELEFONE_TESTE!;
    const resultado = await enviarLembretePacoteWhatsapp({
      clienteId: 0,
      telefone: destino,
      primeiroNome: "Teste",
      sessoesRestantes: textoSessoes(3),
      pacote: "Depilação a laser · 6 sessões",
    });
    const acao = resultado.ok ? `enviado (${resultado.template})` : `erro: ${resultado.erro}`;
    await prisma.whatsappEvento.create({ data: { tipo: "teste-pacote", telefone: destino, acao, bruto: "{}" } });
    console.log(`[whatsapp] teste lembrete de pacote: ${acao}`);
    return { enviados: resultado.ok ? 1 : 0, motivo: "teste" };
  }

  const candidatas = await listarLembretesPacotePendentes(agora);
  if (candidatas.length === 0) return { enviados: 0, motivo: "ninguém para lembrar" };

  const errosHoje = await prisma.whatsappEvento.findMany({
    where: { tipo: "pacote-erro", createdAt: { gte: inicioDia(hoje.hojeISO) } },
    select: { telefone: true },
  });
  const errosPorTelefone = new Map<string, number>();
  for (const erro of errosHoje) {
    if (erro.telefone) errosPorTelefone.set(erro.telefone, (errosPorTelefone.get(erro.telefone) ?? 0) + 1);
  }

  let enviados = 0;
  for (const item of candidatas.slice(0, LIMITE_POR_RODADA)) {
    if ((errosPorTelefone.get(item.telefone) ?? 0) >= MAX_ERROS_POR_DIA) continue;
    const resultado = await enviarLembretePacoteWhatsapp({
      clienteId: item.clienteId,
      telefone: item.telefone,
      primeiroNome: primeiroNome(item.nome),
      sessoesRestantes: textoSessoes(item.restantes),
      pacote: item.pacote,
    });
    if (!resultado.ok) {
      await prisma.whatsappEvento
        .create({ data: { tipo: "pacote-erro", telefone: item.telefone, acao: `erro: ${resultado.erro}`, bruto: "{}" } })
        .catch(() => undefined);
      continue;
    }
    const momento = new Date();
    await prisma.comunicacaoRegistro.create({
      data: {
        clienteId: item.clienteId,
        destinatarioNome: item.nome,
        telefone: item.telefone,
        categoria: CATEGORIA_PACOTE,
        canal: "WhatsApp",
        mensagem: `Lembrete de sessões do pacote (automático, ${resultado.template}): ${textoSessoes(item.restantes)} de ${item.pacote}`,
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
