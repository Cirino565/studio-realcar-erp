import crypto from "node:crypto";

import { prisma } from "@/lib/prisma";
import { enviarPush } from "@/lib/push";
import { finalTelefone } from "@/lib/whatsapp-api";

// Respostas das clientes aos botoes da confirmacao (Confirmo / Preciso remarcar).

const FUSO = "America/Sao_Paulo";

/** Assinatura da Telnyx (Ed25519 sobre "timestamp|corpo"). */
export function assinaturaTelnyxValida(corpo: string, assinatura: string | null, timestamp: string | null) {
  const chavePublica = process.env.TELNYX_PUBLIC_KEY;
  if (!chavePublica || !assinatura || !timestamp) return false;
  const segundos = Number(timestamp);
  if (!Number.isFinite(segundos) || Math.abs(Date.now() / 1000 - segundos) > 5 * 60) return false;
  try {
    const bruta = Buffer.from(chavePublica.trim(), "base64");
    // Chave Ed25519 "crua" (32 bytes) vira o formato que o Node entende.
    const der = bruta.length === 32 ? Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), bruta]) : bruta;
    const chave = crypto.createPublicKey({ key: der, format: "der", type: "spki" });
    return crypto.verify(null, Buffer.from(`${timestamp}|${corpo}`), chave, Buffer.from(assinatura, "base64"));
  } catch {
    return false;
  }
}

function texto(valor: unknown): string {
  return typeof valor === "string" ? valor : "";
}

