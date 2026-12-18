import {
  acharPorTelefone,
  nomePerfilDoAviso,
  numeroBrasileiro,
  telefoneDoWhatsapp,
} from "@/lib/lead-anuncio-whatsapp";
import { prisma } from "@/lib/prisma";
import { enviarPush } from "@/lib/push";
import { chaveTelefone, formatarTelefoneNacional } from "@/lib/telefone-chave";
import { ajustarValorPrevistoDoLead } from "@/lib/valor-previsto-lead";

/**
 * Mensagens recebidas no WhatsApp que NAO vieram do anuncio do Instagram.
 *
 * 1. Com codigo de atendimento (SR-...): veio da landing page do Google.
 *    - acha o lead do codigo (criado no clique) e completa com nome e telefone;
 *    - sem lead do codigo: cria com origem Google Ads e a campanha do codigo;
 *    - telefone que ja e lead/cliente: nao duplica, registra que voltou pelo Google.
 * 2. Sem codigo (organico), numero que nao existe no CRM: vira lead direto
 *    (etapa Novo; sem resposta em 3 dias vai sozinho para Perdidos). Numero ja
 *    no CRM ou na lista de ignorados: nada novo.
 * Nunca responde a pessoa. So numeros brasileiros. Falha aqui nao trava o webhook.
 */

const REGEX_CODIGO = /\bSR-[A-Z]{2,5}-[A-Z0-9]{4,8}\b/i;
export const ORIGEM_WHATSAPP_ORGANICO = "WhatsApp orgânico";
const ORIGEM_GOOGLE_ADS = "Google Ads";

// Mesmo "prefixo -> servico" da captura de clique (rede de seguranca).
const TERMOS_POR_PREFIXO: Record<string, string> = {
  "SR-LIM": "limpeza",
  "SR-LP": "limpeza",
  "SR-CRIO": "medidas",
  "SR-DEP": "depila",
  "SR-SOB": "ndyag",
  "SR-LAS": "ndyag",
  "SR-TAT": "ndyag",
};

