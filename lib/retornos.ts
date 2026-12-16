/**
 * Lista unica de clientes para chamar de volta (pagina Retornos).
 *
 * Junta as duas regras que antes ficavam separadas:
 *  - procedimento COM prazo de retorno (Configuracoes > servicos): entra quando
 *    passou o prazo desde a ultima vez daquele procedimento;
 *  - procedimento CADASTRADO com o prazo em branco: NUNCA chama (o campo diz
 *    "Vazio = nao chama");
 *  - procedimento que nao esta no cadastro (nome antigo/diferente): entra quando
 *    a cliente esta ha mais de 60 dias sem nenhuma visita.
 *
 * Fica de fora quem tem horario marcado (de hoje em diante), cliente inativa,
 * quem esta "em espera" (ja recebeu, vai marcar, mais tarde, nao quer mais) e
 * quem recebeu qualquer mensagem de chamada nos ultimos 15 dias (trava unica).
 */
import { prisma } from "@/lib/prisma";
import { inicioDoDiaSaoPaulo } from "@/lib/reativacao-perdidos";
import {
  buildReactivationSecondWhatsAppMessage,
  buildReactivationWhatsAppMessage,
  buildWhatsAppUrl,
} from "@/lib/whatsapp";
import { chamadasRecentes, liberaEm, textoChamadaRecente } from "@/lib/contato-recente";

const UM_DIA_MS = 24 * 60 * 60 * 1000;

/** Sem prazo de retorno configurado: chama depois de 60 dias sem visita. */
export const DIAS_SEM_VISITA_PADRAO = 60;
/** Nao olha visitas mais antigas que isso (ou 3x o maior prazo, o que for maior). */
const JANELA_MINIMA_DIAS = 365;
/** Mensagens mais antigas que isso nao contam como 1a tentativa. */
const JANELA_TENTATIVAS_DIAS = 75;
/** Recebeu 2 mensagens e nao marcou: descansa isto (dias, desde a ultima). */
export const DIAS_DESCANSO_SEM_RESPOSTA = 90;
const MAXIMO_TENTATIVAS = 2;

/** Cliente sem procedimento registrado (so a data da ultima visita). */
export const SEM_PROCEDIMENTO = "Último atendimento";

export type ProcedimentoAtrasado = {
  nome: string;
  ultimaVez: string;
  diasAtraso: number;
};

export type ClienteRetorno = {
  clienteId: number;
  nome: string;
  whatsapp: string | null;
  telefone: string;
  procedimentos: ProcedimentoAtrasado[];
  maiorAtraso: number;
  situacao: string | null;
  tentativas: number;
  mensagem: string;
  whatsappUrl: string | null;
};

export type ClientePausado = {
  clienteId: number;
  nome: string;
  situacao: string | null;
  voltaEm: string | null;
  /** Trava de 15 dias: "Recebeu mensagem de aniversário há 5 dias". */
  aviso?: string | null;
};

type ClienteBase = {
  id: number;
  nome: string;
  whatsapp: string | null;
  telefone: string;
  status: string;
  ultimaVisita: Date | null;
  reativacaoSituacao: string | null;
  reativacaoVoltaEm: Date | null;
  reativacaoAtualizadaEm: Date | null;
};

const SELECT_CLIENTE = {
  id: true,
  nome: true,
  whatsapp: true,
  telefone: true,
  status: true,
  ultimaVisita: true,
  reativacaoSituacao: true,
  reativacaoVoltaEm: true,
  reativacaoAtualizadaEm: true,
} as const;

function diasEntre(depois: Date, antes: Date) {
  return Math.floor((depois.getTime() - antes.getTime()) / UM_DIA_MS);
}

type Candidata = {
  cliente: ClienteBase;
  procedimentos: ProcedimentoAtrasado[];
};

