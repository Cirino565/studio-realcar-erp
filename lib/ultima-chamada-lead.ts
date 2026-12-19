import { prisma } from "@/lib/prisma";
import { ORIGEM_WHATSAPP_ORGANICO } from "@/lib/contato-whatsapp";
import { agoraSaoPaulo, inicioDia, primeiroNome } from "@/lib/aniversario-automatico";
import { guardarMensagemAutomatica } from "@/lib/atendimento-ia";
import { chamadasRecentes } from "@/lib/contato-recente";
import { diaSemAtendimento } from "@/lib/janela-confirmacao";
import { encerrarLeadsSemContato } from "@/lib/leads-sem-contato";
import { CATEGORIA_REATIVACAO_PERDIDOS } from "@/lib/reativacao-perdidos";
import { chaveTelefone } from "@/lib/telefone-chave";
import {
  enviarModeloNomeProcedimento,
  horaEnvioConfirmacao,
  modoUltimaChamadaLead,
  templateDaUltimaChamada,
} from "@/lib/whatsapp-api";

// Ultima chamada para o lead que foi sozinho para "Perdido" (3 dias em Novo
// sem resposta): o modelo ultima_chamada_lead, uma vez so por pessoa. Conta
// como a "reativacao" dela (sai da lista manual de Reativacao de perdidos).
// So para quem perdeu ha ate 3 dias, nao mandou mensagem nesse tempo, nao tem
// horario marcado e nao recebeu outra chamada nos ultimos 15 dias. Ate 10 por
// dia, a partir das 10h, em dia de atendimento.

const MOTIVOS = ["Sem resposta"];
const DIAS_JANELA = 3;
const LIMITE_POR_DIA = 10;
const UM_DIA = 24 * 60 * 60 * 1000;
const USUARIO = "Envio automático";
const NAO_SAO_NOMES = new Set(["lead", "cliente", "contato", "whatsapp", "instagram", "facebook", "google", "anuncio", "anúncio", "teste", "sem"]);

/** Primeiro nome que parece nome de gente ("" quando nao parece). */
export function nomeParaMensagem(nome?: string | null) {
  const primeiro = primeiroNome(nome || "");
  if (!/^[\p{L}]{2,20}$/u.test(primeiro)) return "";
  if (NAO_SAO_NOMES.has(primeiro.toLocaleLowerCase("pt-BR"))) return "";
  return primeiro;
}

/** "limpeza de pele" / "nossos tratamentos" (sem interesse anotado). */
export function procedimentoParaMensagem(interesse?: string | null) {
  const texto = (interesse || "").split(/[,;/]/)[0].trim();
  return texto ? texto.toLocaleLowerCase("pt-BR") : "nossos tratamentos";
}

export function textoUltimaChamada(nome: string, procedimento: string) {
  return (
    `Oi, ${nome}! Tudo bem? 😊 Vi que você se interessou por ${procedimento} aqui no Studio Realçar e a gente acabou não conseguindo marcar. ` +
    "Seguimos de portas abertas pra te receber! Se quiser, é só tocar no botão abaixo que eu separo um horário pra você 💛 [Quero agendar] [Não tenho interesse]"
  );
}