function semAcento(valor?: string | null) {
  return (valor || "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
}

function nomeProvisorio(nome: string) {
  return nome.startsWith("Contato via anúncio") || nome.startsWith("Instagram · ") || nome.startsWith("WhatsApp · ");
}

async function campanhaDoCodigo(codigo: string) {
  const termo = TERMOS_POR_PREFIXO[codigo.split("-").slice(0, 2).join("-").toUpperCase()];
  if (!termo) return null;
  const campanhas = await prisma.campanhaMarketing.findMany({ select: { id: true, nome: true, canal: true } });
  const google = campanhas.filter((item) => semAcento(item.canal).includes("google"));
  return (
    google.find((item) => semAcento(item.nome).includes(termo)) ??
    campanhas.find((item) => semAcento(item.nome).includes(termo)) ??
    null
  );
}

async function avisar(titulo: string, corpo: string, url: string, tag: string) {
  await enviarPush({ titulo, corpo, url, tag }).catch(() => undefined);
}

/* --------------------------------------------------------------- Google */

async function registrarGoogle(codigo: string, numero: string, nomePerfil: string): Promise<string> {
  const agora = new Date();
  const telefone = telefoneDoWhatsapp(numero);
  const [{ lead: doTelefone, cliente }, doCodigo] = await Promise.all([
    acharPorTelefone(numero),
    prisma.lead.findFirst({
      where: { OR: [{ codigoAtendimento: codigo }, { codigosExtras: { contains: codigo } }] },
      select: {
        id: true,
        nome: true,
        telefone: true,
        etapa: true,
        gclid: true,
        campanhaId: true,
        clienteId: true,
        agendamentoId: true,
        primeiraMensagemEm: true,
        codigoAtendimento: true,
      },
    }),
  ]);
  const nomeContato = nomePerfil || cliente?.nome || "";

  // A mesma pessoa mandando de novo com o mesmo codigo: so atualiza a data.
  if (doCodigo && doTelefone && doCodigo.id === doTelefone.id) {
    await prisma.lead.update({ where: { id: doCodigo.id }, data: { ultimaMensagemEm: agora } });
    return `google: ${doCodigo.nome} mandou de novo (${codigo})`;
  }

  // Telefone ja e outro lead: nao duplica. Passa o codigo (e o clique do Google)
  // para o lead que ja existe e tira o lead provisorio do clique.
  if (doTelefone) {
    await prisma.$transaction(async (tx) => {
      const atual = await tx.lead.findUnique({
        where: { id: doTelefone.id },
        select: { codigosExtras: true, codigoAtendimento: true, gclid: true, campanhaId: true },
      });
      const extras = new Set(
        (atual?.codigosExtras || "")
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean),
      );
      if (atual?.codigoAtendimento !== codigo) extras.add(codigo);
      await tx.lead.update({
        where: { id: doTelefone.id },
        data: {
          codigosExtras: extras.size ? Array.from(extras).join(", ") : null,
          ...(!atual?.gclid && doCodigo?.gclid ? { gclid: doCodigo.gclid } : {}),
          ...(!atual?.campanhaId && doCodigo?.campanhaId ? { campanhaId: doCodigo.campanhaId } : {}),
          chamouWhatsapp: "Chamou",
          ultimaMensagemEm: agora,
          ultimoContatoEm: agora,
        },
      });
      await tx.leadInteracao.create({
        data: {
          leadId: doTelefone.id,
          tipo: "Contato",
          descricao: `Voltou pelo Google: chamou no WhatsApp com o código ${codigo}. Lead já existia (${doTelefone.etapa}); não foi criado outro.`,
        },
      });
      const provisorio =
        doCodigo &&
        !doCodigo.telefone &&
        doCodigo.etapa === "Novo" &&
        !doCodigo.agendamentoId &&
        !doCodigo.clienteId;
      if (provisorio) await tx.lead.delete({ where: { id: doCodigo.id } });
    });
    await avisar(
      "Voltou pelo Google",
      `${doTelefone.nome} (${doTelefone.etapa}) chamou de novo pelo Google.`,
      "/marketing",
      `lead-google-${doTelefone.id}`,
    );
    return `google: lead já existia (${doTelefone.nome}), registrado que voltou`;
  }

  // Lead do codigo (criado no clique da landing page): completa.
  if (doCodigo) {
    const nome = nomeProvisorio(doCodigo.nome) && nomeContato ? nomeContato : doCodigo.nome;
    await prisma.$transaction(async (tx) => {
      await tx.lead.update({
        where: { id: doCodigo.id },
        data: {
          nome,
          telefone: doCodigo.telefone || telefone,
          chamouWhatsapp: "Chamou",
          primeiraMensagemEm: doCodigo.primeiraMensagemEm ?? agora,
          ultimaMensagemEm: agora,
          ultimoContatoEm: agora,
          // Ja e cliente: liga ao cadastro (nao cria outra pessoa).
          ...(cliente && !doCodigo.clienteId ? { clienteId: cliente.id } : {}),
        },
      });
      await tx.leadInteracao.create({
        data: {
          leadId: doCodigo.id,
          tipo: "Contato",
          descricao: `Chamou no WhatsApp com o código ${codigo}.${
            cliente ? ` Já é cliente (${cliente.nome}): ligado ao cadastro dela.` : ""
          }`,
        },
      });
      await ajustarValorPrevistoDoLead(doCodigo.id, tx);
    });
    await avisar(
      cliente ? "Voltou pelo Google" : "Novo lead do Google",
      cliente ? `${nome} (já é cliente) chamou pelo Google.` : `Novo lead do Google: ${nome}`,
      "/marketing",
      `lead-google-${doCodigo.id}`,
    );
    return `google: lead do código completado (${nome})`;
  }

  // Sem lead do codigo e ja e cliente: so registra.
  if (cliente) {
    await prisma.comunicacaoRegistro.create({
      data: {
        clienteId: cliente.id,
        destinatarioNome: cliente.nome,
        telefone: formatarTelefoneNacional(cliente.whatsapp || cliente.telefone),
        categoria: "Voltou pelo Google",
        canal: "WhatsApp",
        mensagem: `Chamou no WhatsApp com o código ${codigo} (Google).`,
        status: "Recebida",
        usuario: "Sistema",
        enviadoEm: agora,
      },
    });
    await avisar("Voltou pelo Google", `${cliente.nome} (já é cliente) chamou pelo Google.`, `/clientes/${cliente.id}`, `cliente-google-${cliente.id}`);
    return `google: já é cliente (${cliente.nome}), registrado que voltou`;
  }

  // Ninguem: cria o lead do Google.
  const campanha = await campanhaDoCodigo(codigo);
  const nome = nomeContato || `WhatsApp · ${telefone}`;
  const criado = await prisma.lead.create({
    data: {
      nome,
      telefone,
      origem: ORIGEM_GOOGLE_ADS,
      etapa: "Novo",
      valorPrevisto: 0,
      campanhaId: campanha?.id ?? null,
      codigoAtendimento: codigo,
      chamouWhatsapp: "Chamou",
      primeiraMensagemEm: agora,
      ultimaMensagemEm: agora,
      ultimoContatoEm: agora,
    },
    select: { id: true },
  });
  await prisma.leadInteracao.create({
    data: {
      leadId: criado.id,
      tipo: "Criação",
      descricao: `Criado sozinho: chamou no WhatsApp com o código ${codigo}${
        campanha ? `, campanha ${campanha.nome}` : ", sem campanha encontrada"
      } (o clique da página não tinha chegado).`,
    },
  });
  await ajustarValorPrevistoDoLead(criado.id).catch(() => undefined);
  await avisar("Novo lead do Google", `Novo lead do Google: ${nome}`, "/marketing", `lead-google-${criado.id}`);
  return `google: lead criado (${nome})`;
}