// Chave sem acento/maiuscula: "Criolipólise" na agenda acha "criolipolise" no cadastro.
function chaveNome(nome: string) {
  return nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

async function calcular(agora: Date) {
  const procedimentosCadastrados = await prisma.procedimentoServico.findMany({
    select: { nome: true, intervaloRetornoDias: true },
  });

  const intervaloPorProcedimento = new Map<string, number>();
  // Cadastrados com o prazo em branco: a pessoa decidiu nao chamar.
  const semLembrete = new Set<string>();
  for (const item of procedimentosCadastrados) {
    if (item.intervaloRetornoDias && item.intervaloRetornoDias > 0) {
      intervaloPorProcedimento.set(chaveNome(item.nome), item.intervaloRetornoDias);
    } else {
      semLembrete.add(chaveNome(item.nome));
    }
  }

  const maiorPrazo = Math.max(DIAS_SEM_VISITA_PADRAO, ...intervaloPorProcedimento.values());
  const janelaDias = Math.max(JANELA_MINIMA_DIAS, maiorPrazo * 3);
  const limiteBusca = new Date(agora.getTime() - janelaDias * UM_DIA_MS);
  const limiteSemVisita = new Date(agora.getTime() - DIAS_SEM_VISITA_PADRAO * UM_DIA_MS);
  const inicioHoje = inicioDoDiaSaoPaulo(agora);

  const [atendimentos, soComFicha, futuros] = await Promise.all([
    // Atendimentos concluidos dentro da janela (o mais novo primeiro).
    prisma.agendamento.findMany({
      where: { status: "Atendido", data: { gte: limiteBusca, lte: agora } },
      select: { clienteId: true, procedimento: true, data: true, cliente: { select: SELECT_CLIENTE } },
      orderBy: { data: "desc" },
    }),
    // Clientes com ultima visita registrada so na ficha (sem atendimento na
    // agenda dentro da janela), ha mais de 60 dias.
    prisma.cliente.findMany({
      where: {
        ultimaVisita: { gte: limiteBusca, lt: limiteSemVisita },
        status: { not: "Inativa" },
        agendamentos: { none: { status: "Atendido", data: { gte: limiteBusca } } },
      },
      select: { ...SELECT_CLIENTE, procedimento: true },
    }),
    // Quem ja tem horario de hoje em diante nao precisa ser chamada.
    prisma.agendamento.findMany({
      where: { data: { gte: inicioHoje }, status: { not: "Cancelado" } },
      select: { clienteId: true },
      distinct: ["clienteId"],
    }),
  ]);

  const comHorario = new Set(futuros.map((item) => item.clienteId));

  // Por cliente: ultima visita geral e ultima vez de cada procedimento.
  const porCliente = new Map<
    number,
    { cliente: ClienteBase; ultimaGeral: Date; porProcedimento: Map<string, Date> }
  >();

  for (const atendimento of atendimentos) {
    let item = porCliente.get(atendimento.clienteId);
    if (!item) {
      const ficha = atendimento.cliente.ultimaVisita;
      item = {
        cliente: atendimento.cliente,
        // Lista vem do mais novo: o primeiro e a ultima visita na agenda.
        ultimaGeral: ficha && ficha > atendimento.data ? ficha : atendimento.data,
        porProcedimento: new Map(),
      };
      porCliente.set(atendimento.clienteId, item);
    }
    const nome = (atendimento.procedimento || "").trim() || SEM_PROCEDIMENTO;
    if (!item.porProcedimento.has(nome)) item.porProcedimento.set(nome, atendimento.data);
  }

  for (const cliente of soComFicha) {
    if (porCliente.has(cliente.id) || !cliente.ultimaVisita) continue;
    const { procedimento, ...base } = cliente;
    porCliente.set(cliente.id, {
      cliente: base,
      ultimaGeral: cliente.ultimaVisita,
      porProcedimento: new Map([[(procedimento || "").trim() || SEM_PROCEDIMENTO, cliente.ultimaVisita]]),
    });
  }

  const candidatas: Candidata[] = [];

  for (const [clienteId, item] of porCliente) {
    if (comHorario.has(clienteId)) continue;
    if (item.cliente.status === "Inativa") continue;

    const diasSemVisita = diasEntre(agora, item.ultimaGeral);
    const procedimentos: ProcedimentoAtrasado[] = [];

    for (const [nome, ultimaVez] of item.porProcedimento) {
      const prazo = intervaloPorProcedimento.get(chaveNome(nome));
      if (!prazo && semLembrete.has(chaveNome(nome))) continue;
      const diasAtraso = prazo
        ? diasEntre(agora, ultimaVez) - prazo
        : diasSemVisita - DIAS_SEM_VISITA_PADRAO;
      if (diasAtraso < 0) continue;
      procedimentos.push({ nome, ultimaVez: ultimaVez.toISOString(), diasAtraso });
    }

    if (procedimentos.length === 0) continue;
    procedimentos.sort((a, b) => b.diasAtraso - a.diasAtraso);
    candidatas.push({ cliente: item.cliente, procedimentos });
  }

  // Trava unica: quem recebeu qualquer mensagem de chamada nos ultimos 15 dias.
  const recentes = await chamadasRecentes(
    candidatas.map((item) => item.cliente.id),
    { agora },
  );

  const itens: Candidata[] = [];
  const pausados: ClientePausado[] = [];

  for (const candidata of candidatas) {
    const { cliente } = candidata;
    const pausada =
      cliente.reativacaoSituacao === "Não quer mais" ||
      (cliente.reativacaoVoltaEm !== null && cliente.reativacaoVoltaEm > agora);

    if (pausada) {
      pausados.push({
        clienteId: cliente.id,
        nome: cliente.nome,
        situacao: cliente.reativacaoSituacao,
        voltaEm: cliente.reativacaoVoltaEm ? cliente.reativacaoVoltaEm.toISOString() : null,
      });
      continue;
    }

    const recente = recentes.get(cliente.id);
    // "Trazer de volta" depois da mensagem libera na hora (decisao da equipe).
    const liberadaNaMao =
      recente !== undefined &&
      cliente.reativacaoSituacao === null &&
      cliente.reativacaoAtualizadaEm !== null &&
      cliente.reativacaoAtualizadaEm > recente.em;

    if (recente && !liberadaNaMao) {
      pausados.push({
        clienteId: cliente.id,
        nome: cliente.nome,
        situacao: "Recebeu mensagem",
        voltaEm: liberaEm(recente).toISOString(),
        aviso: textoChamadaRecente(recente, agora),
      });
      continue;
    }

    itens.push(candidata);
  }

  // Mensagens de retorno ja enviadas neste ciclo (depois do ultimo atendimento
  // e nos ultimos 75 dias). 1 = proxima e a 2a, com outro texto. 2 sem marcar
  // = descansa 90 dias desde a ultima (nao insiste) e depois volta do zero.
  const registros = itens.length
    ? await prisma.comunicacaoRegistro.findMany({
        where: {
          clienteId: { in: itens.map((item) => item.cliente.id) },
          categoria: "Reativação",
          OR: [{ status: "Enviada" }, { enviadoEm: { not: null } }],
          createdAt: { gte: new Date(agora.getTime() - JANELA_TENTATIVAS_DIAS * UM_DIA_MS) },
        },
        select: { clienteId: true, createdAt: true },
      })
    : [];

  const tentativasPorCliente = new Map<number, number>();
  const ativos: Candidata[] = [];
  for (const candidata of itens) {
    const { cliente, procedimentos } = candidata;
    const ultimoAtendimento = Math.max(...procedimentos.map((item) => new Date(item.ultimaVez).getTime()));
    const enviadasCiclo = registros.filter(
      (registro) => registro.clienteId === cliente.id && registro.createdAt.getTime() > ultimoAtendimento,
    );
    // Tambem conta quem foi marcada como "ja recebeu" ou "vai marcar" neste
    // ciclo (mesmo se a mensagem saiu fora do sistema).
    const marcadaNesteCiclo =
      (cliente.reativacaoSituacao === "Contatada" || cliente.reativacaoSituacao === "Vai marcar") &&
      cliente.reativacaoAtualizadaEm !== null &&
      cliente.reativacaoAtualizadaEm.getTime() > ultimoAtendimento &&
      cliente.reativacaoAtualizadaEm.getTime() > agora.getTime() - JANELA_TENTATIVAS_DIAS * UM_DIA_MS;
    const tentativas = Math.max(enviadasCiclo.length, marcadaNesteCiclo ? 1 : 0);

    if (tentativas >= MAXIMO_TENTATIVAS) {
      const ultimaEnviada = Math.max(...enviadasCiclo.map((registro) => registro.createdAt.getTime()));
      const voltaEm = new Date(ultimaEnviada + DIAS_DESCANSO_SEM_RESPOSTA * UM_DIA_MS);
      // "Trazer de volta" depois da ultima mensagem libera na hora.
      const trazidaDeVolta =
        cliente.reativacaoSituacao === null &&
        cliente.reativacaoAtualizadaEm !== null &&
        cliente.reativacaoAtualizadaEm.getTime() > ultimaEnviada;
      if (voltaEm > agora && !trazidaDeVolta) {
        pausados.push({
          clienteId: cliente.id,
          nome: cliente.nome,
          situacao: "Sem resposta",
          voltaEm: voltaEm.toISOString(),
          aviso: "Recebeu 2 mensagens e não marcou: descansa 3 meses",
        });
        continue;
      }
    }
    tentativasPorCliente.set(cliente.id, tentativas);
    ativos.push(candidata);
  }

  ativos.sort((a, b) => b.procedimentos[0].diasAtraso - a.procedimentos[0].diasAtraso);
  pausados.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));

  return { itens: ativos, pausados, intervaloPorProcedimento, tentativasPorCliente };
}

