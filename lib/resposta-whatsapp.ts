import crypto from "node:crypto";

import { prisma } from "@/lib/prisma";
import { enviarPush } from "@/lib/push";
import { lerReferralDoAviso, nomePerfilDoAviso, registrarLeadDoAnuncio } from "@/lib/lead-anuncio-whatsapp";
import { registrarContatoWhatsapp } from "@/lib/contato-whatsapp";
import { lerMensagemWhatsapp, registrarMensagemDaCliente, registrarMensagemDaEquipe } from "@/lib/atendimento-ia";
import { finalTelefone, modoAtendimentoIa } from "@/lib/whatsapp-api";

// Respostas das clientes aos botoes da confirmacao (Confirmo / Preciso remarcar)
// e do aniversario (Quero agendar / Nao quero receber).

const FUSO = "America/Sao_Paulo";

/** Guarda um aviso que nao passou na assinatura (so para conferir; nada e feito). */
export async function registrarAvisoNaoAssinado(corpo: string, motivo: string) {
  await prisma.whatsappEvento
    .create({ data: { tipo: "nao-assinado", acao: `ignorado: ${motivo}`, bruto: corpo.slice(0, 20000) } })
    .catch(() => undefined);
}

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

type MensagemMeta = { id?: string; from?: string };
type Evento = {
  event_type?: string;
  data?: {
    event_type?: string;
    id?: string;
    payload?: {
      id?: string;
      direction?: string;
      from?: { phone_number?: string } | string;
      messages?: MensagemMeta[];
    };
  };
  // Formato da Meta (webhook da conta do WhatsApp): entry[].changes[].value.messages[]
  entry?: { changes?: { field?: string; value?: { messages?: MensagemMeta[]; statuses?: unknown[] } }[] }[];
};

/**
 * Le o aviso nos dois formatos possiveis: o da Telnyx (data.payload) e o da
 * Meta repassado pela conta do WhatsApp (entry/changes/value/messages).
 */
