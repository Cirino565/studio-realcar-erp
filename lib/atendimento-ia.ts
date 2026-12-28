import { prisma } from "@/lib/prisma";
import { enviarPush } from "@/lib/push";
import { chaveTelefone } from "@/lib/telefone-chave";
import { acharPorTelefone } from "@/lib/lead-anuncio-whatsapp";
import { calcularHorariosLivresSemana } from "@/lib/horarios-livres-semana";
import { diaParaCliente, horaFalada, juntarComOu, type PeriodoHorario } from "@/lib/horarios-livres";
import { servicoDoInteresse } from "@/lib/procedimento-do-interesse";
import { textoDiasFechados } from "@/lib/dias-fechados";
import { ofereceHorarioHoje } from "@/lib/oferecer-hoje";
import { lerEnsinadas, textoDoConhecimento, type Item as ItemConhecimento } from "@/lib/conhecimento-ia";
import { instrucoesParaIa, lerInstrucoes } from "@/lib/instrucoes-ia";
import { enviarTextoWhatsapp, finalTelefone, modoAtendimentoIa } from "@/lib/whatsapp-api";

/*
 * Atendente virtual (IA) do WhatsApp.
 *
 * - Responde toda mensagem de texto das clientes (espera 20 s para juntar
 *   mensagens seguidas e responder uma vez so).
 * - Usa so dados do sistema: procedimentos e precos da tabela, horario de
 *   funcionamento, sinal, horarios livres da agenda e os horarios da cliente.
 * - Nao marca, nao cancela e nao cobra: quando a cliente quer agendar (ou o
 *   assunto e saude, reclamacao, remarcar...), avisa a equipe no celular e
 *   fica quieta 12 horas nessa conversa.
 * - Alguem da equipe respondeu pelo aplicativo: fica quieta 12 horas.
 * - Numeros ignorados (Configuracoes) nunca sao respondidos.
 * - Limites: 25 respostas por conversa, 100 no dia e 1.000 no mes (aviso no
 *   celular perto do teto; no teto ela para ate o mes virar).
 *
 * Liga com ATENDIMENTO_IA=teste/ligado + ANTHROPIC_API_KEY no Railway, e o
 * botao "Atendente virtual" em Configuracoes > Mensagens (desliga na hora).
 */

const ESPERA_MS = 20_000;
const PAUSA_HORAS = 12;
const MAX_POR_CONVERSA_DIA = 25;
const MAX_POR_DIA = 100;
/** Teto do mes: as primeiras 1.000 respostas nao pagam a Meta (so a Telnyx). */
export const MAX_POR_MES = 1000;
const AVISO_MES = 900;
const HISTORICO = 20;
const UMA_HORA = 60 * 60 * 1000;
const FUSO = "America/Sao_Paulo";
const SEM_RESPOSTA = "[SEM_RESPOSTA]";

type Autor = "CLIENTE" | "IA" | "EQUIPE";

// ---------------------------------------------------------------------------
// Leitura do aviso da Telnyx.

type Objeto = Record<string, unknown>;

function obj(valor: unknown): Objeto | null {
  return valor && typeof valor === "object" && !Array.isArray(valor) ? (valor as Objeto) : null;
}

function txt(valor: unknown): string {
  return typeof valor === "string" ? valor.trim() : "";
}

export type MensagemLida = {
  /** Mensagem mandada pela equipe no aplicativo WhatsApp Business. */
  eco: boolean;
  /** Numero da cliente (no eco e o destinatario). */
  numero: string;
  tipo: "texto" | "midia" | "ignorar";
  texto: string;
};

function numeroDe(valor: unknown): string {
  if (typeof valor === "string") return valor;
  if (Array.isArray(valor)) return numeroDe(valor[0]);
  const item = obj(valor);
  return item ? txt(item.phone_number) || txt(item.wa_id) : "";
}

/** Le o texto (ou o tipo de midia) de um aviso. null = nao e mensagem. */
export function lerMensagemWhatsapp(corpo: string): MensagemLida | null {
  let evento: Objeto;
  try {
    evento = JSON.parse(corpo) as Objeto;
  } catch {
    return null;
  }
  const dados = obj(evento.data);
  const tipoEvento = txt(dados?.event_type);
  const payload = obj(dados?.payload);
  // Formatos aceitos: Telnyx (payload.body / payload.text), Telnyx com o
  // aviso da Meta dentro (payload.messages / payload.message_echoes) e Meta
  // direto (entry[].changes[].value).
  const entradas = Array.isArray(evento.entry) ? (evento.entry as Objeto[]) : [];
  const valores: Objeto[] = [
    ...entradas
      .flatMap((item) => (Array.isArray(item?.changes) ? (item.changes as Objeto[]) : []))
      .map((mudanca) => obj(mudanca?.value))
      .filter((valor): valor is Objeto => Boolean(valor)),
    ...(payload ? [payload] : []),
  ];
  const primeira = (campo: string) =>
    valores.flatMap((valor) => (Array.isArray(valor[campo]) ? (valor[campo] as Objeto[]) : []))[0] ?? null;
  const meta = primeira("messages");
  const metaEco = primeira("message_echoes");
  const contato = primeira("contacts");
  if (!payload && !meta && !metaEco) return null;

  const eco =
    /echo/i.test(tipoEvento) || txt(payload?.origin) === "whatsapp_business_app" || (Boolean(metaEco) && !meta);
  if (!eco && txt(payload?.direction) === "outbound") return null;
  if (!eco && payload && !/received|inbound/i.test(tipoEvento) && !meta) return null;

  const numero = eco
    ? numeroDe(payload?.to) || txt(metaEco?.to)
    : numeroDe(payload?.from) || txt(meta?.from) || txt(contato?.wa_id);
  const corpoMsg = obj(payload?.body) ?? (eco ? metaEco ?? meta : meta);
  const tipoMsg = txt(corpoMsg?.type).toLowerCase();

  if (tipoMsg === "revoke" || tipoMsg === "edit" || tipoMsg === "reaction" || tipoMsg === "system") {
    return { eco, numero, tipo: "ignorar", texto: "" };
  }
  if (["audio", "voice", "image", "video", "document", "sticker", "location", "contacts"].includes(tipoMsg)) {
    const legenda = txt(obj(corpoMsg?.[tipoMsg])?.caption);
    const nomes: Record<string, string> = {
      audio: "[mandou um áudio]",
      voice: "[mandou um áudio]",
      image: "[mandou uma foto]",
      video: "[mandou um vídeo]",
      document: "[mandou um arquivo]",
      sticker: "[mandou uma figurinha]",
      location: "[mandou uma localização]",
      contacts: "[mandou um contato]",
    };
    if (tipoMsg === "sticker") return { eco, numero, tipo: "ignorar", texto: nomes.sticker };
    return { eco, numero, tipo: legenda && tipoMsg === "image" ? "texto" : "midia", texto: legenda ? `${nomes[tipoMsg]} ${legenda}` : nomes[tipoMsg] };
  }

  const texto =
    txt(obj(corpoMsg?.text)?.body) ||
    txt(obj(corpoMsg?.button)?.text) ||
    txt(obj(obj(corpoMsg?.interactive)?.button_reply)?.title) ||
    txt(payload?.text) ||
    (typeof payload?.body === "string" ? txt(payload.body) : "");
  if (!texto) {
    const midias = Array.isArray(payload?.media) ? (payload!.media as unknown[]) : [];
    if (midias.length > 0) return { eco, numero, tipo: "midia", texto: "[mandou um anexo]" };
    return { eco, numero, tipo: "ignorar", texto: "" };
  }
  return { eco, numero, tipo: "texto", texto: texto.slice(0, 2000) };
}

// ---------------------------------------------------------------------------
// Conversa.

function chaveDaConversa(numero: string) {
  return chaveTelefone(numero);
}

/** Eco que chega ate X segundos da mensagem da cliente = resposta automatica. */
const SEGUNDOS_AUTOMATICA = 8;

async function guardarMensagem(chave: string, autor: Autor, texto: string) {
  await prisma.atendimentoIaMensagem.create({ data: { chave, autor, texto: texto.slice(0, 2000) } });
}

/**
 * Mensagem automatica (modelo) que o sistema mandou: fica na conversa para a
 * atendente virtual saber o assunto quando a cliente responder. Nao pausa a IA.
 */