function normalizar(valor: string) {
  return valor.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

type Evento = {
  data?: {
    event_type?: string;
    id?: string;
    payload?: {
      id?: string;
      direction?: string;
      from?: { phone_number?: string };
    };
  };
};

/**
 * Trata um aviso da Telnyx. Guarda o aviso bruto (para o primeiro teste) e,
 * se for o toque num botao, confirma o agendamento ou avisa a equipe.
 */
export async function processarEventoWhatsapp(corpo: string) {
  let evento: Evento;
  try {
    evento = JSON.parse(corpo) as Evento;
  } catch {
    return { acao: "ignorado (json invalido)" };
  }

  const tipo = texto(evento.data?.event_type) || "desconhecido";
  const payload = evento.data?.payload;
  const mensagemId = texto(payload?.id) || texto(evento.data?.id) || null;
  const telefone = texto(payload?.from?.phone_number) || null;

  // Mesmo aviso duas vezes? So o primeiro conta.
  if (mensagemId) {
    const repetido = await prisma.whatsappEvento.findUnique({ where: { mensagemId }, select: { id: true } });
    if (repetido) return { acao: "repetido" };
  }

  let acao = "registrado";
  let agendamentoId: number | null = null;

  if (tipo === "message.received" && payload?.direction !== "outbound") {
    // O formato do clique no botao muda conforme a plataforma: procura o codigo
    // CONFIRMAR:id / REMARCAR:id em qualquer lugar do aviso, e se nao houver,
    // o texto do botao ("Confirmo" / "Preciso remarcar").
    const codigo = corpo.match(/\b(CONFIRMAR|REMARCAR):(\d{1,9})\b/);
    let pedido: "CONFIRMAR" | "REMARCAR" | null = codigo ? (codigo[1] as "CONFIRMAR" | "REMARCAR") : null;
    if (!pedido) {
      const conteudo = normalizar(corpo);
      if (/"(text|title|body)"\s*:\s*"confirmo"/.test(conteudo)) pedido = "CONFIRMAR";
      else if (/"(text|title|body)"\s*:\s*"preciso remarcar"/.test(conteudo)) pedido = "REMARCAR";
    }

    if (pedido && telefone) {
      const agendamento = await acharAgendamento(codigo ? Number(codigo[2]) : null, telefone);
      if (agendamento) {
        agendamentoId = agendamento.id;
        acao = pedido === "CONFIRMAR" ? await confirmar(agendamento) : await pedirRemarcacao(agendamento);
      } else {
        acao = `${pedido.toLowerCase()}: agendamento não encontrado`;
      }
    }
  }

  await prisma.whatsappEvento
    .create({ data: { mensagemId, tipo, telefone, agendamentoId, acao, bruto: corpo.slice(0, 20000) } })
    .catch(() => undefined);

  return { acao };
}

type AgendamentoResposta = {
  id: number;
  data: Date;
  status: string;
  procedimento: string;
  cliente: { nome: string };
};

async function acharAgendamento(id: number | null, telefone: string): Promise<AgendamentoResposta | null> {
  const final = finalTelefone(telefone);
  const selecao = {
    id: true,
    data: true,
    status: true,
    procedimento: true,
    cliente: { select: { nome: true, whatsapp: true, telefone: true } },
  } as const;

  const doTelefone = (item: { cliente: { whatsapp: string | null; telefone: string | null } }) =>
    final.length === 8 &&
    (finalTelefone(item.cliente.whatsapp) === final || finalTelefone(item.cliente.telefone) === final);

  if (id) {
    const porId = await prisma.agendamento.findUnique({ where: { id }, select: selecao });
    // So vale se o telefone de quem respondeu for o da cliente do agendamento.
    if (porId && doTelefone(porId)) return porId;
  }

  // Sem codigo: o proximo agendamento (ate 4 dias) dessa cliente.
  const proximos = await prisma.agendamento.findMany({
    where: {
      data: { gte: new Date(Date.now() - 2 * 60 * 60 * 1000), lt: new Date(Date.now() + 4 * 24 * 60 * 60 * 1000) },
      status: { in: ["Agendado", "Confirmado"] },
    },
    select: selecao,
    orderBy: { data: "asc" },
    take: 200,
  });
  return proximos.find(doTelefone) ?? null;
}

function quando(data: Date) {
  const dia = data.toLocaleDateString("pt-BR", { timeZone: FUSO, weekday: "short", day: "2-digit", month: "2-digit" });
  const hora = data.toLocaleTimeString("pt-BR", { timeZone: FUSO, hour: "2-digit", minute: "2-digit" });
  return `${dia} às ${hora}`;
}

async function confirmar(agendamento: AgendamentoResposta) {
  if (agendamento.status !== "Agendado") return `confirmar: já estava ${agendamento.status}`;
  await prisma.$transaction([
    prisma.agendamento.update({ where: { id: agendamento.id }, data: { status: "Confirmado" } }),
    prisma.auditoria.create({
      data: {
        modulo: "Agenda",
        acao: "Cliente confirmou pelo WhatsApp",
        entidade: "Agendamento",
        entidadeId: String(agendamento.id),
        usuario: "Cliente (WhatsApp)",
        detalhes: `${agendamento.cliente.nome} confirmou ${agendamento.procedimento} (${quando(agendamento.data)}).`,
      },
    }),
  ]);
  return "confirmado";
}

async function pedirRemarcacao(agendamento: AgendamentoResposta) {
  await prisma.auditoria.create({
    data: {
      modulo: "Agenda",
      acao: "Cliente pediu para remarcar pelo WhatsApp",
      entidade: "Agendamento",
      entidadeId: String(agendamento.id),
      usuario: "Cliente (WhatsApp)",
      detalhes: `${agendamento.cliente.nome} pediu para remarcar ${agendamento.procedimento} (${quando(agendamento.data)}).`,
    },
  });
  const dataISO = agendamento.data.toLocaleDateString("sv-SE", { timeZone: FUSO });
  await enviarPush({
    titulo: "Cliente pediu para remarcar",
    corpo: `${agendamento.cliente.nome}\n${agendamento.procedimento} · ${quando(agendamento.data)}\nChame no WhatsApp para combinar o novo horário.`,
    url: `/agenda?data=${dataISO}`,
    tag: `remarcar-${agendamento.id}`,
  }).catch(() => undefined);
  return "pediu para remarcar (equipe avisada)";
}
