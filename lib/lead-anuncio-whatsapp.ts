import { ORIGEM_INSTAGRAM_ADS } from "@/lib/atribuicao-campanha";
import { interesseDaCampanha } from "@/lib/campanha-instagram";
import { CONTA_META_PERMITIDA, normalizarContaMeta } from "@/lib/gasto-meta-ads";
import { ajustarValorPrevistoDoLead } from "@/lib/valor-previsto-lead";
import { prisma } from "@/lib/prisma";
import { enviarPush } from "@/lib/push";
import { chaveTelefone, formatarTelefoneNacional, telefoneValido } from "@/lib/telefone-chave";

/**
 * Lead automatico do anuncio "clique para o WhatsApp" (Instagram/Facebook).
 *
 * A primeira mensagem de quem tocou no anuncio chega no webhook com o
 * "referral" (anuncio de origem). Com ele:
 *  - numero novo: cria o lead (origem Instagram Ads) na campanha do anuncio;
 *  - numero que ja e lead ou cliente: NAO duplica, so registra que voltou;
 *  - sem referral (mensagem organica): nada acontece aqui.
 * Nunca responde a cliente (a Meta ja responde no anuncio). Lead novo nao gera
 * aviso no celular (so quem ja era lead/cliente e voltou). Nada aqui pode travar o webhook: qualquer falha vira so log.
 */

// Identificador (utm) da campanha do Instagram, usado quando nao da para
// descobrir a campanha pelo proprio anuncio.
const UTM_CAMPANHA_PADRAO = "ig_limpeza_pele_taboao";

export type ReferralAnuncio = {
  sourceType: string;
  sourceId: string;
  sourceUrl: string;
  headline: string;
  body: string;
  ctwaClid: string;
  mediaType: string;
};

function texto(valor: unknown): string {
  return typeof valor === "string" ? valor.trim() : typeof valor === "number" ? String(valor) : "";
}