function lerEvento(evento: Evento) {
  const payload = evento.data?.payload;
  const mensagemMeta =
    evento.entry?.flatMap((item) => item.changes ?? []).flatMap((mudanca) => mudanca.value?.messages ?? [])[0] ??
    payload?.messages?.[0];
  const tipo =
    texto(evento.data?.event_type) ||
    texto(evento.event_type) ||
    (evento.entry ? (mensagemMeta ? "meta.message.received" : "meta.status") : "desconhecido");
  const deTelnyx = typeof payload?.from === "string" ? payload.from : texto(payload?.from?.phone_number);
  const telefone = deTelnyx || texto(mensagemMeta?.from) || null;
  const mensagemId = texto(mensagemMeta?.id) || texto(payload?.id) || texto(evento.data?.id) || null;
  // Mensagem recebida da cliente (nao status de entrega nem envio nosso).
  const recebida =
    payload?.direction !== "outbound" && (Boolean(mensagemMeta) || /received|inbound/i.test(tipo));
  return { tipo, telefone, mensagemId, recebida };
}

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

  const { tipo, telefone, mensagemId, recebida } = lerEvento(evento);

  // Mesmo aviso duas vezes? So o primeiro conta.
  if (mensagemId) {
    const repetido = await prisma.whatsappEvento.findUnique({ where: { mensagemId }, select: { id: true } });
    if (repetido) return { acao: "repetido" };
  }

  let acao = "registrado";
  let agendamentoId: number | null = null;

  // Atendente virtual: o que a equipe mandou pelo aplicativo (eco) e o texto
  // da cliente (para responder e lembrar o assunto).
  const lida = lerMensagemWhatsapp(corpo);
  // A mesma mensagem chega por dois caminhos da Telnyx (conta do WhatsApp e
  // perfil de mensagens), com codigos diferentes: so a primeira conta.
  if (lida && lida.tipo !== "ignorar" && chegouPelosDoisCaminhos(lida)) {
    return { acao: "repetido (mesma mensagem pelo outro caminho da Telnyx)" };
  }
  if (lida?.eco) {
    acao = await registrarMensagemDaEquipe(lida).catch((erro) => {
      console.error("[atendimento-ia] erro ao registrar eco", erro);
      return "eco: erro";
    });
  }

  const respostaLead = recebida && telefone ? await tratarBotaoLead(corpo, telefone) : null;
  const respostaRemarcar = !respostaLead && recebida && telefone ? await tratarBotaoRemarcar(corpo, telefone) : null;
  const respostaAniversario =
    !respostaLead && !respostaRemarcar && recebida && telefone ? await tratarBotaoAniversario(corpo, telefone) : null;

  // "Quero agendar" (ultima chamada do lead) e "Quero remarcar": a atendente
  // virtual (se ligada) ja continua a conversa oferecendo horarios.
  const iaContinua = respostaLead === ACAO_LEAD_QUER || respostaRemarcar === ACAO_REMARCAR_QUER;
  if (iaContinua && lida && !lida.eco) {
    await registrarMensagemDaCliente(lida, nomePerfilDoAviso(corpo)).catch((erro) =>
      console.error("[atendimento-ia] erro ao guardar mensagem do botão", erro),
    );
  }

  if (respostaLead) {
    acao = respostaLead;
  } else if (respostaRemarcar) {
    acao = respostaRemarcar;
  } else if (respostaAniversario) {
    acao = respostaAniversario;
  } else if (recebida) {
    // O formato do clique no botao muda conforme a plataforma: procura o codigo
    // CONFIRMAR:id / PRE_CONFIRMAR:id / REMARCAR:id em qualquer lugar do aviso,
    // e se nao houver, o texto do botao ("Confirmo", "Confirmo o horário",
    // "Preciso remarcar").
    const codigo = corpo.match(/\b(PRE_CONFIRMAR|CONFIRMAR|REMARCAR):(\d{1,9})\b/);
    type Pedido = "CONFIRMAR" | "PRE_CONFIRMAR" | "REMARCAR";
    let pedido: Pedido | null = codigo ? (codigo[1] as Pedido) : null;
    if (!pedido) {
      const conteudo = normalizar(corpo);
      if (/"(text|title|body)"\s*:\s*"confirmo o horario"/.test(conteudo)) pedido = "PRE_CONFIRMAR";
      else if (/"(text|title|body)"\s*:\s*"confirmo"/.test(conteudo)) pedido = "CONFIRMAR";
      else if (/"(text|title|body)"\s*:\s*"preciso remarcar"/.test(conteudo)) pedido = "REMARCAR";
    }

    if (pedido && telefone) {
      // Pre-reserva e confirmada com ate 7 dias de antecedencia: procura mais longe.
      const agendamento = await acharAgendamento(codigo ? Number(codigo[2]) : null, telefone, pedido === "PRE_CONFIRMAR" ? 10 : 4);
      if (agendamento) {
        agendamentoId = agendamento.id;
        acao =
          pedido === "CONFIRMAR"
            ? await confirmar(agendamento)
            : pedido === "PRE_CONFIRMAR"
              ? await confirmarPreReserva(agendamento)
              : await pedirRemarcacao(agendamento);
      } else {
        acao = `${pedido.toLowerCase()}: agendamento não encontrado`;
      }
    } else if (telefone) {
      // Primeira mensagem de quem tocou no anuncio "clique para o WhatsApp":
      // vira lead sozinho (sem responder nada a pessoa).
      try {
        const doAnuncio = await registrarLeadDoAnuncio(corpo, telefone);
        if (doAnuncio) {
          acao = doAnuncio;
        } else {
          // Sem anuncio do Instagram: codigo do Google (landing page) ou organico.
          const contato = await registrarContatoWhatsapp(corpo, telefone);
          if (contato) acao = contato;
        }
      } catch (erro) {
        console.error("[whatsapp] erro ao criar lead do WhatsApp", erro);
        acao = "contato: erro ao criar lead";
      }
      if (lida && !lida.eco) {
        try {
          // Veio de anuncio (Instagram/Facebook): a IA fica sabendo de qual.
          const anuncio = lerReferralDoAviso(corpo)?.referral;
          const deOnde = anuncio
            ? [anuncio.headline, anuncio.body].filter(Boolean).join(" — ").slice(0, 300) || "anúncio do Instagram/Facebook"
            : "";
          const ia = await registrarMensagemDaCliente(lida, nomePerfilDoAviso(corpo), deOnde);
          if (ia) acao = `${acao} · ${ia}`;
        } catch (erro) {
          console.error("[atendimento-ia] erro ao guardar mensagem", erro);
        }
      }
    }
  }

  await prisma.whatsappEvento
    .create({ data: { mensagemId, tipo, telefone, agendamentoId, acao, bruto: corpo.slice(0, 20000) } })
    .catch(() => undefined);

  return { acao };
}