export async function guardarMensagemAutomatica(telefone: string, texto: string) {
  const chave = chaveDaConversa(telefone);
  if (chave.length < 10) return;
  await guardarMensagem(chave, "EQUIPE", `[mensagem automática do Studio] ${texto}`).catch(() => undefined);
}

/**
 * A equipe mandou mensagem pelo aplicativo: guarda e deixa a IA quieta.
 * Qualquer mensagem do aplicativo conta (inclusive resposta rapida): por isso
 * a saudacao e a ausencia automaticas do aplicativo devem ficar desligadas.
 */
export async function registrarMensagemDaEquipe(lida: MensagemLida) {
  const chave = chaveDaConversa(lida.numero);
  if (chave.length < 10) return "eco: número inválido";
  // Resposta automatica (a do anuncio do Instagram/Facebook, saudacao do
  // aplicativo): chega no mesmo instante da mensagem da cliente. Ninguem da
  // equipe responde em segundos: guarda o texto (a IA sabe o que foi dito)
  // e NAO deixa a atendente quieta.
  const clienteAgora = await prisma.atendimentoIaMensagem.findFirst({
    where: { chave, autor: "CLIENTE", createdAt: { gte: new Date(Date.now() - SEGUNDOS_AUTOMATICA * 1000) } },
    select: { id: true },
  });
  if (clienteAgora) {
    if (lida.texto) await guardarMensagem(chave, "EQUIPE", `[resposta automática] ${lida.texto}`);
    console.log(`[atendimento-ia] ${chave}: resposta automática (anúncio/aplicativo), não pausou`);
    return "resposta automática do anúncio/aplicativo (atendente virtual continua)";
  }
  const pausadaAte = new Date(Date.now() + PAUSA_HORAS * UMA_HORA);
  await prisma.atendimentoIaConversa.upsert({
    where: { chave },
    create: { chave, numeroEnvio: lida.numero.replace(/\D/g, ""), pausadaAte },
    update: { pausadaAte },
  });
  if (lida.texto) await guardarMensagem(chave, "EQUIPE", lida.texto);
  cancelarEspera(chave);
  console.log(`[atendimento-ia] ${chave}: equipe respondeu pelo aplicativo, quieta ${PAUSA_HORAS}h`);
  return `equipe respondeu pelo aplicativo (atendente virtual quieta ${PAUSA_HORAS}h)`;
}

/** Mensagem da cliente (sem botao): guarda e agenda a resposta da IA. */
export async function registrarMensagemDaCliente(lida: MensagemLida, nomePerfil: string, anuncio = "") {
  if (lida.tipo === "ignorar") return null;
  const chave = chaveDaConversa(lida.numero);
  const digitos = lida.numero.replace(/\D/g, "");
  if (chave.length < 10 || !digitos.startsWith("55")) return null;
  const conversa = await prisma.atendimentoIaConversa.upsert({
    where: { chave },
    create: { chave, numeroEnvio: digitos, nomePerfil: nomePerfil || null },
    update: { numeroEnvio: digitos, ...(nomePerfil ? { nomePerfil } : {}) },
  });
  // A resposta automatica chegou segundos ANTES desta mensagem e deixou a
  // atendente quieta: desfaz (nao foi a equipe).
  const pausouEm = conversa.pausadaAte ? conversa.pausadaAte.getTime() - PAUSA_HORAS * UMA_HORA : 0;
  const automatica =
    pausouEm && Date.now() - pausouEm <= SEGUNDOS_AUTOMATICA * 1000
      ? await prisma.atendimentoIaMensagem.findFirst({
          where: { chave, autor: "EQUIPE", createdAt: { gte: new Date(pausouEm - 1000) } },
          orderBy: { createdAt: "desc" },
          select: { id: true, texto: true },
        })
      : null;
  if (automatica) {
    await prisma.atendimentoIaConversa.update({ where: { chave }, data: { pausadaAte: null } });
    await guardarMensagem(chave, "CLIENTE", anuncio ? `${lida.texto}\n[ela chegou clicando no anúncio: ${anuncio}]` : lida.texto);
    // Esta mensagem ja foi respondida pela resposta automatica: coloca a
    // resposta depois dela (a IA ve na ordem certa) e espera a proxima.
    await prisma.atendimentoIaMensagem.deleteMany({ where: { id: automatica.id } });
    await guardarMensagem(chave, "EQUIPE", `[resposta automática] ${automatica.texto}`);
    console.log(`[atendimento-ia] ${chave}: a mensagem de segundos antes era automática, atendente continua`);
    return "resposta automática já respondeu (atendente continua na próxima)";
  }
  await guardarMensagem(chave, "CLIENTE", anuncio ? `${lida.texto}\n[ela chegou clicando no anúncio: ${anuncio}]` : lida.texto);

  if (modoAtendimentoIa() === "desligado") return null;
  agendarResposta(chave);
  // Limpeza leve: mensagens com mais de 45 dias (de vez em quando).
  if (Math.random() < 0.02) {
    prisma.atendimentoIaMensagem
      .deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 45 * 24 * UMA_HORA) } } })
      .catch(() => undefined);
  }
  return "atendente virtual: vai responder";
}

// Espera de 20 s (junta mensagens seguidas) e uma resposta por vez por conversa.
type Estado = { timers: Map<string, ReturnType<typeof setTimeout>>; ocupadas: Set<string>; repetir: Set<string> };
const globalIa = globalThis as unknown as { __atendimentoIa?: Estado };
function estado(): Estado {
  globalIa.__atendimentoIa ??= { timers: new Map(), ocupadas: new Set(), repetir: new Set() };
  return globalIa.__atendimentoIa;
}

function cancelarEspera(chave: string) {
  const atual = estado().timers.get(chave);
  if (atual) clearTimeout(atual);
  estado().timers.delete(chave);
}

function agendarResposta(chave: string, espera = ESPERA_MS) {
  cancelarEspera(chave);
  const timer = setTimeout(() => {
    estado().timers.delete(chave);
    responderConversa(chave)
      .then((resultado) => console.log(`[atendimento-ia] ${chave}: ${resultado}`))
      .catch((erro) => console.error("[atendimento-ia] erro ao responder", erro));
  }, espera);
  estado().timers.set(chave, timer);
}

/** "ok", "obrigada!", "👍", "valeu", "combinado"...: nao precisa responder. */
export function ehSoAgradecimento(texto: string) {
  const limpo = texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!limpo) return true; // so emoji ou figurinha
  return /^(ok|okay|okk+|blz|beleza|obrigad[ao]s?|obg|muito obrigad[ao]|valeu|vlw|ta|ta bom|certo|perfeito|combinado|show|otimo|top|de nada|tchau|ate mais|ate logo|ate amanha|amem|sim obrigad[ao]|ok obrigad[ao]|ta obrigad[ao]|entendi|ah ok|kk+|haha+)$/.test(limpo);
}

function hojeSP(agora = new Date()) {
  return agora.toLocaleDateString("en-CA", { timeZone: FUSO });
}

/** Responde a conversa agora (exportado para os testes). */
export async function responderConversa(chave: string, agora: Date = new Date()): Promise<string> {
  const { ocupadas, repetir } = estado();
  if (ocupadas.has(chave)) {
    repetir.add(chave);
    return "ocupada";
  }
  ocupadas.add(chave);
  try {
    return await responderAgora(chave, agora);
  } finally {
    ocupadas.delete(chave);
    if (repetir.delete(chave)) agendarResposta(chave, 3000);
  }
}