export async function enviarUltimasChamadasLead(agora: Date = new Date()) {
  const modo = modoUltimaChamadaLead();
  if (modo === "desligado") return { enviados: 0, motivo: "desligado" };

  const { hojeISO, hora } = agoraSaoPaulo(agora);
  const inicioHoje = inicioDia(hojeISO);

  if (modo === "teste") {
    const jaTestou = await prisma.whatsappEvento.count({
      where: { tipo: "teste-ultima-chamada", acao: { startsWith: "enviado" }, createdAt: { gte: inicioHoje } },
    });
    if (jaTestou > 0) return { enviados: 0, motivo: "teste já enviado hoje" };
    const destino = process.env.WHATSAPP_TELEFONE_TESTE!;
    const resultado = await enviarModeloNomeProcedimento({
      template: templateDaUltimaChamada(),
      telefone: destino,
      primeiroNome: "Teste",
      procedimento: "limpeza de pele",
      botoes: ["LEAD_AGENDAR:0", "LEAD_SAIR:0"],
    });
    await prisma.whatsappEvento.create({
      data: {
        tipo: "teste-ultima-chamada",
        telefone: destino,
        acao: resultado.ok ? `enviado (${resultado.template})` : `erro: ${resultado.erro}`,
        bruto: "{}",
      },
    });
    return { enviados: resultado.ok ? 1 : 0, motivo: "teste" };
  }

  if (hora < horaEnvioConfirmacao() || hora >= 20) return { enviados: 0, motivo: "fora do horário" };
  if (diaSemAtendimento(hojeISO).fechado) return { enviados: 0, motivo: "dia sem atendimento" };

  // Quem passou dos 3 dias parado vai para Perdido agora (antes so ia ao abrir o funil).
  await encerrarLeadsSemContato(agora).catch((erro) => console.error("[whatsapp] erro ao encerrar leads parados", erro));

  const [enviadasHoje, falhasHoje] = await Promise.all([
    prisma.comunicacaoRegistro.count({
      where: { categoria: CATEGORIA_REATIVACAO_PERDIDOS, usuario: USUARIO, createdAt: { gte: inicioHoje } },
    }),
    prisma.whatsappEvento.findMany({
      where: { tipo: "ultima-chamada-erro", createdAt: { gte: inicioHoje } },
      select: { telefone: true },
    }),
  ]);
  const restam = LIMITE_POR_DIA - enviadasHoje;
  if (restam <= 0) return { enviados: 0, motivo: "limite do dia" };

  const corte = new Date(agora.getTime() - DIAS_JANELA * UM_DIA);
  const leads = await prisma.lead.findMany({
    where: {
      etapa: "Perdido",
      motivoPerda: { in: MOTIVOS },
      perdidoEm: { gte: corte },
      reativacaoEnviadaEm: null,
      telefone: { not: null },
    },
    select: { id: true, nome: true, telefone: true, interesse: true, origem: true, clienteId: true, perdidoEm: true },
    orderBy: { perdidoEm: "asc" },
    take: 50,
  });
  if (leads.length === 0) return { enviados: 0, motivo: "ninguém hoje" };

  const chaves = leads.map((lead) => chaveTelefone(lead.telefone)).filter((chave) => chave.length === 10);
  const clienteIds = leads.map((lead) => lead.clienteId).filter((id): id is number => Boolean(id));
  const [falouAgora, conversas, comHorario, clientes, recentes] = await Promise.all([
    prisma.atendimentoIaMensagem.findMany({
      where: { chave: { in: chaves }, autor: "CLIENTE", createdAt: { gte: corte } },
      select: { chave: true },
    }),
    prisma.atendimentoIaConversa.findMany({ where: { chave: { in: chaves } }, select: { chave: true, nomePerfil: true } }),
    clienteIds.length > 0
      ? prisma.agendamento.findMany({
          // Horario marcado para frente OU ja atendida alguma vez (ja e cliente).
          where: {
            clienteId: { in: clienteIds },
            OR: [{ data: { gte: agora }, status: { notIn: ["Cancelado", "Faltou"] } }, { status: "Atendido" }],
          },
          select: { clienteId: true },
        })
      : Promise.resolve([] as { clienteId: number }[]),
    clienteIds.length > 0
      ? prisma.cliente.findMany({ where: { id: { in: clienteIds } }, select: { id: true, status: true, reativacaoSituacao: true } })
      : Promise.resolve([] as { id: number; status: string; reativacaoSituacao: string | null }[]),
    chamadasRecentes(clienteIds, { agora }),
  ]);
  const falou = new Set(falouAgora.map((item) => item.chave));
  const nomePerfil = new Map(conversas.map((item) => [item.chave, item.nomePerfil]));
  const marcadas = new Set(comHorario.map((item) => item.clienteId));
  const naoQuer = new Set(
    clientes
      .filter((item) => item.status === "Inativa" || item.reativacaoSituacao === "Não quer mais")
      .map((item) => item.id),
  );
  const falharam = new Set(falhasHoje.map((item) => chaveTelefone(item.telefone)));
  const jaNestaRodada = new Set<string>();

  let enviados = 0;
  for (const lead of leads) {
    if (enviados >= restam) break;
    const chave = chaveTelefone(lead.telefone);
    if (chave.length !== 10 || falou.has(chave) || falharam.has(chave) || jaNestaRodada.has(chave)) continue;
    if (lead.clienteId && (marcadas.has(lead.clienteId) || naoQuer.has(lead.clienteId) || recentes.has(lead.clienteId))) continue;
    // Chamou sem anuncio e sem dizer o que queria (fornecedor, engano...): nao
    // manda mensagem de propaganda.
    if (lead.origem === ORIGEM_WHATSAPP_ORGANICO && !(lead.interesse || "").trim()) continue;
    const nome = nomeParaMensagem(lead.nome) || nomeParaMensagem(nomePerfil.get(chave));
    if (!nome) continue;
    const procedimento = procedimentoParaMensagem(lead.interesse);

    // Marca antes de mandar (duas rodadas juntas nao mandam duas vezes).
    const marcado = await prisma.lead.updateMany({
      where: { id: lead.id, reativacaoEnviadaEm: null, etapa: "Perdido" },
      data: { reativacaoEnviadaEm: agora, reativacaoResultado: null, reativacaoResultadoEm: null },
    });
    if (marcado.count === 0) continue;
    jaNestaRodada.add(chave);

    const telefone = lead.telefone!.trim();
    const resultado = await enviarModeloNomeProcedimento({
      template: templateDaUltimaChamada(),
      telefone,
      primeiroNome: nome,
      procedimento,
      botoes: [`LEAD_AGENDAR:${lead.id}`, `LEAD_SAIR:${lead.id}`],
    });
    if (!resultado.ok) {
      await prisma.lead.update({ where: { id: lead.id }, data: { reativacaoEnviadaEm: null } }).catch(() => undefined);
      await prisma.whatsappEvento
        .create({ data: { tipo: "ultima-chamada-erro", telefone, acao: `erro: ${resultado.erro} (lead ${lead.id}, ${lead.nome})`, bruto: "{}" } })
        .catch(() => undefined);
      continue;
    }
    const texto = textoUltimaChamada(nome, procedimento);
    await prisma.$transaction([
      prisma.comunicacaoRegistro.create({
        data: {
          leadId: lead.id,
          clienteId: lead.clienteId,
          destinatarioNome: lead.nome,
          telefone,
          categoria: CATEGORIA_REATIVACAO_PERDIDOS,
          canal: "WhatsApp",
          mensagem: `Última chamada (automático, ${resultado.template}): ${texto}`,
          status: "Enviada",
          usuario: USUARIO,
          abertoEm: agora,
          enviadoEm: agora,
        },
      }),
      prisma.leadInteracao.create({
        data: { leadId: lead.id, tipo: "Reativação", descricao: "Última chamada automática enviada pelo WhatsApp." },
      }),
    ]);
    await guardarMensagemAutomatica(telefone, texto);
    enviados += 1;
  }
  return { enviados, motivo: "ligado" };
}