// Assinaturas das ultimas mensagens (numero + texto), por 10 minutos (a Telnyx
// as vezes manda o segundo aviso bem depois, numa nova tentativa). Fica na
// memoria: leve.
const globalDuplicadas = globalThis as unknown as { __whatsappRecentes?: Map<string, number> };
function chegouPelosDoisCaminhos(lida: { eco: boolean; numero: string; texto: string }) {
  const recentes = (globalDuplicadas.__whatsappRecentes ??= new Map());
  const agora = Date.now();
  for (const [chave, quando] of recentes) if (agora - quando > 10 * 60_000) recentes.delete(chave);
  const assinatura = `${lida.eco ? "E" : "C"}|${finalTelefone(lida.numero)}|${lida.texto.trim().toLowerCase()}`;
  if (recentes.has(assinatura)) return true;
  recentes.set(assinatura, agora);
  return false;
}

type AgendamentoResposta = {
  id: number;
  data: Date;
  status: string;
  procedimento: string;
  preReserva: string | null;
  cliente: { nome: string };
};

async function acharAgendamento(id: number | null, telefone: string, dias = 4): Promise<AgendamentoResposta | null> {
  const final = finalTelefone(telefone);
  const selecao = {
    id: true,
    data: true,
    status: true,
    procedimento: true,
    preReserva: true,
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

  // Sem codigo: o proximo agendamento (ate 4 dias, ou 10 na pre-reserva) dessa cliente.
  const proximos = await prisma.agendamento.findMany({
    where: {
      data: { gte: new Date(Date.now() - 2 * 60 * 60 * 1000), lt: new Date(Date.now() + dias * 24 * 60 * 60 * 1000) },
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
    // "Confirmo" da vespera tambem confirma a pre-reserva (sai a etiqueta PRE).
    prisma.agendamento.update({
      where: { id: agendamento.id },
      data: { status: "Confirmado", ...(agendamento.preReserva === "PENDENTE" ? { preReserva: "CONFIRMADA" } : {}) },
    }),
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

/** "Confirmo o horário" da mensagem de pre-reserva (7 dias antes). */
async function confirmarPreReserva(agendamento: AgendamentoResposta) {
  if (agendamento.preReserva !== "PENDENTE") return "pré-reserva: já estava confirmada";
  await prisma.$transaction([
    // So tira a marca de pre-reserva: a confirmacao da vespera continua saindo.
    prisma.agendamento.update({ where: { id: agendamento.id }, data: { preReserva: "CONFIRMADA" } }),
    prisma.auditoria.create({
      data: {
        modulo: "Agenda",
        acao: "Cliente confirmou a pré-reserva pelo WhatsApp",
        entidade: "Agendamento",
        entidadeId: String(agendamento.id),
        usuario: "Cliente (WhatsApp)",
        detalhes: `${agendamento.cliente.nome} confirmou a pré-reserva de ${agendamento.procedimento} (${quando(agendamento.data)}).`,
      },
    }),
  ]);
  const dataISO = agendamento.data.toLocaleDateString("sv-SE", { timeZone: FUSO });
  await enviarPush({
    titulo: "Pré-reserva confirmada",
    corpo: `${agendamento.cliente.nome} confirmou ${agendamento.procedimento} · ${quando(agendamento.data)}.`,
    url: `/agenda?data=${dataISO}`,
    tag: `pre-reserva-${agendamento.id}`,
  }).catch(() => undefined);
  return "pré-reserva confirmada";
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

// ---------------------------------------------------------------------------
// Botoes do "Vamos remarcar?" (lista Para remarcar da Agenda).

/**
 * "Quero remarcar": avisa no celular da equipe. "Agora nao": a cliente passa
 * para "Ela vai chamar" (nenhuma mensagem automatica de remarcar). Devolve
 * null quando o aviso nao e desses botoes.
 */
async function tratarBotaoRemarcar(corpo: string, telefone: string): Promise<string | null> {
  const codigo = corpo.match(/\b(REMARCAR_SIM|REMARCAR_DEPOIS):(\d{1,9})\b/);
  let pedido: "SIM" | "DEPOIS" | null = codigo ? (codigo[1] === "REMARCAR_SIM" ? "SIM" : "DEPOIS") : null;
  const conteudo = normalizar(corpo);
  const porTexto = !pedido;
  if (!pedido) {
    if (/"(text|title|body)"\s*:\s*"quero remarcar"/.test(conteudo)) pedido = "SIM";
    else if (/"(text|title|body)"\s*:\s*"agora nao"/.test(conteudo)) pedido = "DEPOIS";
  }
  if (!pedido) return null;

  const id = codigo ? Number(codigo[2]) : null;
  if (id === 0) {
    if (pedido === "SIM") {
      await enviarPush({
        titulo: "Teste do Vamos remarcar",
        corpo: 'O botão "Quero remarcar" funcionou. Com clientes de verdade, este aviso traz o nome dela.',
        url: "/agenda",
        tag: "remarcar-teste",
      }).catch(() => undefined);
      return "teste remarcar: quero remarcar (aviso enviado)";
    }
    return "teste remarcar: agora não (nada mudou)";
  }

  const final = finalTelefone(telefone);
  if (final.length !== 8) return null;
  const doTelefone = (cliente: { whatsapp: string | null; telefone: string | null }) =>
    finalTelefone(cliente.whatsapp) === final || finalTelefone(cliente.telefone) === final;
  const selecao = {
    id: true,
    procedimento: true,
    clienteId: true,
    cliente: { select: { nome: true, whatsapp: true, telefone: true } },
  } as const;

  let agendamento = id
    ? await prisma.agendamento.findUnique({ where: { id }, select: selecao })
    : null;
  if (agendamento && !doTelefone(agendamento.cliente)) agendamento = null;
  if (!agendamento) {
    // Sem codigo: so vale se ela recebeu o "Vamos remarcar?" nos ultimos 10 dias
    // (o "Agora nao" tambem existe em outras mensagens).
    const recentes = await prisma.agendamento.findMany({
      where: {
        aguardandoRemarcacao: true,
        remarcarMensagemEm: { gte: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000) },
      },
      select: selecao,
      orderBy: { remarcarMensagemEm: "desc" },
      take: 50,
    });
    agendamento = recentes.find((item) => doTelefone(item.cliente)) ?? null;
  }
  if (!agendamento) return porTexto ? null : "remarcar: agendamento não encontrado";

  if (pedido === "DEPOIS") {
    await prisma.$transaction([
      prisma.agendamento.update({
        where: { id: agendamento.id },
        data: { remarcarElaChama: true, remarcarChamarEm: null },
      }),
      prisma.auditoria.create({
        data: {
          modulo: "Agenda",
          acao: "Cliente vai chamar para remarcar",
          entidade: "Agendamento",
          entidadeId: String(agendamento.id),
          usuario: "Cliente (WhatsApp)",
          detalhes: `${agendamento.cliente.nome} tocou em "Agora não" no Vamos remarcar? (${agendamento.procedimento}). Passou para "Ela vai chamar".`,
        },
      }),
    ]);
    return "remarcar: agora não (ela vai chamar)";
  }

  await prisma.auditoria.create({
    data: {
      modulo: "Agenda",
      acao: "Cliente quer remarcar pelo WhatsApp",
      entidade: "Agendamento",
      entidadeId: String(agendamento.id),
      usuario: "Cliente (WhatsApp)",
      detalhes: `${agendamento.cliente.nome} tocou em "Quero remarcar" (${agendamento.procedimento}).`,
    },
  });
  await enviarPush({
    titulo: "Quer remarcar",
    corpo: `${agendamento.cliente.nome}\n${agendamento.procedimento}\nTocou em "Quero remarcar". ${
      modoAtendimentoIa() === "ligado" ? "A atendente virtual já está oferecendo horários." : "Chame no WhatsApp para combinar o dia."
    }`,
    url: "/agenda",
    tag: `remarcar-${agendamento.id}`,
  }).catch(() => undefined);
  return ACAO_REMARCAR_QUER;
}

const ACAO_REMARCAR_QUER = "remarcar: quer remarcar (equipe avisada)";
const ACAO_LEAD_QUER = "última chamada: quer agendar (equipe avisada)";

// ---------------------------------------------------------------------------
// Botoes da ultima chamada do lead (Quero agendar / Nao tenho interesse).

/**
 * "Quero agendar": o lead volta para o funil (Aguardando resposta) e a equipe
 * e avisada. "Nao tenho interesse": fica em Perdido com o motivo "Sem
 * interesse". Devolve null quando o aviso nao e desses botoes.
 */
async function tratarBotaoLead(corpo: string, telefone: string): Promise<string | null> {
  const codigo = corpo.match(/\b(LEAD_AGENDAR|LEAD_SAIR):(\d{1,9})\b/);
  let pedido: "AGENDAR" | "SAIR" | null = codigo ? (codigo[1] === "LEAD_AGENDAR" ? "AGENDAR" : "SAIR") : null;
  const porTexto = !pedido;
  if (!pedido) {
    const conteudo = normalizar(corpo);
    if (/"(text|title|body)"\s*:\s*"nao tenho interesse"/.test(conteudo)) pedido = "SAIR";
    else if (/"(text|title|body)"\s*:\s*"quero agendar"/.test(conteudo)) pedido = "AGENDAR";
  }
  if (!pedido) return null;

  const id = codigo ? Number(codigo[2]) : null;
  if (id === 0) {
    if (pedido === "AGENDAR") {
      await enviarPush({
        titulo: "Teste da última chamada",
        corpo: 'O botão "Quero agendar" funcionou. Com leads de verdade, este aviso traz o nome dela.',
        url: "/marketing",
        tag: "ultima-chamada-teste",
      }).catch(() => undefined);
      return "teste última chamada: quero agendar (aviso enviado)";
    }
    return "teste última chamada: não tenho interesse (nada mudou)";
  }

  const final = finalTelefone(telefone);
  if (final.length !== 8) return null;
  const selecao = { id: true, nome: true, telefone: true, etapa: true, interesse: true } as const;
  let lead = id ? await prisma.lead.findUnique({ where: { id }, select: selecao }) : null;
  if (lead && finalTelefone(lead.telefone) !== final) lead = null;
  if (!lead) {
    // Sem codigo: so vale se ela recebeu a ultima chamada nos ultimos 10 dias
    // ("Quero agendar" tambem existe em outras mensagens).
    const recentes = await prisma.lead.findMany({
      where: { reativacaoEnviadaEm: { gte: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000) } },
      select: selecao,
      orderBy: { reativacaoEnviadaEm: "desc" },
      take: 50,
    });
    lead = recentes.find((item) => finalTelefone(item.telefone) === final) ?? null;
  }
  if (!lead) return porTexto ? null : "última chamada: lead não encontrado";

  const agora = new Date();
  if (pedido === "SAIR") {
    await prisma.$transaction([
      prisma.lead.update({
        where: { id: lead.id },
        data: {
          ...(lead.etapa === "Perdido" ? { motivoPerda: "Sem interesse" } : {}),
          reativacaoResultado: "RESPONDEU",
          reativacaoResultadoEm: agora,
        },
      }),
      prisma.leadInteracao.create({
        data: { leadId: lead.id, tipo: "Reativação", descricao: 'Tocou em "Não tenho interesse" na última chamada.' },
      }),
    ]);
    return "última chamada: não tem interesse";
  }

  const reabrir = lead.etapa === "Perdido";
  await prisma.$transaction([
    prisma.lead.update({
      where: { id: lead.id },
      data: {
        reativacaoResultado: "RESPONDEU",
        reativacaoResultadoEm: agora,
        ...(reabrir ? { etapa: "Aguardando resposta", motivoPerda: null, proximoContatoEm: agora } : {}),
      },
    }),
    prisma.leadInteracao.create({
      data: {
        leadId: lead.id,
        tipo: "Reativação",
        descricao: `Tocou em "Quero agendar" na última chamada.${reabrir ? " Voltou para Aguardando resposta." : ""}`,
      },
    }),
  ]);
  await enviarPush({
    titulo: "Lead quer agendar",
    corpo: `${lead.nome}${lead.interesse ? ` · ${lead.interesse}` : ""}\nTocou em "Quero agendar" na última chamada. ${
      modoAtendimentoIa() === "ligado" ? "A atendente virtual já está oferecendo horários." : "Chame no WhatsApp."
    }`,
    url: "/marketing",
    tag: `lead-agendar-${lead.id}`,
  }).catch(() => undefined);
  return ACAO_LEAD_QUER;
}

// ---------------------------------------------------------------------------
// Botoes da mensagem de aniversario.

/**
 * "Quero agendar": avisa no celular da equipe. "Nao quero receber": a cliente
 * sai de todas as mensagens de chamada (retorno, aniversario, promocao), como o
 * "Nao quer mais" do Retornos. Devolve null quando o aviso nao e desses botoes.
 */
async function tratarBotaoAniversario(corpo: string, telefone: string): Promise<string | null> {
  const codigo = corpo.match(/\b(ANIVERSARIO_AGENDAR|SAIR_LISTA|PACOTE_AGENDAR|PACOTE_DEPOIS|RETORNO_AGENDAR):(\d{1,9})\b/);
  let pedido: "AGENDAR" | "SAIR" | "DEPOIS" | null = codigo
    ? codigo[1] === "SAIR_LISTA"
      ? "SAIR"
      : codigo[1] === "PACOTE_DEPOIS"
        ? "DEPOIS"
        : "AGENDAR"
    : null;
  // De qual mensagem veio o toque (muda so o texto do aviso).
  const origem: "aniversario" | "pacote" | "retorno" | null = codigo
    ? codigo[1].startsWith("PACOTE")
      ? "pacote"
      : codigo[1] === "RETORNO_AGENDAR"
        ? "retorno"
        : "aniversario"
    : null;
  if (!pedido) {
    const conteudo = normalizar(corpo);
    if (/"(text|title|body)"\s*:\s*"quero agendar"/.test(conteudo)) pedido = "AGENDAR";
    else if (/"(text|title|body)"\s*:\s*"nao quero receber"/.test(conteudo)) pedido = "SAIR";
    else if (/"(text|title|body)"\s*:\s*"agora nao"/.test(conteudo)) pedido = "DEPOIS";
  }
  if (!pedido) return null;

  const id = codigo ? Number(codigo[2]) : null;
  const daMensagem =
    origem === "pacote"
      ? "no lembrete das sessões do pacote"
      : origem === "retorno"
        ? 'na mensagem "Saudade de você"'
        : origem === "aniversario"
        ? "na mensagem de aniversário"
        : "na mensagem do WhatsApp";

  const nomeTeste =
    origem === "pacote"
      ? "lembrete do pacote"
      : origem === "retorno"
        ? "Saudade de você"
        : origem === "aniversario"
          ? "aniversário"
          : "botão do WhatsApp";

  // Modo teste: o numero de teste nao e uma cliente. Vale pelo codigo (0) e
  // tambem quando a Telnyx devolve so o texto do botao, vindo do celular de
  // teste (sem o codigo, nao daria para saber que era teste).
  const doCelularDeTeste =
    id === null &&
    finalTelefone(telefone).length === 8 &&
    finalTelefone(telefone) === finalTelefone(process.env.WHATSAPP_TELEFONE_TESTE);
  if (id === 0 || doCelularDeTeste) {
    if (pedido === "AGENDAR") {
      await enviarPush({
        titulo: `Teste do ${nomeTeste}`,
        corpo: 'O botão "Quero agendar" funcionou. Com clientes de verdade, este aviso traz o nome dela.',
        url: "/",
        tag: `${origem ?? "botao"}-teste`,
      }).catch(() => undefined);
      return `teste ${nomeTeste}: quero agendar (aviso enviado)`;
    }
    return `teste ${nomeTeste}: ${pedido === "DEPOIS" ? "agora não" : "não quero receber"} (nada mudou)`;
  }

  const cliente = await acharCliente(id, telefone);
  if (!cliente) {
    const botao = pedido === "AGENDAR" ? "quero agendar" : pedido === "DEPOIS" ? "agora não" : "não quero receber";
    return `${origem === "pacote" ? "pacote" : "aniversário"} (${botao}): cliente não encontrada`;
  }

  if (pedido === "DEPOIS") {
    // "Agora nao": so anota. O proximo lembrete ja espera 30 dias.
    await prisma.auditoria.create({
      data: {
        modulo: "Clientes",
        acao: "Cliente pediu para lembrar depois",
        entidade: "Cliente",
        entidadeId: String(cliente.id),
        usuario: "Cliente (WhatsApp)",
        detalhes: `${cliente.nome} tocou em "Agora não" ${daMensagem}.`,
      },
    });
    return `${origem === "pacote" ? "pacote" : "mensagem"}: agora não (anotado)`;
  }

  if (pedido === "AGENDAR") {
    await prisma.auditoria.create({
      data: {
        modulo: "Clientes",
        acao:
          origem === "pacote"
            ? "Cliente quer agendar (sessão do pacote)"
            : origem === "retorno"
              ? "Cliente quer agendar (Saudade de você)"
              : "Cliente quer agendar (aniversário)",
        entidade: "Cliente",
        entidadeId: String(cliente.id),
        usuario: "Cliente (WhatsApp)",
        detalhes: `${cliente.nome} tocou em "Quero agendar" ${daMensagem}.`,
      },
    });
    await enviarPush({
      titulo:
        origem === "pacote"
          ? "Quer agendar (sessão do pacote)"
          : origem === "retorno"
            ? "Quer agendar (voltou pelo Saudade)"
            : origem === "aniversario"
              ? "Quer agendar (aniversário)"
              : "Quer agendar",
      corpo: `${cliente.nome}\nTocou em "Quero agendar" ${daMensagem}.\nChame no WhatsApp para marcar o horário.`,
      url: `/clientes/${cliente.id}`,
      tag: `${origem ?? "agendar"}-${cliente.id}`,
    }).catch(() => undefined);
    return `${origem ?? "mensagem"}: quer agendar (equipe avisada)`;
  }

  await prisma.$transaction([
    prisma.cliente.update({
      where: { id: cliente.id },
      data: { reativacaoSituacao: "Não quer mais", reativacaoVoltaEm: null, reativacaoAtualizadaEm: new Date() },
    }),
    prisma.auditoria.create({
      data: {
        modulo: "Clientes",
        acao: "Cliente não quer receber mensagens",
        entidade: "Cliente",
        entidadeId: String(cliente.id),
        usuario: "Cliente (WhatsApp)",
        detalhes: `${cliente.nome} tocou em "Não quero receber". Saiu das mensagens de retorno, aniversário, promoção e lembretes de pacote.`,
      },
    }),
  ]);
  return "aniversário: não quer receber (saiu das mensagens)";
}

async function acharCliente(id: number | null, telefone: string) {
  const final = finalTelefone(telefone);
  if (final.length !== 8) return null;
  const doTelefone = (cliente: { whatsapp: string | null; telefone: string | null }) =>
    finalTelefone(cliente.whatsapp) === final || finalTelefone(cliente.telefone) === final;
  const selecao = { id: true, nome: true, whatsapp: true, telefone: true } as const;

  if (id) {
    const porId = await prisma.cliente.findUnique({ where: { id }, select: selecao });
    // So vale se quem respondeu for mesmo a cliente da mensagem.
    if (porId && doTelefone(porId)) return porId;
  }

  // Sem codigo: procura pelo telefone (ultimos 4 digitos no banco, confere os 8).
  const parecidos = await prisma.cliente.findMany({
    where: { OR: [{ whatsapp: { contains: final.slice(-4) } }, { telefone: { contains: final.slice(-4) } }] },
    select: selecao,
    take: 50,
  });
  return parecidos.find(doTelefone) ?? null;
}