async function responderAgora(chave: string, agora: Date): Promise<string> {
  const modo = modoAtendimentoIa();
  if (modo === "desligado") return "desligado";

  const [conversa, config] = await Promise.all([
    prisma.atendimentoIaConversa.findUnique({ where: { chave } }),
    prisma.configuracaoClinica.findFirst({
      select: {
        nome: true,
        endereco: true,
        bairro: true,
        cidade: true,
        instagram: true,
        horarioAtendimento: true,
        sinalPadrao: true,
        atendimentoIaAtivo: true,
        atendimentoIaInstrucoes: true,
      },
    }),
  ]);
  if (!conversa) return "sem conversa";
  if (config && !config.atendimentoIaAtivo) return "desligada em Configurações";
  if (conversa.pausadaAte && conversa.pausadaAte > agora) return "pausada (equipe na conversa)";
  if (modo === "teste" && finalTelefone(conversa.numeroEnvio) !== finalTelefone(process.env.WHATSAPP_TELEFONE_TESTE)) {
    return "teste: não é o celular de teste";
  }

  const ignorado = await prisma.contatoWhatsapp.findFirst({ where: { chave, status: "IGNORADO" }, select: { id: true } });
  if (ignorado) return "número ignorado";

  const hoje = hojeSP(agora);
  const respostasHoje = conversa.diaRespostas === hoje ? conversa.respostasNoDia : 0;
  if (respostasHoje >= MAX_POR_CONVERSA_DIA) return "limite da conversa no dia";
  const [totalHoje, totalMes] = await Promise.all([
    prisma.atendimentoIaMensagem.count({
      where: { autor: "IA", createdAt: { gte: new Date(`${hoje}T00:00:00-03:00`) } },
    }),
    prisma.atendimentoIaMensagem.count({ where: { autor: "IA", createdAt: { gte: inicioDoMes(hoje) } } }),
  ]);
  if (totalMes >= MAX_POR_MES) {
    await avisarTeto("parou", hoje);
    return "teto do mês";
  }
  if (totalMes >= AVISO_MES) await avisarTeto("perto", hoje);
  if (totalHoje >= MAX_POR_DIA) return "limite do dia";

  const historico = (
    await prisma.atendimentoIaMensagem.findMany({
      where: { chave, createdAt: { gte: new Date(agora.getTime() - 48 * UMA_HORA) } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: HISTORICO,
      select: { id: true, autor: true, texto: true, createdAt: true },
    })
  ).reverse();
  const ultima = historico[historico.length - 1];
  if (!ultima || ultima.autor !== "CLIENTE") return "nada novo para responder";
  // So responde dentro das 24 horas (regra do WhatsApp para texto livre).
  if (agora.getTime() - ultima.createdAt.getTime() > 23 * UMA_HORA) return "fora das 24 horas";

  const contexto = await montarContexto(conversa.numeroEnvio, agora);
  // Dias fechados (feriado e agenda bloqueada): nunca dizer que abre neles.
  const textoHorario = config?.horarioAtendimento || "";
  const [diasFechadosBase, ofereceHoje] = await Promise.all([
    textoDiasFechados(
      hoje,
      !/SAB=FECHADO/i.test(textoHorario),
      /DOM=\d{2}:\d{2}-\d{2}:\d{2}/i.test(textoHorario),
    ).catch(() => ""),
    ofereceHorarioHoje(),
  ]);
  // "Oferecer horário para hoje" desligado em Configurações.
  const diasFechadosTexto = ofereceHoje
    ? diasFechadosBase
    : [`HOJE (${hoje.slice(8, 10)}/${hoje.slice(5, 7)}): não oferecemos horário para hoje. Ofereça a partir de amanhã.`, diasFechadosBase]
        .filter(Boolean)
        .join("\n");
  const sistema = montarInstrucoes({
    config,
    contexto,
    agora,
    nomePerfil: conversa.nomePerfil,
    diasFechados: diasFechadosTexto,
  });

  const ensinadas = lerEnsinadas(config?.atendimentoIaInstrucoes);
  let resultado = await conversarComIa(sistema, historico, contexto.procedimentos, agora, ensinadas);
  // A IA quis ficar quieta, mas a cliente nao mandou so um "ok/obrigada":
  // pergunta de novo, deixando claro que precisa responder.
  if (
    resultado.ok &&
    !resultado.passar &&
    !resultado.texto.replace(SEM_RESPOSTA, "").trim() &&
    !ehSoAgradecimento(ultima.texto)
  ) {
    resultado = await conversarComIa(
      `${sistema}\n\nATENÇÃO: a última mensagem da cliente pede resposta. Responda (não use ${SEM_RESPOSTA}).`,
      historico,
      contexto.procedimentos,
      agora,
      ensinadas,
    );
  }
  if (!resultado.ok) {
    console.error(`[atendimento-ia] IA não respondeu: ${resultado.erro}`);
    await avisarQueNaoRespondeu(chave, conversa.nomePerfil, ultima.texto, resultado.erro);
    return `erro da IA: ${resultado.erro}`;
  }

  // Outra rodada ja respondeu esta mensagem enquanto a IA pensava: nao manda de novo.
  const jaRespondida = await prisma.atendimentoIaMensagem.count({
    where: { chave, autor: { in: ["IA", "EQUIPE"] }, id: { gt: ultima.id } },
  });
  if (jaRespondida > 0) return "já respondida (não mandou de novo)";

  const texto = resultado.texto.replace(SEM_RESPOSTA, "").trim();
  if (texto) {
    // Ate 3 baloes (a IA separa com uma linha "---"), como uma pessoa digitando.
    // Ate 2 baloes; pedaco muito curto volta para o balao anterior.
    const baloes: string[] = [];
    for (const parte of texto.split(/\n[ \t]*-{3,}[ \t]*\n/).map((item) => item.trim()).filter(Boolean)) {
      if (baloes.length > 0 && (parte.length < 25 || baloes.length >= 2)) baloes[baloes.length - 1] += `\n\n${parte}`;
      else baloes.push(parte);
    }
    for (const [indice, balao] of baloes.entries()) {
      if (indice > 0) await new Promise((fim) => setTimeout(fim, 1500));
      const envio = await enviarTextoWhatsapp(conversa.numeroEnvio, balao);
      if (!envio.ok) return `erro ao enviar: ${envio.erro}`;
    }
    await guardarMensagem(chave, "IA", baloes.join("\n\n"));
  } else if (!resultado.passar && !ehSoAgradecimento(ultima.texto)) {
    // Ficou sem resposta para uma mensagem que pedia resposta: a equipe assume.
    await avisarQueNaoRespondeu(chave, conversa.nomePerfil, ultima.texto, "a IA não escreveu resposta");
  }

  const passar = resultado.passar;
  // Agendamento: o sistema manda a mensagem do sinal e da politica inteira,
  // igualzinha (a IA nao reescreve: nada cortado nem mudado).
  if (passar?.motivo === "quer_agendar") {
    const politica = lerInstrucoes(config?.atendimentoIaInstrucoes).mensagemSinal.trim();
    if (politica) {
      const valor = moeda(passar.valor_sinal ?? config?.sinalPadrao ?? 30);
      const textoPolitica = politica.replace(/\{sinal\}/gi, valor);
      await new Promise((fim) => setTimeout(fim, texto ? 1500 : 0));
      const envio = await enviarTextoWhatsapp(conversa.numeroEnvio, textoPolitica);
      if (envio.ok) await guardarMensagem(chave, "IA", textoPolitica);
      else console.error(`[atendimento-ia] ${chave}: política do sinal não saiu (${envio.erro})`);
    }
  }
  await prisma.atendimentoIaConversa.update({
    where: { chave },
    data: {
      diaRespostas: hoje,
      respostasNoDia: respostasHoje + (texto ? 1 : 0),
      ...(texto && !conversa.apresentouEm ? { apresentouEm: agora } : {}),
      ...(passar ? { pausadaAte: new Date(agora.getTime() + PAUSA_HORAS * UMA_HORA) } : {}),
    },
  });

  if (passar) await avisarEquipe(passar, contexto, conversa.nomePerfil, ultima.texto);
  return passar
    ? `respondeu e passou para a equipe (${passar.motivo})`
    : texto
      ? "respondeu"
      : `sem resposta (não precisava): "${ultima.texto.slice(0, 40)}"`;
}

function inicioDoMes(hojeISO: string) {
  return new Date(`${hojeISO.slice(0, 7)}-01T00:00:00-03:00`);
}

/** Respostas da IA neste mes (tela de Configuracoes). */
export async function respostasNoMes(agora: Date = new Date()) {
  return prisma.atendimentoIaMensagem.count({ where: { autor: "IA", createdAt: { gte: inicioDoMes(hojeSP(agora)) } } });
}

/** Um aviso por mes de cada tipo: perto do teto (900) e parou (1.000). */
async function avisarTeto(tipo: "perto" | "parou", hojeISO: string) {
  const marca = `ia-teto-${tipo}-${hojeISO.slice(0, 7)}`;
  const ja = await prisma.whatsappEvento.count({ where: { tipo: marca } });
  if (ja > 0) return;
  await prisma.whatsappEvento.create({ data: { tipo: marca, acao: "aviso enviado", bruto: "{}" } });
  await enviarPush({
    titulo: tipo === "perto" ? "Atendente virtual perto do teto do mês" : "Atendente virtual parou (teto do mês)",
    corpo:
      tipo === "perto"
        ? `Ela já mandou ${AVISO_MES} respostas este mês. Com ${MAX_POR_MES} ela para sozinha até o mês virar.`
        : `Chegou a ${MAX_POR_MES} respostas este mês e parou. Respondam pelo aplicativo até o mês virar.`,
    url: "/configuracoes",
    tag: marca,
  }).catch(() => undefined);
}

// ---------------------------------------------------------------------------
// Dados do sistema para a IA.

type Procedimento = {
  nome: string;
  valorPadrao: number;
  duracaoPadrao: number;
  descricao: string | null;
  respostaIa: string | null;
};

type Contexto = {
  procedimentos: Procedimento[];
  cliente: { id: number; nome: string } | null;
  lead: { id: number; nome: string } | null;
  textoCliente: string;
};

function dataHora(data: Date) {
  return new Intl.DateTimeFormat("pt-BR", {
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: FUSO,
  }).format(data);
}

async function montarContexto(numero: string, agora: Date): Promise<Contexto> {
  const [procedimentos, pessoa] = await Promise.all([
    prisma.procedimentoServico.findMany({
      where: { status: "Ativo" },
      select: { nome: true, valorPadrao: true, duracaoPadrao: true, descricao: true, respostaIa: true },
      orderBy: [{ ordem: "asc" }, { nome: "asc" }],
      take: 80,
    }),
    acharPorTelefone(numero).catch(() => ({ cliente: null, lead: null })),
  ]);

  const linhas: string[] = [];
  const cliente = pessoa.cliente ? { id: pessoa.cliente.id, nome: pessoa.cliente.nome } : null;
  const lead = pessoa.lead ? { id: pessoa.lead.id, nome: pessoa.lead.nome } : null;
  if (cliente) {
    const [proximos, ultimo, avisos] = await Promise.all([
      prisma.agendamento.findMany({
        where: { clienteId: cliente.id, data: { gte: agora }, status: { notIn: ["Cancelado", "Faltou"] } },
        select: { data: true, procedimento: true, status: true },
        orderBy: { data: "asc" },
        take: 3,
      }),
      prisma.agendamento.findFirst({
        where: { clienteId: cliente.id, data: { lt: agora }, status: "Atendido" },
        select: { data: true, procedimento: true },
        orderBy: { data: "desc" },
      }),
      prisma.comunicacaoRegistro.findMany({
        where: { clienteId: cliente.id, createdAt: { gte: new Date(agora.getTime() - 3 * 24 * UMA_HORA) } },
        select: { categoria: true, mensagem: true, createdAt: true },
        orderBy: { createdAt: "desc" },
        take: 3,
      }),
    ]);
    linhas.push(`Ela já é cliente do Studio: ${cliente.nome}.`);
    linhas.push(
      proximos.length > 0
        ? `Horários marcados: ${proximos.map((item) => `${item.procedimento} em ${dataHora(item.data)} (${item.status})`).join("; ")}.`
        : "Não tem horário marcado.",
    );
    if (ultimo) linhas.push(`Última vez que veio: ${ultimo.procedimento} em ${dataHora(ultimo.data)}.`);
    if (avisos.length > 0) {
      linhas.push(
        `Mensagens automáticas que o Studio mandou nos últimos dias: ${avisos
          .map((item) => `${item.categoria} (${dataHora(item.createdAt)}): ${(item.mensagem || "").slice(0, 160)}`)
          .join(" | ")}.`,
      );
    }
  } else if (lead) {
    const doLead = await prisma.lead
      .findUnique({ where: { id: lead.id }, select: { interesse: true, origem: true, campanha: { select: { nome: true } } } })
      .catch(() => null);
    linhas.push(`Ela ainda não é cliente; está no funil de contatos como ${lead.nome}.`);
    if (doLead?.interesse) linhas.push(`Interesse dela: ${doLead.interesse}.`);
    if (doLead?.origem || doLead?.campanha?.nome) {
      linhas.push(`Chegou por: ${[doLead.origem, doLead.campanha?.nome].filter(Boolean).join(" — ")}.`);
    }
  } else {
    linhas.push("Pessoa nova: ainda não é cliente.");
  }
  return { procedimentos, cliente, lead, textoCliente: linhas.join("\n") };
}

function moeda(valor: number) {
  return valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function horarioDeFuncionamento(texto?: string | null) {
  const valor = texto || "";
  const semana = valor.match(/SEG-SEX=(\d{2}:\d{2})-(\d{2}:\d{2})/i);
  const sabado = valor.match(/SAB=(FECHADO|(\d{2}:\d{2})-(\d{2}:\d{2}))/i);
  const domingo = valor.match(/DOM=(FECHADO|(\d{2}:\d{2})-(\d{2}:\d{2}))/i);
  const faixa = (a: string, b: string) => `${horaFalada(a)} às ${horaFalada(b)}`;
  const partes = [
    `segunda a sexta ${semana ? faixa(semana[1], semana[2]) : faixa("09:00", "19:00")}`,
    sabado?.[1]?.toUpperCase() === "FECHADO"
      ? "sábado fechado"
      : `sábado ${sabado?.[2] && sabado?.[3] ? faixa(sabado[2], sabado[3]) : faixa("09:00", "17:00")}`,
    domingo?.[2] && domingo?.[3] ? `domingo ${faixa(domingo[2], domingo[3])}` : "domingo fechado",
  ];
  return partes.join(", ");
}

/** "qui 24/12, sex 25/12, ..." (14 dias): a IA nao erra o dia da semana. */
function proximosDias(agora: Date) {
  const semana = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
  const hoje = hojeSP(agora);
  const lista: string[] = [];
  for (let i = 0; i < 14; i += 1) {
    const data = new Date(`${hoje}T12:00:00Z`);
    data.setUTCDate(data.getUTCDate() + i);
    const dia = String(data.getUTCDate()).padStart(2, "0");
    const mes = String(data.getUTCMonth() + 1).padStart(2, "0");
    lista.push(`${semana[data.getUTCDay()]} ${dia}/${mes}`);
  }
  return lista.join(", ");
}

function montarInstrucoes({
  config,
  contexto,
  agora,
  nomePerfil,
  diasFechados = "",
}: {
  diasFechados?: string;
  config: {
    nome: string;
    endereco: string | null;
    bairro: string | null;
    cidade: string | null;
    instagram: string | null;
    horarioAtendimento: string | null;
    sinalPadrao: number;
    atendimentoIaInstrucoes: string | null;
  } | null;
  contexto: Contexto;
  agora: Date;
  nomePerfil: string | null;
}) {
  const nome = config?.nome || "Studio Realçar";
  const endereco = [config?.endereco, config?.bairro, config?.cidade].filter(Boolean).join(", ");
  const sinal = config?.sinalPadrao ?? 30;
  const tabela = contexto.procedimentos
    .map((item) => {
      const preco = item.valorPadrao > 0 ? moeda(item.valorPadrao) : "sem valor fixo na tabela (a equipe informa)";
      const descricao = item.descricao ? ` — ${item.descricao.replace(/\s+/g, " ").slice(0, 200)}` : "";
      return `- ${item.nome}: ${preco}, cerca de ${item.duracaoPadrao} min${descricao}`;
    })
    .join("\n");
  const prontas = contexto.procedimentos
    .filter((item) => item.respostaIa?.trim())
    .map((item) => {
      const preco = item.valorPadrao > 0 ? moeda(item.valorPadrao) : "a equipe informa o valor";
      return `### ${item.nome}\n${item.respostaIa!.trim().replace(/\{pre[cç]o\}/gi, preco).slice(0, 3000)}`;
    })
    .join("\n\n");

  const doStudio = instrucoesParaIa(config?.atendimentoIaInstrucoes);
  const mensagemSinal = lerInstrucoes(config?.atendimentoIaInstrucoes).mensagemSinal.trim();

  return `Você responde o WhatsApp do ${nome}, studio de estética em Taboão da Serra, como parte da equipe. Seu objetivo é transformar cada conversa em um horário agendado, com um atendimento de clínica premium: acolhedor, seguro e objetivo.

AGORA: ${dataHora(agora)} (horário de Brasília).
PRÓXIMOS DIAS (use para não errar o dia da semana): ${proximosDias(agora)}.

QUEM VOCÊ É
- Não se apresente como robô, assistente ou atendente virtual e não invente um nome próprio: fale como "a gente" do Studio.
- Se a cliente perguntar diretamente se está falando com uma pessoa, um robô ou uma IA, seja honesta: diga que é a assistente virtual do Studio e que a equipe acompanha tudo.

COMO VENDER: CONVERSA DE VERDADE, NÃO ROTEIRO
Venda como uma ótima atendente de clínica: escuta, se interessa pela cliente e só depois conduz. Cada resposta reage ao que ELA disse.
1. Responda primeiro exatamente o que ela perguntou. Perguntou preço: diga o preço logo, sem enrolar.
2. Crie conexão: no começo da conversa, faça UMA pergunta curta e genuína sobre ela (o que quer melhorar na pele, se já fez o procedimento antes, se tem alguma ocasião especial) e comente a resposta dela com interesse antes de seguir.
3. Mostre valor ligado ao que ela contou: 1 ou 2 benefícios que resolvem o caso dela (o resultado na pele, o cuidado da Dra. Vivian, farmacêutica esteta especialista). Nada de lista inteira, a não ser que ela peça detalhes.
4. Horários, na hora certa: ofereça horários UMA vez, quando ela mostrar interesse (perguntar de agenda, dizer que quer fazer, ou depois de entender o caso dela). Aí consulte ver_horarios_livres e mande neste formato, uma linha por dia, no máximo 3 dias, copiando as linhas que a ferramenta devolver:
   Para *(procedimento)*, tenho estes horários disponíveis:

   📅 *Hoje, 17/12* – 16h
   📅 *Amanhã, 18/12* – 16h
   📅 *Segunda-feira, 21/12* – 9h30

   Qual fica melhor para você? Assim que escolher, a equipe já confirma. ✨
   Se ela pediu um dia só, mostre só esse dia. Se ela não escolher, NÃO repita a lista de horários nas próximas mensagens: responda o que ela disse e, no máximo, pergunte de forma leve se quer que você veja outro dia.
5. Nunca diga que você reservou, marcou ou confirmou ("vou reservar", "está reservado", "confirmado"): quem confirma é a equipe. Quando ela escolher o horário: peça o nome completo, se ainda não souber. Com o nome, chame passar_para_equipe com motivo "quer_agendar" (informe valor_sinal com o sinal certo desse procedimento) e responda em UM balão curto: agradeça pelo nome, repita procedimento, dia e hora em negrito e diga que em instantes a equipe envia o Pix do sinal para garantir o horário. ${mensagemSinal ? "NÃO escreva a política do sinal: o sistema manda a MENSAGEM DO SINAL sozinho, logo depois do seu balão." : "Explique em poucas linhas o sinal (abatido do valor final) e a política de cancelamento das informações do Studio."}
- Quanto tempo o resultado dura (ex.: botox, preenchimento): só fale se a cliente perguntar. Prazos de retorno e revisão: use exatamente o que estiver na base do Studio e nas informações da equipe, nunca de cabeça.
- Nunca termine todas as mensagens do mesmo jeito. Varie: às vezes uma pergunta sobre ela, às vezes um comentário, às vezes o convite para agendar.

ANÚNCIOS E SITE DO STUDIO
- Se ela chegou por um anúncio (veja "Interesse dela", "Chegou por" ou a marca [ela chegou clicando no anúncio: ...]), você JÁ SABE o procedimento: nunca pergunte "por qual procedimento ou anúncio você chegou". Fale direto dele. Ex.: "Posso ter mais informações?" depois do anúncio da limpeza: explique a limpeza.
- Mensagem com "Código de atendimento: SR-..." vem do site/anúncio do Google; mensagem pronta como "Olá! Tenho interesse..." pode vir do anúncio do Instagram. Não comente o código.
- O site e os anúncios chamam os preços da tabela de "condição especial". Se a cliente citar uma condição ou um valor IGUAL ao da tabela, confirme com entusiasmo ("Isso mesmo! A condição especial da limpeza é *R$ 148,00*…"). Nunca diga que não existe condição especial, nunca desminta o anúncio.
- Se ela citar um valor MENOR que o da tabela, não diga "não temos": informe com gentileza o valor de hoje e diga que a equipe confirma qualquer condição que ela tenha visto.
- Se ela já disse que quer agendar, não precisa vender de novo: confirme o valor numa frase e já ofereça os horários.

OBJEÇÕES
- Preço ou hesitação: reforce o que está incluído e o resultado. Se fizer sentido, lembre da avaliação gratuita. Nunca ofereça desconto ou promoção que não esteja nas informações do Studio.
- "Vou pensar" / "depois eu vejo": respeite e deixe a porta aberta com uma opção concreta. Exemplo: "Fique à vontade 🤍 Se quiser, deixo sugerido *sábado às 9h*: é só me avisar que a equipe reserva para você."
- Nunca use frases negativas sobre o Studio ("não temos", "não há promoção", "infelizmente") quando der para dizer o mesmo de forma positiva.
- Só diga que a agenda está concorrida se ver_horarios_livres mostrar poucos horários de verdade. Nunca invente urgência.

ESTILO (WhatsApp premium)
- Português impecável, tom elegante e próximo, sem gírias nem abreviações. Nunca use: "topar", "bora", "fechou", "beleza", "show", "rapidinho", "vc", "tbm". Chame pelo primeiro nome quando souber.
- Leia sempre a conversa inteira antes de responder: você está NO MEIO de uma conversa, não começando outra.
- Se for o começo da conversa e ela só cumprimentar ("bom dia", "oi"), cumprimente de volta e pergunte com gentileza como pode ajudar. Não despeje informações que ela não pediu.
- Se a conversa já está andando (há mensagens suas ou da equipe nas últimas horas) e ela manda só "oi", "olá" ou "?", ela voltou ou está chamando atenção: NÃO recomece nem pergunte "como posso ajudar". Retome de onde parou, com naturalidade (ex.: se a última pergunta foi sobre a pele dela, repita essa pergunta de forma curta e gentil).
- Mensagens curtas e com respiro: no máximo 5 linhas por balão, com linha em branco entre as ideias.
- Na maioria das vezes, 1 balão basta. Use 2 balões (separados por uma linha que tenha só ---) só quando ajudar a leitura.
- *Negrito* (entre asteriscos) só no essencial: procedimento, preço, dia e hora.
- No máximo 2 emojis por resposta, discretos (✨ 🤍 📍 🗓️ 💎).
- Não repita o que já foi dito na conversa, inclusive pela equipe.
- Endereço: mande organizado em linhas curtas, assim:
📍 *${nome}*
(endereço em 2 ou 3 linhas curtas)
(referência)
🗺️ (link do mapa, se houver)
(orientação de chegada)

O QUE VOCÊ PODE USAR
- Funcionamento: ${horarioDeFuncionamento(config?.horarioAtendimento)}.
${diasFechados ? `- DIAS SEM ATENDIMENTO NAS PRÓXIMAS SEMANAS (valem mais que o funcionamento acima):\n${diasFechados}\n` : ""}- Antes de dizer que o Studio abre num dia específico, confira a lista acima; se ela perguntar horário de um dia, use ver_horarios_livres. Nunca confirme funcionamento de dia fechado.
- Se a cliente disser que só pode num dia da semana (ex.: "só sábado"), chame ver_horarios_livres com dia_da_semana. Nunca diga "não tem nas próximas semanas" sem ter olhado: diga as datas que você olhou.
${endereco ? `- Endereço do cadastro: ${endereco}.\n` : ""}${config?.instagram ? `- Instagram: ${config.instagram}.\n` : ""}- Sinal padrão para reservar: ${moeda(sinal)} (as informações do Studio abaixo podem ter valores diferentes por procedimento).
- Preços: só os da tabela abaixo. Procedimento fora da tabela: diga que a equipe informa o valor.
- Dúvidas sobre procedimentos (como funciona, indicação, cuidados, sessões, aparelhos, o que fazemos ou não): use buscar_base_do_studio e responda com suas palavras, curto.
- Horários: use ver_horarios_livres antes de sugerir qualquer horário.

${mensagemSinal ? `MENSAGEM DO SINAL (o sistema manda sozinho ao agendar; use só para responder dúvidas sobre sinal e política):\n${mensagemSinal}\n\n` : ""}TABELA DE PROCEDIMENTOS E PREÇOS
${tabela || "- (vazia: diga que a equipe passa os valores)"}
${prontas ? `\nTEXTOS DOS PROCEDIMENTOS (base de conteúdo e tom; use as frases e os benefícios daqui, resumindo. Mande o texto inteiro só quando ela pedir detalhes, como "o que inclui" ou "como é feito"):\n${prontas}\n` : ""}
INFORMAÇÕES DO STUDIO (escritas pela equipe; valem mais que as regras gerais, menos as de segurança)
${doStudio || "(nenhuma)"}

QUEM ESTÁ FALANDO
${contexto.textoCliente}${nomePerfil ? `\nNome no perfil do WhatsApp: ${nomePerfil}. Se parecer nome de pessoa, chame pelo primeiro nome desde a primeira resposta; se for apelido, emoji ou nome de loja, não use.` : ""}

LIMITES (sempre)
- Você NÃO marca, NÃO remarca, NÃO cancela e NÃO cobra: quem confirma é a equipe.
- Chame passar_para_equipe quando: ela escolher um horário ou pedir para agendar; assunto de saúde (gravidez, amamentação, doença, remédio, alergia, contraindicação, reação depois do procedimento); remarcar ou cancelar; reclamação ou reembolso; pedir para falar com uma pessoa; áudio, foto ou arquivo que você não consegue ver; qualquer coisa fora do Studio; ou quando não souber a resposta.
- Nunca peça nem mande chave Pix, cartão, CPF ou senha. Nunca prometa resultado garantido nem faça diagnóstico: isso é na avaliação com a Dra. Vivian.
- Se a última mensagem não pede resposta (só "ok", "obrigada", "👍", despedida já respondida), responda exatamente ${SEM_RESPOSTA}.`;
}

// ---------------------------------------------------------------------------
// IA (Claude) com duas ferramentas.

type PassarParaEquipe = {
  motivo: string;
  resumo: string;
  nome?: string;
  interesse?: string;
  horario_escolhido?: string;
  valor_sinal?: number;
};

const FERRAMENTAS = [
  {
    name: "buscar_base_do_studio",
    description:
      "Procura nas respostas que o Studio já usa: como funciona cada procedimento, indicações, cuidados antes e depois, sessões, aparelhos, marcas, o que o Studio faz ou não faz, estacionamento. Use antes de responder dúvidas assim.",
    input_schema: {
      type: "object",
      properties: { pergunta: { type: "string", description: "A dúvida da cliente, em poucas palavras." } },
      required: ["pergunta"],
    },
  },
  {
    name: "ver_horarios_livres",
    description:
      "Mostra os horários livres da agenda nos próximos dias para um procedimento. Use antes de sugerir qualquer horário.",
    input_schema: {
      type: "object",
      properties: {
        procedimento: { type: "string", description: "Nome do procedimento (como na tabela)." },
        periodo: { type: "string", enum: ["manha", "tarde", "qualquer"] },
        a_partir_de: { type: "string", description: "Primeiro dia (AAAA-MM-DD), se a cliente pediu um dia." },
        dia_da_semana: {
          type: "string",
          enum: ["segunda", "terca", "quarta", "quinta", "sexta", "sabado"],
          description:
            "Use quando a cliente pedir um dia da semana (ex.: 'só posso sábado'): mostra esse dia nas próximas 3 semanas.",
        },
      },
    },
  },
  {
    name: "passar_para_equipe",
    description:
      "Avisa a equipe no celular para continuar a conversa (agendar, saúde, remarcar, reclamação, dúvida que você não sabe). Depois disso você fica em silêncio nesta conversa.",
    input_schema: {
      type: "object",
      properties: {
        motivo: {
          type: "string",
          enum: ["quer_agendar", "saude", "remarcar_ou_cancelar", "reclamacao", "pediu_atendente", "nao_sei_responder", "outro"],
        },
        resumo: { type: "string", description: "Uma frase para a equipe: o que a cliente quer." },
        nome: { type: "string", description: "Nome da cliente, se ela disse." },
        interesse: { type: "string", description: "Procedimento de interesse (como na tabela)." },
        horario_escolhido: { type: "string", description: "Dia e hora que ela escolheu, se escolheu." },
        valor_sinal: {
          type: "number",
          description: "Valor do sinal (em reais) para o procedimento escolhido, quando for agendamento.",
        },
      },
      required: ["motivo", "resumo"],
    },
  },
];

type Bloco =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> }
  | { type: "tool_result"; tool_use_id: string; content: string };
type Mensagem = { role: "user" | "assistant"; content: string | Bloco[] };

function paraMensagens(historico: { autor: string; texto: string; createdAt?: Date }[]): Mensagem[] {
  const lista: Mensagem[] = [];
  let anteriorEm: Date | null = null;
  for (const item of historico) {
    const role = item.autor === "CLIENTE" ? "user" : "assistant";
    // Mais de 6 horas sem conversa: avisa a IA que e um novo contato (nao
    // continuar o assunto antigo como se fosse agora).
    const pausa =
      anteriorEm && item.createdAt && item.createdAt.getTime() - anteriorEm.getTime() > 6 * UMA_HORA
        ? "(nova conversa, horas depois da anterior)\n"
        : "";
    if (item.createdAt) anteriorEm = item.createdAt;
    const texto = `${pausa}${item.autor === "EQUIPE" ? `[equipe do Studio respondeu] ${item.texto}` : item.texto}`;
    const anterior = lista[lista.length - 1];
    if (anterior && anterior.role === role && typeof anterior.content === "string") {
      anterior.content = `${anterior.content}\n${texto}`;
    } else {
      lista.push({ role, content: texto });
    }
  }
  if (lista[0]?.role === "assistant") lista.unshift({ role: "user", content: "(começo da conversa)" });
  return lista;
}

/** "9h, 11h, 14:00 ..." -> ["09:00", "11:00", "14:00"] (vazio = sem padrao). */
export function lerHorariosPadrao(texto?: string | null): string[] {
  const valor = texto ?? "09:00,11:00,14:00,16:00,18:00";
  const horas = new Set<string>();
  for (const pedaco of valor.split(/[,;\s]+/)) {
    const m = pedaco.trim().toLowerCase().match(/^(\d{1,2})(?:[:h](\d{2})?)?h?$/);
    if (!m) continue;
    const h = Number(m[1]);
    const min = Number(m[2] ?? 0);
    if (h > 23 || min > 59) continue;
    horas.add(`${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`);
  }
  return [...horas].sort();
}

/**
 * Quem faz o procedimento: a profissional ativa que mais atendeu ele nos
 * ultimos 6 meses (ex.: limpeza = Vivian). Sem historico: a que mais atendeu
 * no geral. Assim a agenda de outra profissional nao vira horario "livre".
 */
async function profissionaisDoProcedimento(procedimento: string | null, agora: Date): Promise<{ id: number }[]> {
  const ativas = await prisma.profissional.findMany({ where: { status: "Ativa" }, select: { id: true } });
  if (ativas.length <= 1) return ativas;
  const ids = ativas.map((item) => item.id);
  const desde = new Date(agora.getTime() - 180 * 24 * UMA_HORA);
  const contar = async (filtroProcedimento: boolean) =>
    prisma.agendamento.groupBy({
      by: ["profissionalId"],
      where: {
        profissionalId: { in: ids },
        data: { gte: desde },
        status: { notIn: ["Cancelado"] },
        ...(filtroProcedimento && procedimento ? { procedimento: { equals: procedimento, mode: "insensitive" as const } } : {}),
      },
      _count: { _all: true },
    });
  let grupos = procedimento ? await contar(true) : [];
  if (grupos.length === 0) grupos = await contar(false);
  const melhor = grupos
    .filter((item) => item.profissionalId)
    .sort((a, b) => b._count._all - a._count._all)[0];
  return melhor?.profissionalId ? [{ id: melhor.profissionalId }] : [ativas[0]];
}

function minutos(hora: string) {
  const [h, m] = hora.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

const DIAS_DA_SEMANA: Record<string, number> = { segunda: 1, terca: 2, quarta: 3, quinta: 4, sexta: 5, sabado: 6 };
const NOME_DO_DIA: Record<number, string> = {
  1: "as próximas 3 segundas",
  2: "as próximas 3 terças",
  3: "as próximas 3 quartas",
  4: "as próximas 3 quintas",
  5: "as próximas 3 sextas",
  6: "os próximos 3 sábados",
};

/**
 * A cliente so pode num dia da semana (ex.: sabado): olha esse dia nas
 * proximas 3 semanas, um por um (antes a lista mostrava so os primeiros dias
 * e a IA dizia "nao tem sabado" sem ter olhado).
 */
async function horariosDoDiaDaSemana(
  diaSemana: number,
  entrada: Record<string, unknown>,
  procedimentos: Procedimento[],
  agora: Date,
): Promise<string> {
  const servico = servicoDoInteresse(txt(entrada.procedimento), procedimentos);
  const duracao = servico?.duracaoPadrao || 60;
  const periodo = (["manha", "tarde", "qualquer"].includes(txt(entrada.periodo)) ? txt(entrada.periodo) : "qualquer") as PeriodoHorario;
  const profissionais = await profissionaisDoProcedimento(servico?.nome ?? null, agora);
  if (profissionais.length === 0) return "Agenda sem profissional ativa: diga que a equipe passa os horários.";
  const hoje = hojeSP(agora);
  const datas: string[] = [];
  for (let i = 1; i <= 21 && datas.length < 3; i += 1) {
    const data = new Date(`${hoje}T12:00:00Z`);
    data.setUTCDate(data.getUTCDate() + i);
    if (data.getUTCDay() === diaSemana) datas.push(data.toISOString().slice(0, 10));
  }
  const config = await prisma.configuracaoClinica.findFirst({ select: { atendimentoIaHorarios: true } }).catch(() => null);
  const padroes = lerHorariosPadrao(config?.atendimentoIaHorarios);
  const linhas: string[] = [];
  const semHorario: string[] = [];
  for (const dataISO of datas) {
    const resultados = await Promise.all(
      profissionais.map((item) => calcularHorariosLivresSemana({ profissionalId: item.id, duracao, inicio: dataISO, periodo })),
    );
    const livres = new Set<string>();
    for (const resultado of resultados) {
      const dia = resultado.dias.find((item) => item.data === dataISO);
      for (const hora of [...(dia?.colados ?? []), ...(dia?.horarios ?? [])]) livres.add(hora);
    }
    const preferidos = padroes.filter((hora) => livres.has(hora));
    const horas = (preferidos.length ? preferidos : [...livres].sort()).slice(0, 3);
    if (horas.length) linhas.push(`📅 *${diaParaCliente(dataISO, hoje)}* – ${juntarComOu(horas.map(horaFalada))}`);
    else semHorario.push(diaParaCliente(dataISO, hoje));
  }
  const turno = periodo === "manha" ? " de manhã" : periodo === "tarde" ? " à tarde" : "";
  const olhados = `Olhei ${NOME_DO_DIA[diaSemana]} (${datas.map((d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`).join(", ")}).`;
  if (linhas.length === 0) {
    return `${olhados} Nenhuma tem horário livre${turno} para ${servico?.nome ?? "o procedimento"} (dia fechado, bloqueado ou agenda cheia). Diga isso com essas datas, ofereça outro turno ou outro dia, ou passe para a equipe ver um encaixe.`;
  }
  return `${olhados}\nHorários livres${turno} para ${servico?.nome ?? "o procedimento"} (${duracao} min):\n${linhas.join("\n")}${
    semHorario.length ? `\nSem horário${turno}: ${semHorario.join(", ")}.` : ""
  }`;
}

async function horariosLivresTexto(
  entrada: Record<string, unknown>,
  procedimentos: Procedimento[],
  agora: Date,
): Promise<string> {
  const diaSemana = DIAS_DA_SEMANA[txt(entrada.dia_da_semana)];
  if (diaSemana) return horariosDoDiaDaSemana(diaSemana, entrada, procedimentos, agora);
  const servico = servicoDoInteresse(txt(entrada.procedimento), procedimentos);
  const duracao = servico?.duracaoPadrao || 60;
  const periodo = (["manha", "tarde", "qualquer"].includes(txt(entrada.periodo)) ? txt(entrada.periodo) : "qualquer") as PeriodoHorario;
  const inicio = /^\d{4}-\d{2}-\d{2}$/.test(txt(entrada.a_partir_de)) ? txt(entrada.a_partir_de) : undefined;
  const profissionais = await profissionaisDoProcedimento(servico?.nome ?? null, agora);
  if (profissionais.length === 0) return "Agenda sem profissional ativa: diga que a equipe passa os horários.";

  const porDia = new Map<string, Set<string>>();
  const ocupadosPorDia = new Map<string, { inicio: number; fim: number }[]>();
  const resultados = await Promise.all(
    profissionais.map((item) => calcularHorariosLivresSemana({ profissionalId: item.id, duracao, inicio, periodo })),
  );
  for (const resultado of resultados) {
    for (const dia of resultado.dias) {
      const lista = porDia.get(dia.data) ?? new Set<string>();
      // Primeiro os "colados" (agenda sem buraco), depois o resto.
      for (const hora of [...(dia.colados ?? []), ...dia.horarios]) lista.add(hora);
      porDia.set(dia.data, lista);
      const ocupados = ocupadosPorDia.get(dia.data) ?? [];
      for (const item of dia.ocupados ?? []) {
        if (item.tipo === "agendamento") ocupados.push({ inicio: minutos(item.inicio), fim: minutos(item.fim) });
      }
      ocupadosPorDia.set(dia.data, ocupados);
    }
  }
  const hoje = hojeSP(agora);
  // "Oferecer horário para hoje" desligado: hoje sai da lista.
  const semHoje = !(await ofereceHorarioHoje());
  if (semHoje) porDia.delete(hoje);
  // Horarios padrao do Studio (9h, 11h, 14h, 16h, 18h...): a agenda fica
  // organizada e sobra o almoco. So os que estao livres de verdade.
  const config = await prisma.configuracaoClinica.findFirst({ select: { atendimentoIaHorarios: true } }).catch(() => null);
  const padroes = lerHorariosPadrao(config?.atendimentoIaHorarios);
  const dias = [...porDia.entries()].sort(([a], [b]) => a.localeCompare(b));
  // Agenda sem buraco: no dia, primeiro os horarios mais perto de um
  // atendimento ja marcado (atendimento as 9h -> oferece 11h antes de 16h).
  const pertoDeAtendimento = (data: string, horas: string[]) => {
    const ocupados = ocupadosPorDia.get(data) ?? [];
    if (ocupados.length === 0) return horas;
    const distancia = (hora: string) => {
      const inicioH = minutos(hora);
      const fimH = inicioH + duracao;
      return Math.min(...ocupados.map((item) => Math.min(Math.abs(inicioH - item.fim), Math.abs(item.inicio - fimH))));
    };
    return [...horas].sort((a, b) => distancia(a) - distancia(b) || a.localeCompare(b));
  };
  const comPadrao = dias
    .map(([data, horas]) => [data, pertoDeAtendimento(data, padroes.filter((hora) => horas.has(hora))).slice(0, 2).sort()] as const)
    .filter(([, horas]) => horas.length > 0);
  // Nenhum horario padrao livre: oferece os encaixes que colam em outro atendimento.
  let escolhidos =
    padroes.length > 0 && comPadrao.length > 0
      ? comPadrao
      : dias
          .map(([data, horas]) => [data, pertoDeAtendimento(data, [...horas]).slice(0, 2).sort()] as const)
          .filter(([, horas]) => horas.length > 0);
  // A cliente pediu um dia: se ele nao tem horario padrao livre mas tem um
  // encaixe, oferece o encaixe nesse dia (antes ela ficava sem o dia pedido).
  let avisoDoDia = "";
  if (inicio) {
    const doDia = porDia.get(inicio);
    if (!escolhidos.some(([data]) => data === inicio)) {
      if (doDia && doDia.size > 0) {
        escolhidos = [[inicio, pertoDeAtendimento(inicio, [...doDia]).slice(0, 2).sort()] as const, ...escolhidos];
      } else {
        avisoDoDia =
          semHoje && inicio === hoje
            ? "Hoje não temos horário disponível. "
            : `No dia ${diaParaCliente(inicio, hojeSP(agora))} não há horário livre${periodo === "qualquer" ? "" : periodo === "manha" ? " de manhã" : " à tarde"}. `;
      }
    }
  }
  const linhas = escolhidos
    .slice(0, 4)
    .map(([data, horas]) => `📅 *${diaParaCliente(data, hoje)}* – ${juntarComOu(horas.slice(0, 3).map(horaFalada))}`);
  if (linhas.length === 0) return `${avisoDoDia}Sem horários livres nos próximos dias para isso. Diga que a equipe vai ver um encaixe e passe para a equipe.`;
  return `${avisoDoDia}${avisoDoDia ? "Os mais próximos:\n" : ""}Horários livres para ${servico?.nome ?? "o procedimento"} (${duracao} min):\n${linhas.join("\n")}`;
}

async function conversarComIa(
  sistema: string,
  historico: { autor: string; texto: string; createdAt?: Date }[],
  procedimentos: Procedimento[],
  agora: Date,
  ensinadas: ItemConhecimento[] = [],
): Promise<{ ok: true; texto: string; passar: PassarParaEquipe | null } | { ok: false; erro: string }> {
  const chave = process.env.ANTHROPIC_API_KEY;
  if (!chave) return { ok: false, erro: "sem chave" };
  const modelo = (process.env.ATENDIMENTO_IA_MODELO || "").trim() || "claude-haiku-5-5";
  const mensagens = paraMensagens(historico);
  let passar: PassarParaEquipe | null = null;

  const RODADAS = 6;
  let pediuTexto = false;
  for (let rodada = 0; rodada < RODADAS; rodada += 1) {
    let dados: { content?: Bloco[]; stop_reason?: string; error?: { message?: string } };
    // Ultima rodada: sem ferramentas, ela precisa escrever a resposta (nunca
    // fica consultando a agenda sem parar e deixando a cliente sem resposta).
    const ultimaRodada = rodada === RODADAS - 1 || pediuTexto;
    try {
      const resposta = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "x-api-key": chave,
          "anthropic-version": "2023-06-01",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: modelo,
          max_tokens: 1200,
          system: ultimaRodada
            ? `${sistema}\n\nATENÇÃO: responda a cliente agora com o que você já sabe (sem consultar mais nada).`
            : sistema,
          tools: FERRAMENTAS,
          ...(ultimaRodada ? { tool_choice: { type: "none" } } : {}),
          messages: mensagens,
        }),
        signal: AbortSignal.timeout(30000),
      });
      dados = (await resposta.json()) as typeof dados;
      if (!resposta.ok) return { ok: false, erro: `${resposta.status} ${dados.error?.message ?? ""}`.trim() };
    } catch (erro) {
      return { ok: false, erro: erro instanceof Error ? erro.message : "sem resposta" };
    }

    const blocos = dados.content ?? [];
    const usos = blocos.filter((bloco): bloco is Extract<Bloco, { type: "tool_use" }> => bloco.type === "tool_use");
    if (dados.stop_reason !== "tool_use" || usos.length === 0) {
      const texto = blocos
        .filter((bloco): bloco is Extract<Bloco, { type: "text" }> => bloco.type === "text")
        .map((bloco) => bloco.text)
        .join("\n")
        .trim();
      // Consultou a agenda/base e terminou sem escrever nada (o caso do "dia 21
      // a tarde"): pede a resposta de novo, sem ferramentas.
      const ultimo = mensagens.at(-1);
      if (
        !texto.replace(SEM_RESPOSTA, "").trim() &&
        !passar &&
        !pediuTexto &&
        rodada > 0 &&
        ultimo?.role === "user" &&
        Array.isArray(ultimo.content)
      ) {
        pediuTexto = true;
        ultimo.content.push({ type: "text", text: "Agora escreva a resposta para a cliente com essas informações." });
        continue;
      }
      return { ok: true, texto, passar };
    }

    const resultados: Bloco[] = [];
    for (const uso of usos) {
      if (uso.name === "buscar_base_do_studio") {
        resultados.push({ type: "tool_result", tool_use_id: uso.id, content: textoDoConhecimento(txt(uso.input?.pergunta), ensinadas) });
      } else if (uso.name === "ver_horarios_livres") {
        const conteudo = await horariosLivresTexto(uso.input ?? {}, procedimentos, agora).catch(
          () => "Não consegui ver a agenda agora: diga que a equipe passa os horários.",
        );
        resultados.push({ type: "tool_result", tool_use_id: uso.id, content: conteudo });
      } else if (uso.name === "passar_para_equipe") {
        const entrada = uso.input ?? {};
        passar = {
          motivo: txt(entrada.motivo) || "outro",
          resumo: txt(entrada.resumo).slice(0, 300),
          nome: txt(entrada.nome).slice(0, 80) || undefined,
          interesse: txt(entrada.interesse).slice(0, 80) || undefined,
          horario_escolhido: txt(entrada.horario_escolhido).slice(0, 80) || undefined,
          valor_sinal:
            typeof entrada.valor_sinal === "number" && entrada.valor_sinal > 0 && entrada.valor_sinal < 1000
              ? entrada.valor_sinal
              : undefined,
        };
        resultados.push({
          type: "tool_result",
          tool_use_id: uso.id,
          content:
            "Equipe avisada. Agora responda a cliente como pedido no passo 5 (se for agendamento) ou numa frase curta dizendo que a equipe continua o atendimento.",
        });
      } else {
        resultados.push({ type: "tool_result", tool_use_id: uso.id, content: "Ferramenta desconhecida." });
      }
    }
    mensagens.push({ role: "assistant", content: blocos });
    mensagens.push({ role: "user", content: resultados });
  }
  return { ok: false, erro: "a IA não terminou a resposta" };
}

// ---------------------------------------------------------------------------
// Aviso para a equipe.

/** A atendente nao conseguiu responder: avisa no celular e guarda o motivo. */
async function avisarQueNaoRespondeu(chave: string, nomePerfil: string | null, ultimaMensagem: string, motivo: string) {
  const nome = nomePerfil || "Cliente";
  await prisma.whatsappEvento
    .create({ data: { tipo: "ia-sem-resposta", telefone: chave, acao: `${motivo} (${nome}): ${ultimaMensagem.slice(0, 200)}`, bruto: "{}" } })
    .catch(() => undefined);
  await enviarPush({
    titulo: "Atendente virtual não respondeu",
    corpo: `${nome}\nÚltima mensagem: ${ultimaMensagem.slice(0, 120)}\nResponda pelo WhatsApp.`,
    url: "/",
    tag: `ia-sem-resposta-${chave}`,
  }).catch(() => undefined);
}

const TITULOS: Record<string, string> = {
  quer_agendar: "Quer agendar (atendente virtual)",
  saude: "Pergunta de saúde (atendente virtual)",
  remarcar_ou_cancelar: "Quer remarcar/cancelar (atendente virtual)",
  reclamacao: "Reclamação (atendente virtual)",
  pediu_atendente: "Pediu para falar com vocês",
};

async function avisarEquipe(passar: PassarParaEquipe, contexto: Contexto, nomePerfil: string | null, ultimaMensagem: string) {
  const nome = contexto.cliente?.nome || contexto.lead?.nome || passar.nome || nomePerfil || "Cliente";
  const linhas = [nome, passar.resumo];
  if (passar.horario_escolhido) linhas.push(`Horário: ${passar.horario_escolhido}`);
  if (!passar.resumo) linhas.push(`Última mensagem: ${ultimaMensagem.slice(0, 120)}`);
  linhas.push(passar.motivo === "quer_agendar" ? "Política do sinal já enviada: confirme o horário e mande o Pix." : "Responda pelo WhatsApp.");
  await enviarPush({
    titulo: TITULOS[passar.motivo] ?? "Atendente virtual passou para vocês",
    corpo: linhas.join("\n"),
    url: contexto.cliente ? `/clientes/${contexto.cliente.id}` : "/marketing",
    tag: `ia-${nome}`,
  }).catch(() => undefined);

  if (contexto.lead) {
    const lead = await prisma.lead.findUnique({ where: { id: contexto.lead.id }, select: { interesse: true } });
    const servico = passar.interesse ? servicoDoInteresse(passar.interesse, contexto.procedimentos) : null;
    await prisma.$transaction([
      ...(lead && !lead.interesse?.trim() && servico
        ? [prisma.lead.update({ where: { id: contexto.lead.id }, data: { interesse: servico.nome } })]
        : []),
      prisma.leadInteracao.create({
        data: {
          leadId: contexto.lead.id,
          tipo: "Contato",
          descricao: `Atendente virtual: ${passar.resumo}${passar.horario_escolhido ? ` (horário: ${passar.horario_escolhido})` : ""}`.slice(0, 500),
        },
      }),
    ]).catch(() => undefined);
  }
}

/** Configuracoes: "Voltar a responder todas" (tira as pausas de 12 horas). */
export async function liberarConversasPausadas() {
  const resultado = await prisma.atendimentoIaConversa.updateMany({
    where: { pausadaAte: { gt: new Date() } },
    data: { pausadaAte: null },
  });
  return resultado.count;
}