function semAcento(valor?: string | null) {
  return (valor || "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
}

/** Procura no aviso (qualquer formato: Telnyx ou Meta) o objeto "referral". */
function acharReferral(no: unknown, profundidade = 0): Record<string, unknown> | null {
  if (!no || typeof no !== "object" || profundidade > 8) return null;
  if (Array.isArray(no)) {
    for (const item of no) {
      const achado = acharReferral(item, profundidade + 1);
      if (achado) return achado;
    }
    return null;
  }
  const objeto = no as Record<string, unknown>;
  const referral = objeto.referral;
  if (referral && typeof referral === "object" && !Array.isArray(referral)) return referral as Record<string, unknown>;
  for (const valor of Object.values(objeto)) {
    const achado = acharReferral(valor, profundidade + 1);
    if (achado) return achado;
  }
  return null;
}

/** Nome do perfil do WhatsApp (contacts[].profile.name ou parecido). */
export function acharNomePerfil(no: unknown, profundidade = 0): string {
  if (!no || typeof no !== "object" || profundidade > 8) return "";
  if (Array.isArray(no)) {
    for (const item of no) {
      const nome = acharNomePerfil(item, profundidade + 1);
      if (nome) return nome;
    }
    return "";
  }
  const objeto = no as Record<string, unknown>;
  const perfil = objeto.profile;
  if (perfil && typeof perfil === "object" && texto((perfil as Record<string, unknown>).name)) {
    return texto((perfil as Record<string, unknown>).name);
  }
  for (const chave of ["contacts", "contact", "from", "sender", "payload", "data", "entry", "changes", "value", "whatsapp"]) {
    if (objeto[chave] && typeof objeto[chave] === "object") {
      const nome = acharNomePerfil(objeto[chave], profundidade + 1);
      if (nome) return nome;
    }
  }
  const from = objeto.from;
  if (from && typeof from === "object") {
    const nome = texto((from as Record<string, unknown>).name) || texto((from as Record<string, unknown>).profile_name);
    if (nome) return nome;
  }
  return "";
}

export function lerReferralDoAviso(corpo: string): { referral: ReferralAnuncio; nomePerfil: string } | null {
  if (!corpo.includes("referral")) return null; // atalho: aviso comum nem e analisado
  let evento: unknown;
  try {
    evento = JSON.parse(corpo);
  } catch {
    return null;
  }
  const bruto = acharReferral(evento);
  if (!bruto) return null;
  const referral: ReferralAnuncio = {
    sourceType: texto(bruto.source_type ?? bruto.sourceType),
    sourceId: texto(bruto.source_id ?? bruto.sourceId),
    sourceUrl: texto(bruto.source_url ?? bruto.sourceUrl),
    headline: texto(bruto.headline).slice(0, 200),
    body: texto(bruto.body).slice(0, 300),
    ctwaClid: texto(bruto.ctwa_clid ?? bruto.ctwaClid),
    mediaType: texto(bruto.media_type ?? bruto.mediaType),
  };
  // So anuncio: source_type "ad" (ou o codigo de clique do anuncio).
  if (semAcento(referral.sourceType) !== "ad" && !referral.ctwaClid) return null;
  return { referral, nomePerfil: acharNomePerfil(evento).slice(0, 120) };
}

/** Numero do WhatsApp -> "(11) 91234-5678". Celular sem o 9 (formato antigo do WhatsApp) ganha o 9. */
export function telefoneDoWhatsapp(numero: string) {
  let digitos = numero.replace(/\D/g, "");
  if (digitos.length >= 12 && digitos.startsWith("55")) digitos = digitos.slice(2);
  if (digitos.length === 10 && /[6-9]/.test(digitos[2])) digitos = `${digitos.slice(0, 2)}9${digitos.slice(2)}`;
  return formatarTelefoneNacional(digitos);
}

/** Nome do perfil de quem mandou a mensagem (vazio se nao vier). */
export function nomePerfilDoAviso(corpo: string) {
  try {
    return acharNomePerfil(JSON.parse(corpo)).slice(0, 120);
  } catch {
    return "";
  }
}

/** Numero do WhatsApp e brasileiro (55 + DDD + numero)? */
export function numeroBrasileiro(numero: string) {
  const digitos = numero.replace(/\D/g, "");
  return digitos.startsWith("55") && (digitos.length === 12 || digitos.length === 13) && telefoneValido(numero);
}

/** Lead (o aberto, senao o mais recente) e cliente com este telefone. Leve: filtra pelo final. */
export async function acharPorTelefone(numero: string) {
  const chave = chaveTelefone(numero);
  const final4 = chave.slice(-4);
  const [leads, clientes] = await Promise.all([
    prisma.lead.findMany({
      where: { telefone: { endsWith: final4 } },
      select: { id: true, nome: true, telefone: true, etapa: true },
      orderBy: { updatedAt: "desc" },
    }),
    prisma.cliente.findMany({
      where: { OR: [{ telefone: { endsWith: final4 } }, { whatsapp: { endsWith: final4 } }] },
      select: { id: true, nome: true, telefone: true, whatsapp: true },
    }),
  ]);
  const doNumero = leads.filter((lead) => chaveTelefone(lead.telefone) === chave);
  const lead =
    doNumero.find((item) => item.etapa !== "Convertido" && item.etapa !== "Perdido") ?? doNumero[0] ?? null;
  const cliente =
    clientes.find((item) => chaveTelefone(item.telefone) === chave || chaveTelefone(item.whatsapp) === chave) ?? null;
  return { chave, lead, cliente };
}

/** Campanha do CRM do anuncio: pergunta a Meta de qual campanha e o anuncio (so a conta do Studio). */
async function campanhaDoAnuncio(sourceId: string): Promise<{ id: number; nome: string } | null> {
  const token = process.env.META_ADS_TOKEN?.trim();
  if (token && /^\d{5,30}$/.test(sourceId)) {
    try {
      const versao = process.env.META_ADS_API_VERSION?.trim() || "v26.0";
      const parametros = new URLSearchParams({ fields: "campaign_id,account_id", access_token: token });
      const resposta = await fetch(`https://graph.facebook.com/${versao}/${sourceId}?${parametros.toString()}`, {
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
      });
      if (resposta.ok) {
        const dados = (await resposta.json()) as { campaign_id?: string; account_id?: string };
        const conta = normalizarContaMeta(dados.account_id);
        if (dados.campaign_id && (!conta || conta === CONTA_META_PERMITIDA)) {
          const campanha = await prisma.campanhaMarketing.findUnique({
            where: { metaCampanhaId: String(dados.campaign_id) },
            select: { id: true, nome: true },
          });
          if (campanha) return campanha;
        }
      }
    } catch {
      // Sem resposta da Meta: usa a campanha padrao abaixo.
    }
  }
  const campanhas = await prisma.campanhaMarketing.findMany({
    where: { utmCampaign: { not: null } },
    select: { id: true, nome: true, utmCampaign: true },
  });
  const padrao = campanhas.find((item) => semAcento(item.utmCampaign) === UTM_CAMPANHA_PADRAO);
  return padrao ? { id: padrao.id, nome: padrao.nome } : null;
}

function descricaoAnuncio(referral: ReferralAnuncio) {
  const partes = [
    referral.headline ? `"${referral.headline}"` : "",
    referral.sourceId ? `anúncio ${referral.sourceId}` : "",
  ].filter(Boolean);
  return partes.length ? partes.join(" · ") : "anúncio do Instagram/Facebook";
}

/**
 * Chamado pelo webhook para cada mensagem recebida. Devolve o que fez, ou null
 * se a mensagem nao veio de anuncio.
 */
export async function registrarLeadDoAnuncio(corpo: string, numero: string): Promise<string | null> {
  const lido = lerReferralDoAviso(corpo);
  if (!lido) return null;
  const { referral, nomePerfil } = lido;
  const final = numero.replace(/\D/g, "").slice(-4);
  console.log(`[whatsapp] referral recebido (final ${final}, nome "${nomePerfil}"): ${JSON.stringify(referral)}`);

  // O WhatsApp manda sempre com o codigo do pais: Brasil e 55 + DDD + numero.
  const digitosWhatsapp = numero.replace(/\D/g, "");
  const brasileiro =
    digitosWhatsapp.startsWith("55") && (digitosWhatsapp.length === 12 || digitosWhatsapp.length === 13);
  if (!brasileiro || !telefoneValido(numero)) {
    await enviarPush({
      titulo: "Lead do Instagram (número de fora)",
      corpo: `${nomePerfil || "Alguém"} chamou pelo anúncio com um número de fora do Brasil. Responda pelo WhatsApp do celular.`,
      url: "/marketing",
    }).catch(() => undefined);
    return "anúncio: número de fora do Brasil (não virou lead)";
  }

  const chave = chaveTelefone(numero);
  const final4 = chave.slice(-4);
  const agora = new Date();
  const anuncio = descricaoAnuncio(referral);

  // So os cadastros com o mesmo final (leve), depois compara DDD + 8 digitos.
  const [leads, clientes] = await Promise.all([
    prisma.lead.findMany({
      where: { telefone: { endsWith: final4 } },
      select: { id: true, nome: true, telefone: true, etapa: true },
      orderBy: { updatedAt: "desc" },
    }),
    prisma.cliente.findMany({
      where: { OR: [{ telefone: { endsWith: final4 } }, { whatsapp: { endsWith: final4 } }] },
      select: { id: true, nome: true, telefone: true, whatsapp: true },
    }),
  ]);
  const doNumero = leads.filter((lead) => chaveTelefone(lead.telefone) === chave);
  const lead =
    doNumero.find((item) => item.etapa !== "Convertido" && item.etapa !== "Perdido") ?? doNumero[0] ?? null;
  const cliente =
    clientes.find((item) => chaveTelefone(item.telefone) === chave || chaveTelefone(item.whatsapp) === chave) ?? null;

  // 1. Ja e lead: nao duplica, so registra que voltou pelo anuncio.
  if (lead) {
    await prisma.$transaction([
      prisma.lead.update({
        where: { id: lead.id },
        data: { chamouWhatsapp: "Chamou", ultimoContatoEm: agora, ultimaMensagemEm: agora },
      }),
      prisma.leadInteracao.create({
        data: {
          leadId: lead.id,
          tipo: "Contato",
          descricao: `Voltou pelo anúncio de clique para o WhatsApp (${anuncio}). Lead já existia (${lead.etapa}); não foi criado outro.`,
        },
      }),
    ]);
    await enviarPush({
      titulo: "Voltou pelo anúncio do Instagram",
      corpo: `${lead.nome} (${lead.etapa}) chamou de novo pelo anúncio.`,
      url: "/marketing",
      tag: `lead-anuncio-${lead.id}`,
    }).catch(() => undefined);
    return `anúncio: lead já existia (${lead.nome}), registrado que voltou`;
  }

  // 2. Ja e cliente (sem lead): nao cria nada, so registra.
  if (cliente) {
    await prisma.comunicacaoRegistro.create({
      data: {
        clienteId: cliente.id,
        destinatarioNome: cliente.nome,
        telefone: formatarTelefoneNacional(cliente.whatsapp || cliente.telefone),
        categoria: "Voltou pelo anúncio",
        canal: "WhatsApp",
        mensagem: `Chamou pelo anúncio de clique para o WhatsApp (${anuncio}).`,
        status: "Recebida",
        usuario: "Sistema",
        enviadoEm: agora,
      },
    });
    await enviarPush({
      titulo: "Cliente voltou pelo anúncio do Instagram",
      corpo: `${cliente.nome} (já é cliente) chamou pelo anúncio.`,
      url: `/clientes/${cliente.id}`,
      tag: `cliente-anuncio-${cliente.id}`,
    }).catch(() => undefined);
    return `anúncio: já é cliente (${cliente.nome}), registrado que voltou`;
  }

  // 3. Numero novo: cria o lead na campanha do anuncio.
  const campanha = await campanhaDoAnuncio(referral.sourceId);
  const telefone = telefoneDoWhatsapp(numero);
  const nome = nomePerfil || `Instagram · ${telefone}`;
  const criado = await prisma.lead.create({
    data: {
      nome,
      telefone,
      origem: ORIGEM_INSTAGRAM_ADS,
      interesse: interesseDaCampanha(campanha?.nome) ?? null,
      etapa: "Novo",
      valorPrevisto: 0,
      campanhaId: campanha?.id ?? null,
      chamouWhatsapp: "Chamou",
      primeiraMensagemEm: agora,
      ultimaMensagemEm: agora,
      ultimoContatoEm: agora,
      observacoes: `Veio pelo anúncio de clique para o WhatsApp: ${anuncio}.`,
    },
    select: { id: true },
  });
  await ajustarValorPrevistoDoLead(criado.id).catch(() => undefined);
  await prisma.leadInteracao.create({
    data: {
      leadId: criado.id,
      tipo: "Criação",
      descricao: `Criado sozinho: chamou no WhatsApp pelo anúncio (${anuncio})${
        campanha ? `, campanha ${campanha.nome}` : ", sem campanha encontrada"
      }.${referral.ctwaClid ? ` Código do clique: ${referral.ctwaClid.slice(0, 80)}.` : ""}`,
    },
  });
  await prisma.auditoria
    .create({
      data: {
        modulo: "Marketing",
        acao: "Lead do Instagram automático",
        entidade: "Lead",
        entidadeId: String(criado.id),
        usuario: "Sistema (WhatsApp)",
        detalhes: `${nome} · ${telefone} · ${campanha?.nome ?? "sem campanha"} · ${anuncio}`,
      },
    })
    .catch(() => undefined);
  // Sem aviso no celular para lead novo (enchia a tela): ele aparece no Funil.
  return `anúncio: lead criado (${nome})${campanha ? ` em ${campanha.nome}` : " sem campanha"}`;
}