/** So o numero de clientes para chamar (cartao do Painel). */
export async function contarRetornos(agora: Date = new Date()) {
  const { itens } = await calcular(agora);
  return itens.length;
}

/** Lista completa, com a mensagem pronta de cada cliente. */
export async function listarRetornos(agora: Date = new Date()) {
  const { itens, pausados, intervaloPorProcedimento, tentativasPorCliente } = await calcular(agora);

  const lista: ClienteRetorno[] = itens.map(({ cliente, procedimentos }) => {
    const principal = procedimentos[0];
    const procedimentoMensagem = principal.nome === SEM_PROCEDIMENTO ? null : principal.nome;
    const tentativas = tentativasPorCliente.get(cliente.id) ?? 0;

    const mensagem =
      tentativas >= 1
        ? buildReactivationSecondWhatsAppMessage({
            clientName: cliente.nome,
            procedure: procedimentoMensagem,
          })
        : buildReactivationWhatsAppMessage({
            clientName: cliente.nome,
            procedure: procedimentoMensagem,
            lastVisit: principal.ultimaVez,
            // Prazo cadastrado no procedimento (ex.: limpeza 45 dias).
            intervaloDias: intervaloPorProcedimento.get(chaveNome(principal.nome)) ?? null,
          });
    const numero = (cliente.whatsapp || cliente.telefone || "").trim();

    return {
      clienteId: cliente.id,
      nome: cliente.nome,
      whatsapp: cliente.whatsapp,
      telefone: cliente.telefone,
      procedimentos,
      maiorAtraso: principal.diasAtraso,
      situacao: cliente.reativacaoSituacao ?? null,
      tentativas,
      mensagem,
      whatsappUrl: numero ? buildWhatsAppUrl(numero, mensagem) : null,
    };
  });

  return { itens: lista, pausados };
}