/* ------------------------------------------------------------- organico */

async function registrarOrganico(numero: string, nomePerfil: string, chaveNumero: string): Promise<string> {
  const agora = new Date();
  const contato = await prisma.contatoWhatsapp.findUnique({ where: { chave: chaveNumero } });
  if (contato) {
    await prisma.contatoWhatsapp.update({
      where: { id: contato.id },
      data: {
        mensagens: { increment: 1 },
        ultimaMensagemEm: agora,
        ...(contato.status === "PENDENTE" && contato.nome.startsWith("WhatsApp · ") && nomePerfil ? { nome: nomePerfil } : {}),
      },
    });
    // Continua conversando: o lead fica "vivo" (nao vai para Perdidos).
    if (contato.leadId) {
      await prisma.lead.updateMany({
        where: { id: contato.leadId, etapa: { notIn: ["Convertido", "Perdido"] } },
        data: { ultimaMensagemEm: agora },
      });
    }
    return `orgânico: contato já registrado (${contato.status.toLowerCase()})`;
  }

  const { lead, cliente } = await acharPorTelefone(numero);
  if (lead && lead.etapa !== "Convertido" && lead.etapa !== "Perdido") {
    await prisma.lead.update({ where: { id: lead.id }, data: { ultimaMensagemEm: agora } });
    return `orgânico: já é lead (${lead.nome})`;
  }
  if (lead || cliente) return `orgânico: já está no CRM (${cliente?.nome ?? lead?.nome})`;

  // Numero novo: vira lead direto (etapa Novo). Sem resposta em 3 dias, vai
  // sozinho para Perdidos. O registro do contato evita criar duas vezes.
  const telefone = telefoneDoWhatsapp(numero);
  const nome = nomePerfil || `WhatsApp · ${telefone}`;
  try {
    await prisma.contatoWhatsapp.create({
      data: { chave: chaveNumero, telefone, nome, primeiraMensagemEm: agora, ultimaMensagemEm: agora, status: "VIROU_LEAD" },
    });
  } catch {
    return "orgânico: contato já registrado"; // duas mensagens ao mesmo tempo
  }
  const criado = await prisma.$transaction(async (tx) => {
    const novo = await tx.lead.create({
      data: {
        nome,
        telefone,
        origem: ORIGEM_WHATSAPP_ORGANICO,
        etapa: "Novo",
        valorPrevisto: 0,
        chamouWhatsapp: "Chamou",
        primeiraMensagemEm: agora,
        ultimaMensagemEm: agora,
        ultimoContatoEm: agora,
      },
      select: { id: true },
    });
    await tx.leadInteracao.create({
      data: { leadId: novo.id, tipo: "Criação", descricao: "Chamou no WhatsApp sem anúncio (orgânico). Lead criado automaticamente." },
    });
    await tx.contatoWhatsapp.update({ where: { chave: chaveNumero }, data: { leadId: novo.id } });
    return novo;
  });
  await ajustarValorPrevistoDoLead(criado.id).catch(() => undefined);
  await avisar("Novo contato no WhatsApp", `Novo lead (WhatsApp orgânico): ${nome}`, "/marketing", `contato-${chaveNumero}`);
  return `orgânico: virou lead (${nome})`;
}

/**
 * Chamado pelo webhook para cada mensagem recebida que nao era botao nem
 * anuncio do Instagram. Devolve o que fez (ou null se nao fez nada).
 */
export async function registrarContatoWhatsapp(corpo: string, numero: string): Promise<string | null> {
  const codigo = corpo.match(REGEX_CODIGO)?.[0].toUpperCase() ?? null;
  const nomePerfil = nomePerfilDoAviso(corpo);
  if (!numeroBrasileiro(numero)) {
    if (codigo) {
      await avisar(
        "Lead do Google (número de fora)",
        `${nomePerfil || "Alguém"} chamou com o código ${codigo} de um número de fora do Brasil. Responda pelo WhatsApp do celular.`,
        "/marketing",
        `google-fora-${codigo}`,
      );
      return "google: número de fora do Brasil (não virou lead)";
    }
    return null;
  }
  if (codigo) return registrarGoogle(codigo, numero, nomePerfil);
  return registrarOrganico(numero, nomePerfil, chaveTelefone(numero));
}
