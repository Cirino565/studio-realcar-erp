"use server";

import { randomUUID } from "node:crypto";

import { enviarAgendamentoConfirmado } from "@/lib/agendamento-confirmado";
import { isAdminUser, requirePermission } from "@/lib/auth";
import { obterAreaPadraoAgendamento } from "@/lib/area-cliente";
import { prisma } from "@/lib/prisma";
import {
  lerProcedimentosExtras,
  serializarProcedimentosExtras,
  somaDuracaoExtras,
  type ProcedimentoExtraAgenda,
} from "@/lib/procedimentos-extras";
import { concluirRemarcacaoNoTx } from "@/lib/remarcacao";
import { aplicarIndicacaoNoTx } from "@/lib/indicacao";
import { sincronizarSinalNoTx } from "@/lib/sinal";
import { feriadoDoDia } from "@/lib/feriados";
import {
  horaNoPeriodo,
  somarDiasISO,
  type DiaHorariosLivres,
  type OcupadoDoDia,
  type PeriodoHorario,
  almocoCabe,
  lerAlmoco,
  nomeCurto,
} from "@/lib/horarios-livres";
import {
  criarVendaNoTx,
  type VendaKitInput,
  type VendaProdutoInput,
} from "@/lib/vendas";
import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { avisarMudancaAgendamento, avisarNovoAgendamento } from "@/lib/aviso-agendamento";

type ClienteNovoAgendamento = {
  nome: string;
  whatsapp?: string;
  telefone?: string;
  origem?: string;
  // Quem indicou (quando a origem e Indicacao).
  indicadaPorId?: number | null;
  procedimentoInteresse?: string;
  observacoes?: string;
};

export type RecorrenciaAgendaInput = {
  tipo?: "nenhuma" | "semanal" | "quinzenal" | "mensal" | "personalizada";
  intervalo?: number;
  unidade?: "dias" | "semanas" | "meses";
  ocorrencias?: number;
};

export type NaturezaAtendimentoAgenda = "PROCEDIMENTO" | "RETORNO";

type NovoAgendamento = {
  // Pre-reserva (cliente ainda vai confirmar). Nao informado = nao mexe.
  preReserva?: boolean;
  clienteId?: number;
  novoCliente?: ClienteNovoAgendamento;
  profissionalId?: number;
  procedimento: string;
  // Outros procedimentos no mesmo horario. "valor" e "duracao" abaixo ja sao o
  // TOTAL da visita (principal + extras).
  procedimentosExtras?: ProcedimentoExtraAgenda[];
  data: string;
  duracao?: number;
  valor?: number;
  status?: string;
  observacoes?: string;
  sinalPago?: boolean;
  // true = a cliente nao recebe nenhuma mensagem automatica deste horario.
  semMensagemAutomatica?: boolean;
  // Valor do sinal (vai para o Financeiro) e forma de pagamento usada.
  valorSinal?: number;
  formaPagamentoSinalId?: number | null;
  naturezaAtendimento?: NaturezaAtendimentoAgenda;
  agendamentoOrigemId?: number;
  areaEstetica?: boolean;
  areaCilios?: boolean;
  recorrencia?: RecorrenciaAgendaInput;
  permitirEncaixeSemIntervalo?: boolean;
  excecaoHorarioFuncionamento?: boolean;
  // Remarcacao: agendamento desmarcado que esta ganhando esta nova data, e se o
  // sinal guardado dele vai junto.
  remarcacaoDeId?: number;
  usarSinalGuardado?: boolean;
};

export type ResultadoSalvarAgenda =
  | {
      ok: true;
      // Aviso não bloqueante - ex.: "domingo foi ignorado por já estar
      // fechado". A operação foi concluída mesmo assim.
      aviso?: string;
    }
  | {
      ok: false;
      codigo: "CONFLITO_AGENDAMENTO" | "CONFLITO_BLOQUEIO";
      titulo: string;
      mensagem: string;
      campo: "hora";
    };

type ErroEsperadoAgendamento = Extract<
  ResultadoSalvarAgenda,
  { ok: false }
>;

type ParametrosConflitoAgenda = {
  profissionalId?: number;
  data: Date;
  duracao: number;
  ignoreId?: number;
  ignoreBloqueioId?: number;
  permitirEncaixeSemIntervalo?: boolean;
};

function normalizarNaturezaAtendimento(
  value?: NaturezaAtendimentoAgenda,
): NaturezaAtendimentoAgenda {
  return value === "RETORNO" ? "RETORNO" : "PROCEDIMENTO";
}

function normalizarStatusAgendaOperacional(value?: string | null) {
  return (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

function tipoSaidaDoAgendamento(status?: string | null) {
  const normalizado = normalizarStatusAgendaOperacional(status);

  if (normalizado.includes("cancel")) {
    return "cancelado" as const;
  }

  if (
    normalizado.includes("falt") ||
    normalizado.includes("nao comparec") ||
    normalizado.includes("ausent")
  ) {
    return "falta" as const;
  }

  return null;
}

function dataFollowUpAgendaEmDias(dias: number) {
  const formatador = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });

  const hoje = formatador.format(new Date());
  const base = new Date(`${hoje}T12:00:00-03:00`);
  const alvo = new Date(base.getTime() + dias * 24 * 60 * 60 * 1000);

  return alvo;
}

function formatarDataHoraLeadAgenda(data: Date) {
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Sao_Paulo",
  }).format(data);
}

export type NovoBloqueioAgenda = {
  profissionalId: number;
  data: string;
  duracao?: number;
  motivo: string;
  observacoes?: string;
  recorrencia?: RecorrenciaAgendaInput;
};

const profissionaisPadrao = [
  {
    nome: "Vivian",
    area: "Estética facial e corporal",
    cor: "violet",
    ordem: 1,
  },
  {
    nome: "Gabriely",
    area: "Cílios e sobrancelhas",
    cor: "rose",
    ordem: 2,
  },
];

const servicosPadrao = [
  {
    nome: "Avaliação",
    categoria: "Atendimento inicial",
    duracaoPadrao: 30,
    valorPadrao: 0,
    ordem: 1,
  },
  {
    nome: "Limpeza de pele",
    categoria: "Estética facial",
    duracaoPadrao: 120,
    valorPadrao: 0,
    ordem: 2,
  },
  {
    nome: "Microagulhamento",
    categoria: "Estética facial",
    duracaoPadrao: 90,
    valorPadrao: 0,
    ordem: 3,
  },
  {
    nome: "Peeling",
    categoria: "Estética facial",
    duracaoPadrao: 60,
    valorPadrao: 0,
    ordem: 4,
  },
  {
    nome: "Drenagem linfática",
    categoria: "Corporal",
    duracaoPadrao: 60,
    valorPadrao: 0,
    ordem: 5,
  },
  {
    nome: "Cílios fio a fio",
    categoria: "Cílios e sobrancelhas",
    duracaoPadrao: 120,
    valorPadrao: 0,
    ordem: 6,
  },
  {
    nome: "Manutenção de cílios",
    categoria: "Cílios e sobrancelhas",
    duracaoPadrao: 60,
    valorPadrao: 0,
    ordem: 7,
  },
  {
    nome: "Design de sobrancelhas",
    categoria: "Cílios e sobrancelhas",
    duracaoPadrao: 45,
    valorPadrao: 0,
    ordem: 8,
  },
];

export async function criarProfissionaisPadrao() {
  await requirePermission("agenda.gerenciar");

  for (const profissional of profissionaisPadrao) {
    await prisma.profissional.upsert({
      where: {
        nome: profissional.nome,
      },
      update: {
        area: profissional.area,
        cor: profissional.cor,
        ordem: profissional.ordem,
        status: "Ativa",
      },
      create: {
        ...profissional,
        status: "Ativa",
      },
    });
  }

  revalidatePath("/agenda");
}

export async function criarServicosPadrao() {
  await requirePermission("agenda.gerenciar");

  for (const servico of servicosPadrao) {
    await prisma.procedimentoServico.upsert({
      where: {
        nome: servico.nome,
      },
      update: {
        categoria: servico.categoria,
        duracaoPadrao: servico.duracaoPadrao,
        valorPadrao: servico.valorPadrao,
        ordem: servico.ordem,
        status: "Ativo",
      },
      create: {
        ...servico,
        status: "Ativo",
      },
    });
  }

  revalidatePath("/agenda");
  revalidatePath("/configuracoes");
}

/**
 * Cliente com lead em andamento que nao tem horario valido (desmarcou,
 * faltou, ainda nao tinha marcado, ou ja veio - ex.: avaliacao sem venda - e
 * marcou o procedimento depois): o novo horario passa a ser o do lead e o
 * lead vai sozinho para "Agendado".
 */
async function religarLeadAoNovoHorarioNoTx(
  tx: Prisma.TransactionClient,
  clienteId: number,
  filtroNovo: Prisma.AgendamentoWhereInput,
) {
  const leads = await tx.lead.findMany({
    where: { clienteId, etapa: { notIn: ["Convertido", "Perdido"] } },
    select: { id: true, agendamento: { select: { status: true } } },
    orderBy: { updatedAt: "desc" },
  });
  const lead = leads.find(
    (item) =>
      !item.agendamento || ["Cancelado", "Faltou", "Atendido"].includes(item.agendamento.status),
  );
  if (!lead) return;

  const novo = await tx.agendamento.findFirst({
    where: { ...filtroNovo, clienteId, lead: { is: null } },
    orderBy: [{ data: "asc" }, { id: "desc" }],
    select: { id: true, data: true, naturezaAtendimento: true },
  });
  if (!novo) return;
  // Retorno sem custo depois de um atendimento nao e venda nova: o lead fica
  // onde esta.
  if (lead.agendamento?.status === "Atendido" && novo.naturezaAtendimento === "RETORNO") return;

  await tx.lead.update({
    where: { id: lead.id },
    data: { agendamentoId: novo.id, etapa: "Agendado", proximoContatoEm: null },
  });
  await tx.leadInteracao.create({
    data: {
      leadId: lead.id,
      tipo: "Reagendamento",
      descricao: `Novo horário marcado para ${formatarDataHoraLeadAgenda(novo.data)}. Lead movido automaticamente para Agendado.`,
    },
  });
}

async function resolverCliente(dados: NovoAgendamento) {
  if (dados.clienteId) {
    return dados.clienteId;
  }

  if (!dados.novoCliente?.nome?.trim()) {
    throw new Error("Informe um cliente cadastrado ou cadastre um novo cliente.");
  }

  const cliente = await prisma.cliente.create({
    data: {
      nome: dados.novoCliente.nome.trim(),
      telefone:
        dados.novoCliente.telefone?.trim() ||
        dados.novoCliente.whatsapp?.trim() ||
        "Não informado",
      whatsapp: dados.novoCliente.whatsapp?.trim() || null,
      origem: dados.novoCliente.origem || null,
      procedimentoInteresse:
        dados.novoCliente.procedimentoInteresse || dados.procedimento,
      observacoes: dados.novoCliente.observacoes || null,
    },
  });
  await aplicarIndicacaoNoTx(prisma, cliente.id, dados.novoCliente.indicadaPorId);

  return cliente.id;
}

function addMinutes(date: Date, minutes: number) {
  const next = new Date(date);
  next.setMinutes(next.getMinutes() + minutes);
  return next;
}

type RecorrenciaNormalizada = {
  tipo: "nenhuma" | "semanal" | "quinzenal" | "mensal" | "personalizada";
  intervalo: number;
  unidade: "dias" | "semanas" | "meses";
  ocorrencias: number;
};

function normalizarRecorrencia(
  recorrencia?: RecorrenciaAgendaInput,
): RecorrenciaNormalizada {
  const tipo = recorrencia?.tipo || "nenhuma";

  if (tipo === "nenhuma") {
    return {
      tipo,
      intervalo: 1,
      unidade: "semanas",
      ocorrencias: 1,
    };
  }

  const ocorrencias = Math.min(52, Math.max(2, recorrencia?.ocorrencias || 4));

  if (tipo === "semanal") {
    return { tipo, intervalo: 1, unidade: "semanas", ocorrencias };
  }

  if (tipo === "quinzenal") {
    return { tipo, intervalo: 2, unidade: "semanas", ocorrencias };
  }

  if (tipo === "mensal") {
    return { tipo, intervalo: 1, unidade: "meses", ocorrencias };
  }

  return {
    tipo,
    intervalo: Math.min(90, Math.max(1, recorrencia?.intervalo || 1)),
    unidade: recorrencia?.unidade || "semanas",
    ocorrencias,
  };
}

function addDaysFixed(date: Date, days: number) {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

function addMonthsSaoPaulo(date: Date, monthsToAdd: number) {
  const [year, month, day] = formatDateSaoPaulo(date).split("-").map(Number);
  const totalMonths = year * 12 + (month - 1) + monthsToAdd;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonthIndex = ((totalMonths % 12) + 12) % 12;
  const lastDay = new Date(
    Date.UTC(targetYear, targetMonthIndex + 1, 0),
  ).getUTCDate();
  const targetDay = Math.min(day, lastDay);
  const targetDate = `${targetYear}-${String(targetMonthIndex + 1).padStart(2, "0")}-${String(targetDay).padStart(2, "0")}`;

  return parseLocalDateTime(`${targetDate}T${formatHourMinute(date)}`);
}

function gerarDatasRecorrencia(
  dataBase: Date,
  recorrencia?: RecorrenciaAgendaInput,
) {
  const regra = normalizarRecorrencia(recorrencia);

  return {
    regra,
    datas: Array.from({ length: regra.ocorrencias }, (_, index) => {
      if (index === 0) return new Date(dataBase);

      if (regra.unidade === "meses") {
        return addMonthsSaoPaulo(dataBase, regra.intervalo * index);
      }

      const diasPorUnidade = regra.unidade === "semanas" ? 7 : 1;
      return addDaysFixed(dataBase, regra.intervalo * diasPorUnidade * index);
    }),
  };
}

function parseLocalDateTime(value: string) {
  const [datePart, rawTimePart = "00:00"] = value.split("T");
  const timePart = rawTimePart
    .replace(/Z$/i, "")
    .slice(0, 5);

  return new Date(`${datePart}T${timePart}:00-03:00`);
}

function formatDateSaoPaulo(value: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: "America/Sao_Paulo",
  }).formatToParts(value);

  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;

  if (!year || !month || !day) {
    throw new Error("Não foi possível interpretar a data do agendamento.");
  }

  return `${year}-${month}-${day}`;
}

function formatHourMinute(value: Date) {
  return new Intl.DateTimeFormat("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Sao_Paulo",
  }).format(value);
}

function conflitaComIntervaloEntreAtendimentos(
  inicioNovo: Date,
  fimNovo: Date,
  inicioExistente: Date,
  fimExistente: Date,
  intervaloMinutos: number,
) {
  const existeSobreposicaoReal =
    inicioExistente < fimNovo && fimExistente > inicioNovo;

  if (existeSobreposicaoReal) {
    return false;
  }

  const inicioProtegido = addMinutes(
    inicioExistente,
    -intervaloMinutos,
  );
  const fimProtegido = addMinutes(
    fimExistente,
    intervaloMinutos,
  );

  return inicioProtegido < fimNovo && fimProtegido > inicioNovo;
}

function motivoIntervaloEntreAtendimentos({
  inicioNovo,
  fimNovo,
  inicioExistente,
  fimExistente,
  clienteNome,
  intervaloMinutos,
}: {
  inicioNovo: Date;
  fimNovo: Date;
  inicioExistente: Date;
  fimExistente: Date;
  clienteNome: string;
  intervaloMinutos: number;
}) {
  if (inicioNovo >= fimExistente) {
    const livreApos = addMinutes(
      fimExistente,
      intervaloMinutos,
    );

    return `Intervalo de ${intervaloMinutos} min após ${clienteNome} · livre às ${formatHourMinute(livreApos)}`;
  }

  if (fimNovo <= inicioExistente) {
    const limiteAntes = addMinutes(
      inicioExistente,
      -intervaloMinutos,
    );

    return `Intervalo de ${intervaloMinutos} min antes de ${clienteNome} · novo atendimento deve terminar até ${formatHourMinute(limiteAntes)}`;
  }

  return `Intervalo de ${intervaloMinutos} min em torno do atendimento de ${clienteNome}`;
}

async function obterConflitoAgenda({
  profissionalId,
  data,
  duracao,
  ignoreId,
  ignoreBloqueioId,
  permitirEncaixeSemIntervalo = false,
}: ParametrosConflitoAgenda): Promise<ErroEsperadoAgendamento | null> {
  if (!profissionalId) return null;

  const inicioNovo = data;
  const fimNovo = addMinutes(inicioNovo, duracao);
  const dataSaoPaulo = formatDateSaoPaulo(data);
  const dataTexto = dataSaoPaulo.split("-").reverse().join("/");
  const inicioNovoTexto = formatHourMinute(inicioNovo);
  const fimNovoTexto = formatHourMinute(fimNovo);
  const inicioDia = parseLocalDateTime(`${dataSaoPaulo}T00:00`);
  const fimDia = addMinutes(inicioDia, 24 * 60);

  const configuracaoIntervalo = await prisma.configuracaoClinica.findFirst({
    select: {
      intervaloEntreAtendimentos: true,
    },
  });

  const intervaloEntreAtendimentos = Math.max(
    0,
    configuracaoIntervalo?.intervaloEntreAtendimentos ?? 30,
  );

  const [agendamentosDoDia, bloqueiosDoDia] = await Promise.all([
    prisma.agendamento.findMany({
      where: {
        profissionalId,
        data: {
          gte: inicioDia,
          lt: fimDia,
        },
        status: {
          notIn: ["Cancelado"],
        },
        ...(ignoreId ? { id: { not: ignoreId } } : {}),
      },
      select: {
        id: true,
        data: true,
        duracao: true,
        cliente: {
          select: {
            nome: true,
          },
        },
      },
      orderBy: {
        data: "asc",
      },
    }),
    prisma.bloqueioAgenda.findMany({
      where: {
        profissionalId,
        data: {
          gte: inicioDia,
          lt: fimDia,
        },
        status: "Ativo",
        ...(ignoreBloqueioId ? { id: { not: ignoreBloqueioId } } : {}),
      },
      select: {
        id: true,
        data: true,
        duracao: true,
        motivo: true,
      },
    }),
  ]);

  const conflitoAgendamento = agendamentosDoDia.find((agendamento) => {
    const inicioExistente = new Date(agendamento.data);
    const fimExistente = addMinutes(inicioExistente, agendamento.duracao);
    return inicioExistente < fimNovo && fimExistente > inicioNovo;
  });

  if (conflitoAgendamento) {
    const inicio = formatHourMinute(conflitoAgendamento.data);
    const fim = formatHourMinute(
      addMinutes(conflitoAgendamento.data, conflitoAgendamento.duracao),
    );

    return {
      ok: false,
      codigo: "CONFLITO_AGENDAMENTO",
      titulo: "Horário indisponível",
      mensagem: `Não foi possível salvar. Em ${dataTexto}, o intervalo escolhido (${inicioNovoTexto} às ${fimNovoTexto}) se sobrepõe ao atendimento de ${conflitoAgendamento.cliente.nome}, marcado das ${inicio} às ${fim}. Escolha outro horário ou ajuste a duração.`,
      campo: "hora",
    };
  }

  const conflitoBloqueio = bloqueiosDoDia.find((bloqueio) => {
    const inicioExistente = new Date(bloqueio.data);
    const fimExistente = addMinutes(inicioExistente, bloqueio.duracao);
    return inicioExistente < fimNovo && fimExistente > inicioNovo;
  });

  if (conflitoBloqueio) {
    const inicio = formatHourMinute(conflitoBloqueio.data);
    const fim = formatHourMinute(
      addMinutes(conflitoBloqueio.data, conflitoBloqueio.duracao),
    );

    return {
      ok: false,
      codigo: "CONFLITO_BLOQUEIO",
      titulo: "Horário bloqueado",
      mensagem: `Não foi possível salvar. Em ${dataTexto}, o intervalo escolhido (${inicioNovoTexto} às ${fimNovoTexto}) se sobrepõe ao bloqueio “${conflitoBloqueio.motivo}”, das ${inicio} às ${fim}. Escolha outro horário ou edite o bloqueio existente.`,
      campo: "hora",
    };
  }

  if (!permitirEncaixeSemIntervalo) {
    const conflitoIntervaloBloqueio = bloqueiosDoDia.find((bloqueio) => {
      const inicioExistente = new Date(bloqueio.data);
      const fimExistente = addMinutes(inicioExistente, bloqueio.duracao);

      return conflitaComIntervaloEntreAtendimentos(
        inicioNovo,
        fimNovo,
        inicioExistente,
        fimExistente,
        intervaloEntreAtendimentos,
      );
    });

    if (conflitoIntervaloBloqueio) {
      const inicioExistente = new Date(conflitoIntervaloBloqueio.data);
      const fimExistente = addMinutes(
        inicioExistente,
        conflitoIntervaloBloqueio.duracao,
      );
      const inicio = formatHourMinute(inicioExistente);
      const fim = formatHourMinute(fimExistente);

      return {
        ok: false,
        codigo: "CONFLITO_BLOQUEIO",
        titulo: "Intervalo de segurança da agenda",
        mensagem: `A agenda reserva ${intervaloEntreAtendimentos} minutos de intervalo. Em ${dataTexto}, o horário escolhido (${inicioNovoTexto} às ${fimNovoTexto}) fica muito próximo do bloqueio "${conflitoIntervaloBloqueio.motivo}", marcado das ${inicio} às ${fim}. Escolha outro horário ou ative "Permitir encaixe sem intervalo".`,
        campo: "hora",
      };
    }

    const conflitoIntervalo = agendamentosDoDia.find((agendamento) => {
      const inicioExistente = new Date(agendamento.data);
      const fimExistente = addMinutes(inicioExistente, agendamento.duracao);

      return conflitaComIntervaloEntreAtendimentos(
        inicioNovo,
        fimNovo,
        inicioExistente,
        fimExistente,
        intervaloEntreAtendimentos,
      );
    });

    if (conflitoIntervalo) {
      const inicioExistente = new Date(conflitoIntervalo.data);
      const fimExistente = addMinutes(
        inicioExistente,
        conflitoIntervalo.duracao,
      );
      const inicio = formatHourMinute(inicioExistente);
      const fim = formatHourMinute(fimExistente);

      return {
        ok: false,
        codigo: "CONFLITO_AGENDAMENTO",
        titulo: "Intervalo entre atendimentos",
        mensagem: `A agenda reserva ${intervaloEntreAtendimentos} minutos entre clientes. Em ${dataTexto}, o horário escolhido (${inicioNovoTexto} às ${fimNovoTexto}) fica muito próximo do atendimento de ${conflitoIntervalo.cliente.nome}, marcado das ${inicio} às ${fim}. Escolha outro horário ou ative “Permitir encaixe sem intervalo”.`,
        campo: "hora",
      };
    }
  }

  return null;
}

async function validarConflitoAgenda(
  parametros: ParametrosConflitoAgenda,
) {
  const conflito = await obterConflitoAgenda(parametros);

  if (conflito) {
    throw new Error(conflito.mensagem);
  }
}

async function validarDatasNoHorarioFuncionamento(datas: Date[]) {
  const configuracaoClinica = await prisma.configuracaoClinica.findFirst({
    select: {
      horarioAtendimento: true,
      intervaloAgenda: true,
    },
  });

  const configuracaoHorario = parseHorarioFuncionamento(
    configuracaoClinica?.horarioAtendimento,
    configuracaoClinica?.intervaloAgenda || 30,
  );

  for (const data of datas) {
    const dataTexto = formatDateSaoPaulo(data);
    const diaSemana = getDiaSemana(dataTexto);
    const funcionamento =
      diaSemana === 0
        ? configuracaoHorario.domingo
        : diaSemana === 6
          ? configuracaoHorario.sabado
          : configuracaoHorario.semana;

    if (!funcionamento) {
      throw new Error(
        `A recorrência inclui ${dataTexto}, dia em que a clínica está fechada. Ajuste a repetição antes de salvar.`,
      );
    }

    const inicio = minutosDoHorario(formatHourMinute(data));
    const abertura = minutosDoHorario(funcionamento.abertura);
    const ultimoInicio = minutosDoHorario(funcionamento.fechamento);

    if (inicio < abertura || inicio > ultimoInicio) {
      throw new Error(
        `O horário de ${dataTexto} fica fora da faixa permitida para iniciar atendimentos (${funcionamento.abertura} às ${funcionamento.fechamento}). Ajuste a série antes de salvar.`,
      );
    }
  }
}

// Usada só para BLOQUEIO (não para agendamento real): em vez de rejeitar a
// série inteira quando ela cai num dia em que a clínica já está fechada,
// simplesmente ignora esse dia - bloquear um dia que já está fechado não
// muda nada. Continua rejeitando quando o HORÁRIO em si está fora do
// expediente (isso normalmente indica erro de digitação, não um dia de
// folga esperado).
async function filtrarDatasBloqueioValidas(datas: Date[]) {
  const configuracaoClinica = await prisma.configuracaoClinica.findFirst({
    select: {
      horarioAtendimento: true,
      intervaloAgenda: true,
    },
  });

  const configuracaoHorario = parseHorarioFuncionamento(
    configuracaoClinica?.horarioAtendimento,
    configuracaoClinica?.intervaloAgenda || 30,
  );

  const datasValidas: Date[] = [];
  const diasFechadosIgnorados: string[] = [];

  for (const data of datas) {
    const dataTexto = formatDateSaoPaulo(data);
    const diaSemana = getDiaSemana(dataTexto);
    const funcionamento =
      diaSemana === 0
        ? configuracaoHorario.domingo
        : diaSemana === 6
          ? configuracaoHorario.sabado
          : configuracaoHorario.semana;

    if (!funcionamento) {
      diasFechadosIgnorados.push(dataTexto);
      continue;
    }

    const inicio = minutosDoHorario(formatHourMinute(data));
    const abertura = minutosDoHorario(funcionamento.abertura);
    const ultimoInicio = minutosDoHorario(funcionamento.fechamento);

    if (inicio < abertura || inicio > ultimoInicio) {
      throw new Error(
        `O horário de ${dataTexto} fica fora da faixa permitida para iniciar bloqueios (${funcionamento.abertura} às ${funcionamento.fechamento}). Ajuste o horário antes de salvar.`,
      );
    }

    datasValidas.push(data);
  }

  return { datasValidas, diasFechadosIgnorados };
}

function formatarListaDias(dias: string[]) {
  if (dias.length === 1) return dias[0];
  if (dias.length === 2) return `${dias[0]} e ${dias[1]}`;
  return `${dias.slice(0, -1).join(", ")} e ${dias[dias.length - 1]}`;
}

export async function criarAgendamento(
  dados: NovoAgendamento,
): Promise<ResultadoSalvarAgenda> {
  const usuarioAtual = await requirePermission("agenda.gerenciar");
  const areaPadrao = obterAreaPadraoAgendamento(
    usuarioAtual.nome,
    isAdminUser(usuarioAtual),
  );
  const areaEstetica = Boolean(dados.areaEstetica) || areaPadrao === "estetica";
  const areaCilios = Boolean(dados.areaCilios) || areaPadrao === "cilios";

  const naturezaAtendimento = normalizarNaturezaAtendimento(
    dados.naturezaAtendimento,
  );

  if (naturezaAtendimento === "RETORNO" && !dados.clienteId) {
    throw new Error("O retorno deve ser vinculado a um cliente já cadastrado.");
  }

  const dataBase = parseLocalDateTime(dados.data);
  const duracao = dados.duracao || 60;
  const recorrenciaAplicada =
    naturezaAtendimento === "RETORNO"
      ? ({ tipo: "nenhuma" } as const)
      : dados.recorrencia;
  const { regra, datas } = gerarDatasRecorrencia(
    dataBase,
    recorrenciaAplicada,
  );
  const valorAgendamento =
    naturezaAtendimento === "RETORNO"
      ? 0
      : Math.max(0, Number(dados.valor) || 0);
  const extrasTexto =
    naturezaAtendimento === "RETORNO"
      ? null
      : serializarProcedimentosExtras(dados.procedimentosExtras);

  if (!dados.excecaoHorarioFuncionamento) {
    await validarDatasNoHorarioFuncionamento(datas);
  }

  for (const data of datas) {
    const conflito = await obterConflitoAgenda({
      profissionalId: dados.profissionalId,
      data,
      duracao,
      permitirEncaixeSemIntervalo: Boolean(
        dados.permitirEncaixeSemIntervalo,
      ),
    });

    if (conflito) {
      return conflito;
    }
  }

  const serieId = datas.length > 1 ? randomUUID() : null;
  let clienteDoAviso: number | null = null;
  let primeiroAgendamentoId: number | null = null;

  await prisma.$transaction(async (tx) => {
    let clienteId = dados.clienteId;

    if (!clienteId) {
      if (!dados.novoCliente?.nome?.trim()) {
        throw new Error(
          "Informe um cliente cadastrado ou cadastre um novo cliente.",
        );
      }

      const cliente = await tx.cliente.create({
        data: {
          nome: dados.novoCliente.nome.trim(),
          telefone:
            dados.novoCliente.telefone?.trim() ||
            dados.novoCliente.whatsapp?.trim() ||
            "Não informado",
          whatsapp: dados.novoCliente.whatsapp?.trim() || null,
          origem: dados.novoCliente.origem || null,
          procedimentoInteresse:
            dados.novoCliente.procedimentoInteresse || dados.procedimento,
          observacoes: dados.novoCliente.observacoes || null,
          areaEstetica,
          areaCilios,
        },
      });

      clienteId = cliente.id;
      await aplicarIndicacaoNoTx(tx, cliente.id, dados.novoCliente.indicadaPorId);
    } else if (areaEstetica || areaCilios) {
      await tx.cliente.update({
        where: { id: clienteId },
        data: {
          areaEstetica: areaEstetica ? true : undefined,
          areaCilios: areaCilios ? true : undefined,
        },
      });
    }

    let agendamentoOrigemId: number | null = null;

    if (naturezaAtendimento === "RETORNO" && dados.agendamentoOrigemId) {
      const agendamentoOrigem = await tx.agendamento.findUnique({
        where: { id: dados.agendamentoOrigemId },
        select: { id: true, clienteId: true },
      });

      if (!agendamentoOrigem) {
        throw new Error("O atendimento de origem do retorno não foi encontrado.");
      }

      if (agendamentoOrigem.clienteId !== clienteId) {
        throw new Error(
          "O retorno deve pertencer ao mesmo cliente do atendimento de origem.",
        );
      }

      agendamentoOrigemId = agendamentoOrigem.id;
    }

    await tx.agendamento.createMany({
      data: datas.map((data, index) => ({
        clienteId: clienteId!,
        profissionalId: dados.profissionalId || null,
        procedimento: dados.procedimento,
        procedimentosExtras: extrasTexto,
        data,
        duracao,
        valor: valorAgendamento,
        status: dados.status || "Agendado",
        observacoes: dados.observacoes || null,
        sinalPago:
          naturezaAtendimento === "RETORNO"
            ? false
            : Boolean(dados.sinalPago),
        naturezaAtendimento,
        agendamentoOrigemId,
        semMensagemAutomatica: Boolean(dados.semMensagemAutomatica),
        preReserva: dados.preReserva ? "PENDENTE" : null,
        criadoPor: usuarioAtual.nome || usuarioAtual.email || null,
        serieId,
        recorrenciaTipo: serieId ? regra.tipo : null,
        recorrenciaIntervalo: serieId ? regra.intervalo : null,
        recorrenciaIndice: serieId ? index + 1 : null,
        recorrenciaTotal: serieId ? datas.length : null,
      })),
    });

    // Primeiro horario criado (para a mensagem "Agendamento confirmado").
    if (naturezaAtendimento !== "RETORNO" && !dados.preReserva) {
      const primeiroCriado = await tx.agendamento.findFirst({
        where: { clienteId: clienteId!, data: datas[0], procedimento: dados.procedimento, naturezaAtendimento },
        orderBy: { id: "desc" },
        select: { id: true },
      });
      primeiroAgendamentoId = primeiroCriado?.id ?? null;
    }

    // Sinal com valor: lanca no Financeiro (so no primeiro horario, caso o
    // agendamento seja uma serie).
    if (naturezaAtendimento !== "RETORNO" && dados.sinalPago) {
      const primeiro = await tx.agendamento.findFirst({
        where: {
          clienteId: clienteId!,
          data: datas[0],
          procedimento: dados.procedimento,
          naturezaAtendimento,
        },
        orderBy: { id: "desc" },
        select: { id: true },
      });

      if (primeiro) {
        await sincronizarSinalNoTx(tx, {
          agendamentoId: primeiro.id,
          sinalPago: true,
          valorSinal: dados.valorSinal,
          formaPagamentoConfigId: dados.formaPagamentoSinalId,
        });
      }
    }

    // Cliente que tinha desmarcado e estava "Para remarcar": tira da lista e,
    // se pedido, leva o sinal guardado para este novo horario.
    if (dados.remarcacaoDeId && dados.clienteId) {
      const novo = await tx.agendamento.findFirst({
        where: {
          clienteId: clienteId!,
          data: datas[0],
          procedimento: dados.procedimento,
          naturezaAtendimento,
        },
        orderBy: { id: "desc" },
        select: { id: true },
      });

      if (novo) {
        await concluirRemarcacaoNoTx(tx, {
          clienteId: clienteId!,
          remarcacaoDeId: Number(dados.remarcacaoDeId),
          novoAgendamentoId: novo.id,
          usarSinalGuardado:
            Boolean(dados.usarSinalGuardado) && naturezaAtendimento !== "RETORNO" && !dados.sinalPago,
        });
      }
    }

    // Lead que tinha desmarcado/faltado (ou ainda nao tinha marcado) volta
    // sozinho para "Agendado", ligado a este novo horario.
    await religarLeadAoNovoHorarioNoTx(tx, clienteId!, {
      data: datas[0],
      procedimento: dados.procedimento,
      naturezaAtendimento,
    });
    clienteDoAviso = clienteId!;
  });

  // Aviso no celular de quem usa o sistema (menos de quem marcou). Nao espera:
  // a marcacao fica pronta na hora.
  if (clienteDoAviso) {
    void avisarNovoAgendamento({
      clienteId: clienteDoAviso,
      data: datas[0],
      quantidade: datas.length,
      usuarioEmail: usuarioAtual.email,
      usuarioNome: usuarioAtual.nome,
    });
  }

  // "Seu agendamento esta confirmado" no WhatsApp da cliente (so com o sinal
  // pago; a funcao confere tudo). Nao espera.
  if (primeiroAgendamentoId) void enviarAgendamentoConfirmado(primeiroAgendamentoId);

  revalidatePath("/agenda");
  revalidatePath("/clientes");
  revalidatePath("/financeiro");
  revalidatePath("/");

  return { ok: true };
}

export async function atualizarAgendamento({
  id,
  ...dados
}: NovoAgendamento & { id: number }): Promise<ResultadoSalvarAgenda> {
  const usuarioAtual = await requirePermission("agenda.gerenciar");
  let avisoMudanca: Parameters<typeof avisarMudancaAgendamento>[0] | null = null;
  let mandarAgendamentoConfirmado = false;

  const naturezaAtendimento = normalizarNaturezaAtendimento(
    dados.naturezaAtendimento,
  );

  if (naturezaAtendimento === "RETORNO" && !dados.clienteId) {
    throw new Error("O retorno deve ser vinculado a um cliente já cadastrado.");
  }

  const data = parseLocalDateTime(dados.data);
  const duracao = dados.duracao || 60;
  const valorAgendamento =
    naturezaAtendimento === "RETORNO"
      ? 0
      : Math.max(0, Number(dados.valor) || 0);
  const extrasTexto =
    naturezaAtendimento === "RETORNO"
      ? null
      : serializarProcedimentosExtras(dados.procedimentosExtras);

  if (!dados.excecaoHorarioFuncionamento) {
    await validarDatasNoHorarioFuncionamento([data]);
  }

  const conflito = await obterConflitoAgenda({
    profissionalId: dados.profissionalId,
    data,
    duracao,
    ignoreId: id,
    permitirEncaixeSemIntervalo: Boolean(
      dados.permitirEncaixeSemIntervalo,
    ),
  });

  if (conflito) {
    return conflito;
  }

  const clienteId = dados.clienteId || (await resolverCliente(dados));

  await prisma.$transaction(async (tx) => {
    const agendamentoAnterior = await tx.agendamento.findUnique({
      where: { id },
      select: {
        id: true,
        data: true,
        status: true,
        profissionalId: true,
        sinalPago: true,
        preReserva: true,
        lead: {
          select: {
            id: true,
            etapa: true,
            proximoContatoEm: true,
          },
        },
      },
    });

    if (!agendamentoAnterior) {
      throw new Error("Agendamento não encontrado.");
    }

    let agendamentoOrigemId: number | null = null;

    if (naturezaAtendimento === "RETORNO" && dados.agendamentoOrigemId) {
      if (dados.agendamentoOrigemId === id) {
        throw new Error("Um retorno não pode ser vinculado a ele mesmo.");
      }

      const agendamentoOrigem = await tx.agendamento.findUnique({
        where: { id: dados.agendamentoOrigemId },
        select: { id: true, clienteId: true },
      });

      if (!agendamentoOrigem) {
        throw new Error("O atendimento de origem do retorno não foi encontrado.");
      }

      if (agendamentoOrigem.clienteId !== clienteId) {
        throw new Error(
          "O retorno deve pertencer ao mesmo cliente do atendimento de origem.",
        );
      }

      agendamentoOrigemId = agendamentoOrigem.id;
    }

    if (dados.areaEstetica || dados.areaCilios) {
      await tx.cliente.update({
        where: { id: clienteId },
        data: {
          areaEstetica: dados.areaEstetica ? true : undefined,
          areaCilios: dados.areaCilios ? true : undefined,
        },
      });
    }

    const agendamentoAtualizado = await tx.agendamento.update({
      where: {
        id,
      },
      data: {
        clienteId,
        profissionalId: dados.profissionalId || null,
        procedimento: dados.procedimento,
        procedimentosExtras: extrasTexto,
        data,
        duracao,
        valor: valorAgendamento,
        status: dados.status || "Agendado",
        observacoes: dados.observacoes || null,
        sinalPago:
          naturezaAtendimento === "RETORNO"
            ? false
            : Boolean(dados.sinalPago),
        naturezaAtendimento,
        agendamentoOrigemId,
        ...(dados.preReserva === true ? { preReserva: "PENDENTE" } : {}),
        ...(dados.semMensagemAutomatica !== undefined
          ? { semMensagemAutomatica: Boolean(dados.semMensagemAutomatica) }
          : {}),
        statusAntesAtendimento:
          dados.status === "Em atendimento" ? undefined : null,
      },
      select: {
        id: true,
        data: true,
        status: true,
        profissionalId: true,
        procedimento: true,
        cliente: { select: { nome: true } },
      },
    });

    // Aviso no celular da equipe: desmarcou pela edicao ou mudou o horario.
    {
      const saiuAgora =
        tipoSaidaDoAgendamento(agendamentoAtualizado.status) === "cancelado" &&
        !tipoSaidaDoAgendamento(agendamentoAnterior.status);
      const ativo =
        !tipoSaidaDoAgendamento(agendamentoAtualizado.status) &&
        !["atendido", "em atendimento"].includes(normalizarStatusAgendaOperacional(agendamentoAtualizado.status));
      const mudouHorario = agendamentoAnterior.data.getTime() !== agendamentoAtualizado.data.getTime();
      if (saiuAgora || (ativo && mudouHorario)) {
        avisoMudanca = {
          tipo: saiuAgora ? "desmarcou" : "horario",
          agendamentoId: id,
          clienteNome: agendamentoAtualizado.cliente.nome,
          procedimento: agendamentoAtualizado.procedimento,
          dataAntiga: agendamentoAnterior.data,
          dataNova: saiuAgora ? null : agendamentoAtualizado.data,
          usuarioEmail: usuarioAtual.email,
          usuarioNome: usuarioAtual.nome,
        };
      }
    }

    // Mensagem "Agendamento confirmado": o horario acabou de ficar garantido
    // (sinal marcado agora, horario mudou com sinal ou pre-reserva confirmada).
    {
      // (Sem sinal so sai se houver o modelo sem sinal; a funcao confere.
      // Sinal marcado depois de ja ter recebido a mensagem nao repete.)
      const sinalAgora = Boolean(dados.sinalPago);
      const mudouHorario = agendamentoAnterior.data.getTime() !== agendamentoAtualizado.data.getTime();
      const confirmouPreReserva = agendamentoAnterior.preReserva === "PENDENTE" && dados.preReserva === false;
      mandarAgendamentoConfirmado =
        naturezaAtendimento !== "RETORNO" &&
        ((sinalAgora && !agendamentoAnterior.sinalPago) || mudouHorario || confirmouPreReserva);
    }

    // Tirou a marca de pre-reserva na edicao: a cliente confirmou.
    if (dados.preReserva === false) {
      await tx.agendamento.updateMany({
        where: { id, preReserva: "PENDENTE" },
        data: { preReserva: "CONFIRMADA" },
      });
    }

    // Mantem o Financeiro de acordo com o sinal (so quando a tela informou
    // o valor do sinal).
    if (dados.valorSinal !== undefined) {
      await sincronizarSinalNoTx(tx, {
        agendamentoId: id,
        sinalPago:
          naturezaAtendimento !== "RETORNO" && Boolean(dados.sinalPago),
        valorSinal: dados.valorSinal,
        formaPagamentoConfigId: dados.formaPagamentoSinalId,
      });
    }

    const leadVinculado = agendamentoAnterior.lead;

    if (
      leadVinculado &&
      !["Convertido", "Perdido"].includes(leadVinculado.etapa)
    ) {
      const saidaAtual = tipoSaidaDoAgendamento(agendamentoAtualizado.status);
      const saidaAnterior = tipoSaidaDoAgendamento(agendamentoAnterior.status);
      const statusNormalizado = normalizarStatusAgendaOperacional(
        agendamentoAtualizado.status,
      );

      if (saidaAtual) {
        const proximoContato =
          leadVinculado.proximoContatoEm ||
          dataFollowUpAgendaEmDias(1);

        await tx.lead.update({
          where: { id: leadVinculado.id },
          data: {
            etapa: "Aguardando resposta",
            proximoContatoEm: proximoContato,
          },
        });

        if (
          saidaAtual !== saidaAnterior ||
          leadVinculado.etapa !== "Aguardando resposta"
        ) {
          await tx.leadInteracao.create({
            data: {
              leadId: leadVinculado.id,
              tipo: saidaAtual === "falta" ? "Falta" : "Cancelamento",
              descricao:
                saidaAtual === "falta"
                  ? `Cliente não compareceu ao agendamento de ${formatarDataHoraLeadAgenda(agendamentoAtualizado.data)}. Lead movido automaticamente para Aguardando resposta.`
                  : `Agendamento de ${formatarDataHoraLeadAgenda(agendamentoAtualizado.data)} cancelado. Lead movido automaticamente para Aguardando resposta.`,
            },
          });
        }
      } else if (
        statusNormalizado !== "atendido" &&
        statusNormalizado !== "em atendimento"
      ) {
        const dataMudou =
          agendamentoAnterior.data.getTime() !==
          agendamentoAtualizado.data.getTime();
        const profissionalMudou =
          agendamentoAnterior.profissionalId !==
          agendamentoAtualizado.profissionalId;
        const foiReativado = Boolean(saidaAnterior);

        await tx.lead.update({
          where: { id: leadVinculado.id },
          data: {
            etapa: "Agendado",
            proximoContatoEm: null,
          },
        });

        if (dataMudou || profissionalMudou || foiReativado) {
          await tx.leadInteracao.create({
            data: {
              leadId: leadVinculado.id,
              tipo: "Reagendamento",
              descricao: `Agenda atualizada para ${formatarDataHoraLeadAgenda(agendamentoAtualizado.data)}. Lead mantido automaticamente em Agendado.`,
            },
          });
        }
      }
    }
  });

  revalidatePath("/agenda");
  revalidatePath("/clientes");
  revalidatePath("/marketing");
  revalidatePath("/financeiro");
  revalidatePath("/");

  if (avisoMudanca) void avisarMudancaAgendamento(avisoMudanca);
  if (mandarAgendamentoConfirmado) void enviarAgendamentoConfirmado(id);

  return { ok: true };
}

export async function excluirAgendamento(id: number) {
  const usuarioAtual = await requirePermission("agenda.gerenciar");
  let avisoExclusao: Parameters<typeof avisarMudancaAgendamento>[0] | null = null;

  await prisma.$transaction(async (tx) => {
    const agendamento = await tx.agendamento.findUnique({
      where: { id },
      select: {
        id: true,
        data: true,
        status: true,
        procedimento: true,
        cliente: { select: { nome: true } },
        lead: {
          select: {
            id: true,
            etapa: true,
          },
        },
      },
    });

    if (!agendamento) {
      throw new Error("Agendamento não encontrado.");
    }

    if (
      agendamento.lead &&
      !["Convertido", "Perdido"].includes(agendamento.lead.etapa)
    ) {
      await tx.lead.update({
        where: { id: agendamento.lead.id },
        data: {
          agendamentoId: null,
          etapa: "Aguardando resposta",
          proximoContatoEm: dataFollowUpAgendaEmDias(1),
        },
      });

      await tx.leadInteracao.create({
        data: {
          leadId: agendamento.lead.id,
          tipo: "Cancelamento",
          descricao: `Agendamento de ${formatarDataHoraLeadAgenda(agendamento.data)} removido da Agenda. Lead movido automaticamente para Aguardando resposta.`,
        },
      });
    }

    await tx.agendamento.delete({
      where: { id },
    });

    // Excluiu um horario que ainda estava valendo: avisa a equipe.
    if (
      !tipoSaidaDoAgendamento(agendamento.status) &&
      !["atendido", "em atendimento"].includes(normalizarStatusAgendaOperacional(agendamento.status))
    ) {
      avisoExclusao = {
        tipo: "excluido",
        agendamentoId: id,
        clienteNome: agendamento.cliente.nome,
        procedimento: agendamento.procedimento,
        dataAntiga: agendamento.data,
        usuarioEmail: usuarioAtual.email,
        usuarioNome: usuarioAtual.nome,
      };
    }
  });

  if (avisoExclusao) void avisarMudancaAgendamento(avisoExclusao);

  revalidatePath("/agenda");
  revalidatePath("/marketing");
  revalidatePath("/");
}

export async function cancelarSerieAgendamento({
  id,
  escopo = "seguintes",
}: {
  id: number;
  escopo?: "seguintes" | "toda";
}) {
  await requirePermission("agenda.gerenciar");

  const atual = await prisma.agendamento.findUnique({
    where: { id },
    select: { serieId: true, data: true },
  });

  if (!atual?.serieId) {
    throw new Error("Este agendamento não pertence a uma série recorrente.");
  }

  const whereCancelamento = {
    serieId: atual.serieId,
    ...(escopo === "seguintes" ? { data: { gte: atual.data } } : {}),
    status: { notIn: ["Atendido", "Em atendimento", "Cancelado"] },
  };

  await prisma.$transaction(async (tx) => {
    const afetados = await tx.agendamento.findMany({
      where: whereCancelamento,
      select: {
        id: true,
        data: true,
        lead: {
          select: {
            id: true,
            etapa: true,
            proximoContatoEm: true,
          },
        },
      },
    });

    const resultado = await tx.agendamento.updateMany({
      where: whereCancelamento,
      data: { status: "Cancelado" },
    });

    for (const agendamento of afetados) {
      if (
        !agendamento.lead ||
        ["Convertido", "Perdido"].includes(agendamento.lead.etapa)
      ) {
        continue;
      }

      await tx.lead.update({
        where: { id: agendamento.lead.id },
        data: {
          etapa: "Aguardando resposta",
          proximoContatoEm:
            agendamento.lead.proximoContatoEm ||
            dataFollowUpAgendaEmDias(1),
        },
      });

      await tx.leadInteracao.create({
        data: {
          leadId: agendamento.lead.id,
          tipo: "Cancelamento",
          descricao: `Agendamento recorrente de ${formatarDataHoraLeadAgenda(agendamento.data)} cancelado. Lead movido automaticamente para Aguardando resposta.`,
        },
      });
    }

    await tx.auditoria.create({
      data: {
        modulo: "Agenda",
        acao: escopo === "toda" ? "Cancelou série recorrente" : "Cancelou recorrências futuras",
        entidade: "Agendamento",
        entidadeId: String(id),
        usuario: "Equipe Studio Realçar",
        detalhes: `${resultado.count} agendamento(s) recorrente(s) cancelado(s).`,
      },
    });
  });

  revalidatePath("/agenda");
  revalidatePath("/marketing");
  revalidatePath("/");
}

export async function criarBloqueioAgenda(
  dados: NovoBloqueioAgenda,
): Promise<ResultadoSalvarAgenda> {
  await requirePermission("agenda.gerenciar");

  if (!dados.profissionalId) {
    throw new Error("Selecione a profissional para o bloqueio.");
  }

  if (!dados.motivo?.trim()) {
    throw new Error("Informe o motivo do bloqueio.");
  }

  const dataBase = parseLocalDateTime(dados.data);
  const duracao = Math.max(5, dados.duracao || 60);
  const { regra, datas: datasSolicitadas } = gerarDatasRecorrencia(
    dataBase,
    dados.recorrencia,
  );

  const { datasValidas: datas, diasFechadosIgnorados } =
    await filtrarDatasBloqueioValidas(datasSolicitadas);

  if (datas.length === 0) {
    return {
      ok: false,
      codigo: "CONFLITO_BLOQUEIO",
      titulo: "Não foi possível criar o bloqueio",
      mensagem: `${formatarListaDias(diasFechadosIgnorados)} a clínica já está fechada, então não há o que bloquear neste período. Ajuste as datas ou verifique a configuração de horário de funcionamento.`,
      campo: "hora",
    };
  }

  for (const data of datas) {
    const conflito = await obterConflitoAgenda({
      profissionalId: dados.profissionalId,
      data,
      duracao,
      permitirEncaixeSemIntervalo: true,
    });

    if (conflito) {
      return conflito;
    }
  }

  const serieId = datas.length > 1 ? randomUUID() : null;

  await prisma.$transaction(async (tx) => {
    await tx.bloqueioAgenda.createMany({
      data: datas.map((data, index) => ({
        profissionalId: dados.profissionalId,
        data,
        duracao,
        motivo: dados.motivo.trim(),
        observacoes: dados.observacoes?.trim() || null,
        status: "Ativo",
        serieId,
        recorrenciaTipo: serieId ? regra.tipo : null,
        recorrenciaIntervalo: serieId ? regra.intervalo : null,
        recorrenciaIndice: serieId ? index + 1 : null,
        recorrenciaTotal: serieId ? datas.length : null,
      })),
    });

    await tx.auditoria.create({
      data: {
        modulo: "Agenda",
        acao: serieId ? "Criou série de bloqueios" : "Criou bloqueio de agenda",
        entidade: "BloqueioAgenda",
        entidadeId: serieId || "novo",
        usuario: "Equipe Studio Realçar",
        detalhes: serieId
          ? `${datas.length} bloqueios recorrentes criados para ${dados.motivo.trim()}.`
          : `${dados.motivo.trim()} em ${formatDateSaoPaulo(dataBase)} das ${formatHourMinute(dataBase)} às ${formatHourMinute(addMinutes(dataBase, duracao))}.`,
      },
    });
  });

  revalidatePath("/agenda");
  revalidatePath("/");

  return {
    ok: true,
    aviso:
      diasFechadosIgnorados.length > 0
        ? `${formatarListaDias(diasFechadosIgnorados)} a clínica já estava fechada, então ${diasFechadosIgnorados.length === 1 ? "esse dia foi ignorado" : "esses dias foram ignorados"}. Os demais dias do período foram bloqueados normalmente.`
        : undefined,
  };
}

export async function atualizarBloqueioAgenda({
  id,
  ...dados
}: NovoBloqueioAgenda & { id: number }): Promise<ResultadoSalvarAgenda> {
  await requirePermission("agenda.gerenciar");

  if (!id) {
    throw new Error("Bloqueio inválido.");
  }

  if (!dados.profissionalId) {
    throw new Error("Selecione a profissional para o bloqueio.");
  }

  if (!dados.motivo?.trim()) {
    throw new Error("Informe o motivo do bloqueio.");
  }

  const data = parseLocalDateTime(dados.data);
  const duracao = Math.max(5, dados.duracao || 60);

  const { datasValidas, diasFechadosIgnorados } =
    await filtrarDatasBloqueioValidas([data]);

  if (datasValidas.length === 0) {
    return {
      ok: false,
      codigo: "CONFLITO_BLOQUEIO",
      titulo: "Não foi possível salvar o bloqueio",
      mensagem: `${formatarListaDias(diasFechadosIgnorados)} a clínica já está fechada. Escolha outra data.`,
      campo: "hora",
    };
  }

  const conflito = await obterConflitoAgenda({
    profissionalId: dados.profissionalId,
    data,
    duracao,
    ignoreBloqueioId: id,
    permitirEncaixeSemIntervalo: true,
  });

  if (conflito) {
    return conflito;
  }

  await prisma.bloqueioAgenda.update({
    where: { id },
    data: {
      profissionalId: dados.profissionalId,
      data,
      duracao,
      motivo: dados.motivo.trim(),
      observacoes: dados.observacoes?.trim() || null,
      status: "Ativo",
    },
  });

  revalidatePath("/agenda");
  revalidatePath("/");

  return { ok: true };
}

export async function excluirBloqueioAgenda(id: number) {
  await requirePermission("agenda.gerenciar");

  if (!id) {
    throw new Error("Bloqueio inválido.");
  }

  await prisma.$transaction(async (tx) => {
    const bloqueio = await tx.bloqueioAgenda.findUnique({
      where: { id },
      select: { motivo: true },
    });

    await tx.bloqueioAgenda.delete({
      where: { id },
    });

    await tx.auditoria.create({
      data: {
        modulo: "Agenda",
        acao: "Excluiu bloqueio de agenda",
        entidade: "BloqueioAgenda",
        entidadeId: String(id),
        usuario: "Equipe Studio Realçar",
        detalhes: bloqueio?.motivo || "Bloqueio removido da agenda.",
      },
    });
  });

  revalidatePath("/agenda");
  revalidatePath("/");
}

export async function excluirSerieBloqueioAgenda({
  id,
  escopo = "seguintes",
}: {
  id: number;
  escopo?: "seguintes" | "toda";
}) {
  await requirePermission("agenda.gerenciar");

  const atual = await prisma.bloqueioAgenda.findUnique({
    where: { id },
    select: { serieId: true, data: true, motivo: true },
  });

  if (!atual?.serieId) {
    throw new Error("Este bloqueio não pertence a uma série recorrente.");
  }

  const resultado = await prisma.bloqueioAgenda.deleteMany({
    where: {
      serieId: atual.serieId,
      ...(escopo === "seguintes" ? { data: { gte: atual.data } } : {}),
    },
  });

  await prisma.auditoria.create({
    data: {
      modulo: "Agenda",
      acao: escopo === "toda" ? "Excluiu série de bloqueios" : "Excluiu bloqueios futuros da série",
      entidade: "BloqueioAgenda",
      entidadeId: String(id),
      usuario: "Equipe Studio Realçar",
      detalhes: `${resultado.count} bloqueio(s) removido(s) da série ${atual.motivo}.`,
    },
  });

  revalidatePath("/agenda");
  revalidatePath("/");
}

export async function iniciarAtendimento(agendamentoId: number) {
  await requirePermission("agenda.gerenciar");

  if (!agendamentoId) {
    throw new Error("Agendamento inválido.");
  }

  const agendamento = await prisma.agendamento.findUnique({
    where: {
      id: agendamentoId,
    },
    include: {
      cliente: {
        select: {
          nome: true,
        },
      },
      profissional: {
        select: {
          nome: true,
        },
      },
    },
  });

  if (!agendamento) {
    throw new Error("Agendamento não encontrado.");
  }

  if (agendamento.status === "Cancelado") {
    throw new Error("Não é possível iniciar um agendamento cancelado.");
  }

  if (agendamento.status === "Atendido") {
    throw new Error("Este atendimento já foi finalizado.");
  }

  if (agendamento.status === "Em atendimento") {
    throw new Error("Este atendimento já está em andamento.");
  }

  await prisma.$transaction(async (tx) => {
    await tx.agendamento.update({
      where: {
        id: agendamento.id,
      },
      data: {
        statusAntesAtendimento: agendamento.status,
        status: "Em atendimento",
      },
    });

    await tx.auditoria.create({
      data: {
        modulo: "Agenda",
        acao: "Iniciou atendimento",
        entidade: "Agendamento",
        entidadeId: String(agendamento.id),
        usuario: agendamento.profissional?.nome || "Equipe Studio Realçar",
        detalhes: `Atendimento iniciado para ${agendamento.cliente.nome}. Procedimento: ${agendamento.procedimento}.`,
      },
    });
  });

  revalidatePath("/agenda");
  revalidatePath(`/clientes/${agendamento.clienteId}`);
  revalidatePath("/");
}

export async function desfazerInicioAtendimento(agendamentoId: number) {
  await requirePermission("agenda.gerenciar");

  if (!agendamentoId) {
    throw new Error("Agendamento inválido.");
  }

  const agendamento = await prisma.agendamento.findUnique({
    where: { id: agendamentoId },
    include: {
      cliente: { select: { nome: true } },
      profissional: { select: { nome: true } },
    },
  });

  if (!agendamento) {
    throw new Error("Agendamento não encontrado.");
  }

  if (agendamento.status !== "Em atendimento") {
    throw new Error("Este atendimento não está em andamento.");
  }

  const statusRestaurado =
    agendamento.statusAntesAtendimento?.trim() || "Agendado";

  await prisma.$transaction(async (tx) => {
    await tx.agendamento.update({
      where: { id: agendamento.id },
      data: {
        status: statusRestaurado,
        statusAntesAtendimento: null,
      },
    });

    await tx.auditoria.create({
      data: {
        modulo: "Agenda",
        acao: "Desfez início de atendimento",
        entidade: "Agendamento",
        entidadeId: String(agendamento.id),
        usuario: agendamento.profissional?.nome || "Equipe Studio Realçar",
        detalhes: `Atendimento de ${agendamento.cliente.nome} retornou para o status ${statusRestaurado}.`,
      },
    });
  });

  revalidatePath("/agenda");
  revalidatePath(`/clientes/${agendamento.clienteId}`);
  revalidatePath("/");
}

export type FinalizarAtendimentoInput = {
  agendamentoId: number;
  procedimentoRealizado: string;
  profissional?: string;
  procedimentoServicoId?: number | null;
  valorCobrado: number;
  custoServico?: number;
  produtos?: VendaProdutoInput[];
  kits?: VendaKitInput[];
  permitirEstoqueNegativo?: boolean;
  /** Esta sessao faz parte deste pacote: conta +1 sessao feita. */
  pacoteSessaoId?: number | null;
  /** Varios pacotes feitos no mesmo dia (ex.: axila e virilha): +1 em cada. */
  pacoteSessaoIds?: number[];
  formaPagamento: string;
  formaPagamentoConfigId?: number | null;
  statusPagamento: string;
  evolucao?: string;
  observacoes?: string;
  dataAtendimento?: string;
  // Procedimentos fechados durante o proprio atendimento (ex.: veio para
  // limpeza de pele e fechou um botox na hora). Cada um vira um atendimento
  // proprio, ja finalizado, com evolucao clinica separada - e entra como
  // uma linha a mais na MESMA venda, porque a cliente paga uma vez so.
  procedimentosAdicionais?: ProcedimentoAdicionalInput[];
};

export type ProcedimentoAdicionalInput = {
  nome: string;
  procedimentoServicoId?: number | null;
  valor: number;
  custo?: number;
  duracao?: number;
  evolucao?: string;
};

export async function finalizarAtendimento(dados: FinalizarAtendimentoInput) {
  const usuarioAtual = await requirePermission("agenda.gerenciar");

  if (!dados.agendamentoId) {
    throw new Error("Agendamento inválido.");
  }

  if (!dados.procedimentoRealizado?.trim()) {
    throw new Error("Informe o procedimento realizado.");
  }

  const valorCobradoInformado = Number.isFinite(Number(dados.valorCobrado))
    ? Math.max(0, Number(dados.valorCobrado))
    : 0;

  const statusPagamento = dados.statusPagamento || "Pago";
  const formaPagamento = dados.formaPagamento || "Não informado";

  const agendamento = await prisma.agendamento.findUnique({
    where: { id: dados.agendamentoId },
    include: {
      cliente: { select: { id: true, nome: true } },
      profissional: { select: { nome: true } },
      // Se a evolução já foi registrada ANTES da finalização (agora é
      // possível adiantar isso), precisamos saber para não tentar criar
      // uma segunda - o banco só aceita uma por atendimento.
      evolucao: { select: { id: true, titulo: true, descricao: true } },
    },
  });

  if (!agendamento) {
    throw new Error("Agendamento não encontrado.");
  }

  if (agendamento.status === "Cancelado") {
    throw new Error("Não é possível finalizar um agendamento cancelado.");
  }

  if (agendamento.status === "Atendido") {
    throw new Error("Este atendimento já foi finalizado.");
  }

  // A data do atendimento é a data em que ele ACONTECEU (a do agendamento),
  // não a data em que foi finalizado no sistema. Sem isso, finalizar hoje um
  // atendimento de ontem gravava tudo (venda, procedimento na ficha da
  // cliente, evolução clínica, financeiro) com a data de hoje.
  //
  // Só usa outra data quando ela é informada explicitamente na chamada.
  const dataAtendimento = dados.dataAtendimento
    ? new Date(dados.dataAtendimento)
    : agendamento.data;

  const atendimentoRetorno =
    agendamento.naturezaAtendimento === "RETORNO";
  const valorCobrado = atendimentoRetorno ? 0 : valorCobradoInformado;

  const profissional =
    dados.profissional?.trim() ||
    agendamento.profissional?.nome ||
    "Equipe Studio Realçar";

  const procedimentoRealizado = dados.procedimentoRealizado.trim();
  const observacoes = dados.observacoes?.trim() || null;

  // Procedimentos extras marcados na hora de agendar: a duracao do agendamento
  // era a da visita toda. O principal volta a ter so o tempo dele (os extras
  // viram atendimentos proprios logo depois), para o tempo nao ser contado
  // duas vezes.
  const extrasAgendados = lerProcedimentosExtras(agendamento.procedimentosExtras);
  const duracaoDoPrincipal =
    extrasAgendados.length > 0
      ? Math.max(15, (agendamento.duracao || 60) - somaDuracaoExtras(extrasAgendados))
      : Math.max(0, agendamento.duracao || 60);
  const evolucaoClinica = dados.evolucao?.trim() || null;

  // Considera "tem evolução" tanto o texto digitado agora quanto uma
  // evolução já registrada antes da finalização (adiantada). Sem isso, um
  // atendimento com evolução já escrita ficaria marcado como "pendente"
  // de novo só porque o campo desta tela ficou em branco.
  const temEvolucaoRegistrada = Boolean(
    evolucaoClinica || agendamento.evolucao,
  );

  const servicoBase = dados.procedimentoServicoId
    ? await prisma.procedimentoServico.findUnique({
        where: { id: dados.procedimentoServicoId },
        select: { id: true, custoPadrao: true },
      })
    : await prisma.procedimentoServico.findUnique({
        where: { nome: procedimentoRealizado },
        select: { id: true, custoPadrao: true },
      });

  const custoServico = atendimentoRetorno
    ? 0
    : Number.isFinite(Number(dados.custoServico))
      ? Math.max(0, Number(dados.custoServico))
      : Math.max(0, servicoBase?.custoPadrao || 0);

  const produtos = (dados.produtos || []).filter(
    (item) => item.produtoId > 0 && item.quantidade > 0,
  );
  const kits = (dados.kits || []).filter(
    (item) => item.kitId > 0 && item.quantidade > 0,
  );
  // Procedimentos fechados durante o atendimento. Diferente do procedimento
  // principal, estes NAO sao zerados quando o atendimento e um retorno: um
  // retorno nao se cobra, mas um procedimento novo fechado durante ele sim.
  const procedimentosAdicionaisEntrada = (dados.procedimentosAdicionais || [])
    .map((item) => ({
      nome: (item?.nome || "").trim(),
      procedimentoServicoId: item?.procedimentoServicoId || null,
      valor: Number.isFinite(Number(item?.valor))
        ? Math.max(0, Number(item.valor))
        : 0,
      custo: Number.isFinite(Number(item?.custo))
        ? Math.max(0, Number(item.custo))
        : null,
      duracao:
        Number.isFinite(Number(item?.duracao)) && Number(item.duracao) > 0
          ? Math.trunc(Number(item.duracao))
          : null,
      evolucao: item?.evolucao?.trim() || null,
    }))
    .filter((item) => item.nome.length > 0);

  // Busca o cadastro de cada procedimento adicional para completar custo e
  // duracao padrao quando nao foram informados na tela.
  const procedimentosAdicionais = await Promise.all(
    procedimentosAdicionaisEntrada.map(async (item) => {
      const servico = item.procedimentoServicoId
        ? await prisma.procedimentoServico.findUnique({
            where: { id: item.procedimentoServicoId },
            select: { id: true, custoPadrao: true, duracaoPadrao: true },
          })
        : await prisma.procedimentoServico.findUnique({
            where: { nome: item.nome },
            select: { id: true, custoPadrao: true, duracaoPadrao: true },
          });

      return {
        ...item,
        procedimentoServicoId: servico?.id || null,
        custo: item.custo ?? Math.max(0, servico?.custoPadrao || 0),
        duracao: item.duracao ?? Math.max(15, servico?.duracaoPadrao || 30),
      };
    }),
  );

  const permitirEstoqueNegativo =
    Boolean(dados.permitirEstoqueNegativo) && isAdminUser(usuarioAtual);

  if (dados.permitirEstoqueNegativo && !permitirEstoqueNegativo) {
    throw new Error("Somente administradores podem autorizar estoque negativo.");
  }

  // Tempo limite ampliado: a finalizacao grava atendimento, venda, financeiro,
  // estoque, historico, funil e auditoria numa unica operacao. Com produtos ou
  // kits incluidos, sao varias gravacoes seguidas e o limite padrao do Prisma
  // (5 segundos) nao dava conta, fazendo a operacao ser cortada no meio.
  await prisma.$transaction(async (tx) => {
    const reservaFinalizacao = await tx.agendamento.updateMany({
      where: {
        id: agendamento.id,
        status: { notIn: ["Atendido", "Cancelado"] },
      },
      data: {
        status: "Atendido",
        statusAntesAtendimento: null,
        evolucaoStatus: temEvolucaoRegistrada ? "CONCLUIDA" : "PENDENTE",
        evolucaoPendenteDesde: temEvolucaoRegistrada ? null : dataAtendimento,
        evolucaoRegistradaEm: temEvolucaoRegistrada ? dataAtendimento : null,
        evolucaoRegistradaPor: temEvolucaoRegistrada ? profissional : null,
        procedimento: procedimentoRealizado,
        valor: valorCobrado,
        ...(extrasAgendados.length > 0 ? { duracao: duracaoDoPrincipal } : {}),
        procedimentosExtras: null,
        observacoes: [agendamento.observacoes, observacoes]
          .filter(Boolean)
          .join("\n\nFinalização: "),
      },
    });

    if (reservaFinalizacao.count !== 1) {
      throw new Error(
        "Este atendimento já foi finalizado ou está sendo finalizado em outra sessão. Atualize a agenda antes de tentar novamente.",
      );
    }

    await tx.clienteProcedimento.create({
      data: {
        clienteId: agendamento.clienteId,
        nome: procedimentoRealizado,
        profissional,
        valor: valorCobrado,
        status: atendimentoRetorno ? "Retorno" : "Realizado",
        dataProcedimento: dataAtendimento,
        observacoes,
      },
    });

    if (evolucaoClinica) {
      if (agendamento.evolucao) {
        // Já existe uma evolução (registrada antes da finalização). O
        // banco só aceita uma por atendimento, então nunca criamos uma
        // segunda aqui. Se o texto digitado agora for diferente do que já
        // estava salvo, atualiza guardando a versão anterior - do mesmo
        // jeito que a edição manual de evolução já faz - em vez de
        // simplesmente descartar o que foi digitado nesta tela.
        if (agendamento.evolucao.descricao !== evolucaoClinica) {
          await tx.clienteEvolucaoVersao.create({
            data: {
              evolucaoId: agendamento.evolucao.id,
              titulo: agendamento.evolucao.titulo,
              descricao: agendamento.evolucao.descricao,
              editadoPor: profissional,
            },
          });

          await tx.clienteEvolucao.update({
            where: { id: agendamento.evolucao.id },
            data: { descricao: evolucaoClinica },
          });
        }
      } else {
        await tx.clienteEvolucao.create({
          data: {
            clienteId: agendamento.clienteId,
            agendamentoId: agendamento.id,
            titulo: `Atendimento - ${procedimentoRealizado}`,
            descricao: evolucaoClinica,
            profissional,
            dataRegistro: dataAtendimento,
          },
        });
      }
    }

    // ---- Procedimentos fechados durante o atendimento ----
    //
    // Cada um vira um atendimento proprio, ja finalizado, posicionado logo
    // APOS o atendimento principal - que e o que de fato aconteceu (a
    // cliente veio para um procedimento e fechou outro na sequencia).
    //
    // Ter atendimento proprio e o que garante:
    //   - evolucao clinica separada (o banco so aceita uma evolucao por
    //     atendimento, entao sem isso o procedimento novo ficaria sem
    //     registro clinico proprio);
    //   - entrada propria na fila de evolucoes pendentes;
    //   - contagem correta nos relatorios ("quantos botox fiz no mes").
    //
    // O pagamento continua sendo UM SO: os valores entram como linhas a
    // mais na mesma venda, mais abaixo.
    let deslocamentoMinutos = duracaoDoPrincipal;

    for (const adicional of procedimentosAdicionais) {
      const inicioAdicional = new Date(
        agendamento.data.getTime() + deslocamentoMinutos * 60 * 1000,
      );

      const agendamentoAdicional = await tx.agendamento.create({
        data: {
          clienteId: agendamento.clienteId,
          profissionalId: agendamento.profissionalId,
          procedimento: adicional.nome,
          data: inicioAdicional,
          duracao: adicional.duracao,
          valor: adicional.valor,
          status: "Atendido",
          naturezaAtendimento: "PROCEDIMENTO",
          criadoPor: usuarioAtual.nome || usuarioAtual.email || null,
          observacoes: `Fechado durante o atendimento de ${procedimentoRealizado} em ${formatDateSaoPaulo(agendamento.data)}.`,
          evolucaoStatus: adicional.evolucao ? "CONCLUIDA" : "PENDENTE",
          evolucaoPendenteDesde: adicional.evolucao ? null : dataAtendimento,
          evolucaoRegistradaEm: adicional.evolucao ? dataAtendimento : null,
          evolucaoRegistradaPor: adicional.evolucao ? profissional : null,
        },
      });

      await tx.clienteProcedimento.create({
        data: {
          clienteId: agendamento.clienteId,
          nome: adicional.nome,
          profissional,
          valor: adicional.valor,
          status: "Realizado",
          dataProcedimento: inicioAdicional,
          observacoes: `Fechado durante o atendimento de ${procedimentoRealizado}.`,
        },
      });

      if (adicional.evolucao) {
        await tx.clienteEvolucao.create({
          data: {
            clienteId: agendamento.clienteId,
            agendamentoId: agendamentoAdicional.id,
            titulo: `Atendimento - ${adicional.nome}`,
            descricao: adicional.evolucao,
            profissional,
            dataRegistro: inicioAdicional,
          },
        });
      }

      deslocamentoMinutos += adicional.duracao;
    }

    // Sinal ja pago: continua no Financeiro como lancamento proprio e a venda
    // lanca so o restante (a venda mantem o valor cheio).
    let sinalAbatido = 0;
    if (!atendimentoRetorno && agendamento.sinalLancamentoId) {
      const sinalLancado = await tx.lancamento.findFirst({
        where: {
          id: agendamento.sinalLancamentoId,
          statusPagamento: "Pago",
        },
        select: { valor: true },
      });
      sinalAbatido = sinalLancado?.valor ?? 0;
    }

    const venda = await criarVendaNoTx(tx, {
      clienteId: agendamento.clienteId,
      agendamentoId: agendamento.id,
      sinalAbatido,
      data: dataAtendimento,
      formaPagamento,
      formaPagamentoConfigId: dados.formaPagamentoConfigId,
      statusPagamento,
      origem: atendimentoRetorno ? "Agenda - Retorno" : "Agenda",
      observacoes,
      servico: {
        procedimentoServicoId: servicoBase?.id || null,
        descricao: procedimentoRealizado,
        valorUnitario: valorCobrado,
        custoUnitario: custoServico,
      },
      // A cliente paga uma vez so: cada procedimento fechado durante o
      // atendimento entra como uma linha propria da MESMA venda.
      servicosAdicionais: procedimentosAdicionais.map((item) => ({
        procedimentoServicoId: item.procedimentoServicoId,
        descricao: item.nome,
        valorUnitario: item.valor,
        custoUnitario: item.custo,
      })),
      produtos,
      kits,
      permitirEstoqueNegativo,
      estoqueNegativoAutorizadoPor: permitirEstoqueNegativo
        ? usuarioAtual.email
        : null,
    });

    // Sessao de pacote: conta mais uma sessao feita em cada pacote escolhido
    // (so pacotes desta cliente, cada um uma vez).
    const idsSessao = Array.from(
      new Set(
        [...(dados.pacoteSessaoIds ?? []), dados.pacoteSessaoId]
          .map((id) => Math.trunc(Number(id) || 0))
          .filter((id) => id > 0),
      ),
    ).slice(0, 10);
    for (const pacoteSessaoId of idsSessao) {
      const pacoteSessao = await tx.pacoteCliente.findFirst({
        where: { id: pacoteSessaoId, clienteId: agendamento.clienteId, status: { not: "Cancelado" } },
        select: { id: true, sessoes: true, sessoesFeitas: true },
      });
      if (pacoteSessao?.sessoes && pacoteSessao.sessoesFeitas < pacoteSessao.sessoes) {
        await tx.pacoteCliente.update({
          where: { id: pacoteSessao.id },
          data: { sessoesFeitas: { increment: 1 } },
        });
      }
    }

    await tx.cliente.update({
      where: { id: agendamento.clienteId },
      data: {
        ultimaVisita: dataAtendimento,
        procedimento: procedimentoRealizado,
        status: "Ativa",
      },
    });

    // O atendimento finalizado tambem atualiza automaticamente o funil
    // comercial quando este agendamento veio de um lead:
    //
    // - venda real (> R$ 0) -> Convertido
    // - atendimento sem venda -> Aguardando resposta
    //
    // Convertido e Perdido nunca sao reabertos automaticamente.
    const camposLead = {
      id: true,
      nome: true,
      etapa: true,
      clienteId: true,
      chamouWhatsapp: true,
      proximoContatoEm: true,
    } as const;

    // 1a tentativa: o lead ligado diretamente a ESTE agendamento.
    let leadVinculado = await tx.lead.findUnique({
      where: { agendamentoId: agendamento.id },
      select: camposLead,
    });

    // 2a tentativa: nenhum lead ligado a este agendamento especifico, mas a
    // cliente pode ter um lead em aberto vindo de outro agendamento.
    //
    // Isso acontece no caso comum de a cliente vir de campanha para uma
    // avaliacao, e o procedimento de verdade ser marcado depois direto pela
    // agenda (e nao pelo botao "Reagendar" do cartao do lead). Sem esta
    // segunda tentativa, ela ficava para sempre como lead nao convertido -
    // mesmo tendo comprado -, o que distorce a leitura de retorno das
    // campanhas.
    //
    // Convertido e Perdido continuam intocados: leads ja encerrados nunca
    // sao reabertos nem sobrescritos aqui.
    if (!leadVinculado) {
      leadVinculado = await tx.lead.findFirst({
        where: {
          clienteId: agendamento.clienteId,
          etapa: { notIn: ["Convertido", "Perdido"] },
        },
        select: camposLead,
        orderBy: { createdAt: "desc" },
      });
    }

    if (
      leadVinculado &&
      !["Convertido", "Perdido"].includes(leadVinculado.etapa)
    ) {
      const houveVendaReal = venda.valorTotal > 0;

      // Sem venda agora, mas a cliente ja saiu com o proximo horario marcado
      // (ex.: avaliacao e o procedimento ja agendado, com sinal): o lead fica
      // em "Agendado", ligado a esse horario, e nao em "Aguardando resposta".
      const leadId = leadVinculado.id;
      const proximoHorario = houveVendaReal
        ? null
        : await tx.agendamento.findFirst({
            where: {
              clienteId: agendamento.clienteId,
              id: { not: agendamento.id },
              data: { gt: new Date() },
              status: { notIn: ["Cancelado", "Faltou", "Atendido"] },
              naturezaAtendimento: { not: "RETORNO" },
              OR: [{ lead: { is: null } }, { lead: { is: { id: leadId } } }],
            },
            orderBy: [{ data: "asc" }, { id: "asc" }],
            select: { id: true, data: true },
          });

      const proximaEtapa = houveVendaReal
        ? "Convertido"
        : proximoHorario
          ? "Agendado"
          : "Aguardando resposta";

      await tx.lead.update({
        where: { id: leadVinculado.id },
        data: {
          // O cliente ja foi criado/vinculado quando o lead foi agendado.
          // Reforcamos o vinculo sem criar nenhum cadastro novo.
          clienteId: agendamento.clienteId,
          etapa: proximaEtapa,
          ...(proximoHorario ? { agendamentoId: proximoHorario.id } : {}),
          proximoContatoEm: houveVendaReal || proximoHorario
            ? null
            : leadVinculado.proximoContatoEm ||
              dataFollowUpAgendaEmDias(2),

          ...(houveVendaReal
            ? {
                convertidoEm: dataAtendimento,
                motivoPerda: null,
              }
            : {}),

          ...(leadVinculado.chamouWhatsapp === "A verificar"
            ? { chamouWhatsapp: "Chamou" }
            : {}),
        },
      });

      // So cria evento de historico se realmente houve mudanca de etapa
      // (ou se o lead passou para o proximo horario ja marcado).
      if (leadVinculado.etapa !== proximaEtapa || proximoHorario) {
        await tx.leadInteracao.create({
          data: {
            leadId: leadVinculado.id,
            tipo: houveVendaReal ? "Conversão" : "Atendimento",
            descricao: houveVendaReal
              ? `Atendimento concluído com venda de R$ ${venda.valorTotal.toFixed(2)}. Lead movido automaticamente de ${leadVinculado.etapa} para Convertido.`
              : proximoHorario
                ? `Atendimento concluído sem venda, mas a cliente já tem novo horário em ${formatarDataHoraLeadAgenda(proximoHorario.data)}. Lead fica em Agendado, ligado a esse horário.`
                : `Atendimento concluído sem venda. Lead movido automaticamente de ${leadVinculado.etapa} para Aguardando resposta, com novo follow-up programado.`,
          },
        });
      }

      // Registra a conversao automatica tambem na auditoria.
      if (houveVendaReal) {
        await tx.auditoria.create({
          data: {
            modulo: "Marketing",
            acao: "Converteu lead automaticamente após atendimento",
            entidade: "Lead",
            entidadeId: String(leadVinculado.id),
            usuario: profissional,
            detalhes: `${leadVinculado.nome} · cliente #${agendamento.clienteId} · venda #${venda.vendaId} · R$ ${venda.valorTotal.toFixed(2)}`,
          },
        });
      }
    }

    await tx.auditoria.create({
      data: {
        modulo: "Agenda",
        acao: atendimentoRetorno
          ? evolucaoClinica
            ? "Finalizou retorno e registrou evolução"
            : "Finalizou retorno com evolução pendente"
          : evolucaoClinica
            ? "Finalizou atendimento, registrou evolução e venda"
            : "Finalizou atendimento com evolução pendente e registrou venda",
        entidade: "Venda",
        entidadeId: String(venda.vendaId),
        usuario: profissional,
        detalhes: `${atendimentoRetorno ? "Retorno" : "Atendimento"} finalizado para ${agendamento.cliente.nome}. Evolução: ${evolucaoClinica ? "registrada" : "pendente"}.${procedimentosAdicionais.length > 0 ? ` Procedimentos fechados no atendimento: ${procedimentosAdicionais.map((item) => item.nome).join(", ")}.` : ""} Serviço: R$ ${venda.totalServicos.toFixed(2)}. Produtos e kits: R$ ${venda.totalProdutos.toFixed(2)}. Total bruto: R$ ${venda.valorTotal.toFixed(2)}. Taxa: R$ ${venda.taxaPagamento.toFixed(2)}. Líquido: R$ ${venda.valorLiquido.toFixed(2)}. Custo direto: R$ ${venda.custoTotal.toFixed(2)}. Forma: ${venda.formaPagamento}. Pagamento: ${statusPagamento}.${venda.estoqueNegativoAutorizado ? ` Estoque negativo autorizado por ${usuarioAtual.email}.` : ""}`,
      },
    });
  }, { maxWait: 15000, timeout: 30000 });

  revalidatePath("/agenda");
  revalidatePath("/vendas");
  revalidatePath("/estoque");
  revalidatePath("/financeiro");
  revalidatePath("/gestao");
  revalidatePath("/clientes");
  revalidatePath(`/clientes/${agendamento.clienteId}`);
  revalidatePath("/relatorios");
  revalidatePath("/marketing");
  revalidatePath("/");

  return {
    ok: true,
    agendamentoId: agendamento.id,
    status: "Atendido" as const,
    procedimento: procedimentoRealizado,
    valor: valorCobrado,
    dataAtendimento: dataAtendimento.toISOString(),
    evolucaoStatus: evolucaoClinica
      ? ("CONCLUIDA" as const)
      : ("PENDENTE" as const),
  };
}

export type RegistrarEvolucaoPendenteInput = {
  agendamentoId: number;
  descricao: string;
  profissional?: string;
  dataRegistro?: string;
};

// Registra a evolução clínica de um atendimento específico - tanto para
// PENDÊNCIAS (atendimento já finalizado, evolução ficou faltando) quanto
// para ADIANTAR (escrever antes mesmo de finalizar, com os detalhes ainda
// frescos). Nos dois casos, quando o atendimento for finalizado depois,
// a finalização respeita o que já foi escrito aqui e não pede de novo.
export async function registrarEvolucaoPendente(
  dados: RegistrarEvolucaoPendenteInput,
) {
  const usuario = await requirePermission("clientes.clinico");

  if (!dados.agendamentoId) {
    throw new Error("Atendimento inválido.");
  }

  const descricao = dados.descricao?.trim();

  if (!descricao) {
    throw new Error("Informe a evolução clínica.");
  }

  const dataRegistro = dados.dataRegistro
    ? new Date(dados.dataRegistro)
    : new Date();

  if (Number.isNaN(dataRegistro.getTime())) {
    throw new Error("Data da evolução inválida.");
  }

  const agendamento = await prisma.agendamento.findUnique({
    where: { id: dados.agendamentoId },
    include: {
      cliente: { select: { id: true, nome: true } },
      profissional: { select: { nome: true } },
      evolucao: { select: { id: true } },
    },
  });

  if (!agendamento) {
    throw new Error("Atendimento não encontrado.");
  }

  if (agendamento.status === "Cancelado") {
    throw new Error("Não é possível registrar evolução para um agendamento cancelado.");
  }

  if (agendamento.evolucao || agendamento.evolucaoStatus === "CONCLUIDA") {
    throw new Error("Este atendimento já possui evolução registrada.");
  }

  const profissional =
    dados.profissional?.trim() ||
    agendamento.profissional?.nome ||
    usuario.nome ||
    usuario.email;

  await prisma.$transaction(async (tx) => {
    await tx.clienteEvolucao.create({
      data: {
        clienteId: agendamento.clienteId,
        agendamentoId: agendamento.id,
        titulo: `Atendimento - ${agendamento.procedimento}`,
        descricao,
        profissional,
        dataRegistro,
      },
    });

    await tx.agendamento.update({
      where: { id: agendamento.id },
      data: {
        evolucaoStatus: "CONCLUIDA",
        evolucaoPendenteDesde: null,
        evolucaoRegistradaEm: dataRegistro,
        evolucaoRegistradaPor: profissional,
      },
    });

    await tx.auditoria.create({
      data: {
        modulo: "Clientes",
        acao: "Registrou evolução pendente",
        entidade: "Agendamento",
        entidadeId: String(agendamento.id),
        usuario: profissional,
        detalhes: `Evolução do atendimento ${agendamento.procedimento} registrada posteriormente para ${agendamento.cliente.nome}.`,
      },
    });
  });

  revalidatePath("/agenda");
  revalidatePath("/");
  revalidatePath(`/clientes/${agendamento.clienteId}`);

  // Outro procedimento da mesma cliente no mesmo dia com evolucao pendente
  // (ex.: dois procedimentos no mesmo atendimento): a tela pergunta se ja
  // quer fazer agora.
  const diaSP = (data: Date) => data.toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  const inicioDoDia = new Date(`${diaSP(agendamento.data)}T00:00:00-03:00`);
  const outro = await prisma.agendamento.findFirst({
    where: {
      clienteId: agendamento.clienteId,
      id: { not: agendamento.id },
      status: "Atendido",
      evolucaoStatus: "PENDENTE",
      evolucao: null,
      data: { gte: inicioDoDia, lt: new Date(inicioDoDia.getTime() + 24 * 60 * 60 * 1000) },
    },
    orderBy: { data: "asc" },
    select: {
      id: true,
      clienteId: true,
      procedimento: true,
      data: true,
      evolucaoPendenteDesde: true,
      updatedAt: true,
      profissional: { select: { nome: true } },
    },
  });

  return {
    ok: true,
    agendamentoId: agendamento.id,
    clienteId: agendamento.clienteId,
    evolucaoStatus: "CONCLUIDA" as const,
    evolucaoRegistradaEm: dataRegistro.toISOString(),
    evolucaoRegistradaPor: profissional,
    proximaDoAtendimento: outro
      ? {
          id: outro.id,
          clienteId: outro.clienteId,
          cliente: agendamento.cliente.nome,
          procedimento: outro.procedimento,
          profissional: outro.profissional?.nome || null,
          data: outro.data.toISOString(),
          pendenteDesde: (outro.evolucaoPendenteDesde || outro.updatedAt || outro.data).toISOString(),
        }
      : null,
  };
}

export type HorarioDisponivelAgenda = {
  hora: string;
  disponivel: boolean;
  motivo?: string;
  tipo?: "livre" | "agendamento" | "bloqueio" | "intervalo";
  encaixe?: boolean;
};

function montarHorario(data: string, hora: string) {
  return parseLocalDateTime(`${data}T${hora}`);
}

type HorarioFuncionamento = {
  abertura: string;
  fechamento: string;
} | null;

type ConfiguracaoHorarioAgenda = {
  semana: HorarioFuncionamento;
  sabado: HorarioFuncionamento;
  domingo: HorarioFuncionamento;
  intervalo: number;
};

function parseHorarioFuncionamento(
  value: string | null | undefined,
  intervaloAgenda: number,
): ConfiguracaoHorarioAgenda {
  const padrao: ConfiguracaoHorarioAgenda = {
    semana: { abertura: "09:00", fechamento: "19:00" },
    sabado: { abertura: "09:00", fechamento: "17:00" },
    domingo: null,
    intervalo: Math.max(5, intervaloAgenda || 30),
  };

  if (!value) {
    return padrao;
  }

  const semana = value.match(/SEG-SEX=(\d{2}:\d{2})-(\d{2}:\d{2})/i);
  const sabado = value.match(/SAB=(FECHADO|(\d{2}:\d{2})-(\d{2}:\d{2}))/i);
  const domingo = value.match(/DOM=(FECHADO|(\d{2}:\d{2})-(\d{2}:\d{2}))/i);

  return {
    semana: semana
      ? { abertura: semana[1], fechamento: semana[2] }
      : padrao.semana,
    sabado:
      sabado?.[1]?.toUpperCase() === "FECHADO"
        ? null
        : sabado?.[2] && sabado?.[3]
          ? { abertura: sabado[2], fechamento: sabado[3] }
          : padrao.sabado,
    domingo:
      domingo?.[1]?.toUpperCase() === "FECHADO"
        ? null
        : domingo?.[2] && domingo?.[3]
          ? { abertura: domingo[2], fechamento: domingo[3] }
          : null,
    intervalo: padrao.intervalo,
  };
}

function getDiaSemana(data: string) {
  const [year, month, day] = data.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

function minutosDoHorario(value: string) {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

function gerarSlotsDisponibilidade(
  funcionamento: HorarioFuncionamento,
  intervalo: number,
) {
  if (!funcionamento) {
    return [];
  }

  const slots: string[] = [];
  const abertura = minutosDoHorario(funcionamento.abertura);
  const ultimoInicio = minutosDoHorario(funcionamento.fechamento);

  for (
    let minutos = abertura;
    minutos <= ultimoInicio;
    minutos += intervalo
  ) {
    const hour = Math.floor(minutos / 60);
    const minute = minutos % 60;

    slots.push(
      `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
    );
  }

  return slots;
}

export type ResultadoBuscaAgendamentoAgenda = {
  id: number;
  clienteId: number;
  clienteNome: string;
  clienteTelefone: string;
  clienteWhatsapp: string | null;
  procedimento: string;
  data: string;
  dataAgenda: string;
  status: string;
  profissionalId: number | null;
  profissionalNome: string | null;
};

export async function buscarAgendamentosAgendaPorClientes(
  clienteIds: number[],
): Promise<ResultadoBuscaAgendamentoAgenda[]> {
  await requirePermission("agenda.visualizar");

  const ids = Array.from(
    new Set(
      clienteIds
        .map((id) => Number(id))
        .filter(
          (id) => Number.isInteger(id) && id > 0,
        ),
    ),
  ).slice(0, 8);

  if (ids.length === 0) {
    return [];
  }

  const agora = new Date();

  const select = {
    id: true,
    clienteId: true,
    procedimento: true,
    data: true,
    status: true,
    profissionalId: true,
    cliente: {
      select: {
        nome: true,
        telefone: true,
        whatsapp: true,
      },
    },
    profissional: {
      select: {
        nome: true,
      },
    },
  } as const;

  const porCliente = await Promise.all(
    ids.map(async (clienteId) => {
      const [proximos, anteriores] =
        await Promise.all([
          prisma.agendamento.findMany({
            where: {
              clienteId,
              data: { gte: agora },
              status: {
                notIn: ["Cancelado", "Cancelada"],
              },
            },
            select,
            orderBy: { data: "asc" },
            take: 5,
          }),

          prisma.agendamento.findMany({
            where: {
              clienteId,
              data: { lt: agora },
              status: {
                notIn: ["Cancelado", "Cancelada"],
              },
            },
            select,
            orderBy: { data: "desc" },
            take: 3,
          }),
        ]);

      return [...proximos, ...anteriores];
    }),
  );

  return porCliente.flat().map((agendamento) => ({
    id: agendamento.id,
    clienteId: agendamento.clienteId,
    clienteNome: agendamento.cliente.nome,
    clienteTelefone: agendamento.cliente.telefone,
    clienteWhatsapp: agendamento.cliente.whatsapp,
    procedimento: agendamento.procedimento,
    data: agendamento.data.toISOString(),
    dataAgenda: formatDateSaoPaulo(agendamento.data),
    status: agendamento.status,
    profissionalId: agendamento.profissionalId,
    profissionalNome:
      agendamento.profissional?.nome ?? null,
  }));
}

/**
 * DISPONIBILIDADE PUBLICA - usada pela pagina /agendar, que a cliente abre
 * pelo link do WhatsApp SEM login.
 *
 * Por ser publica, ela e deliberadamente limitada:
 *  - devolve APENAS os horarios livres, nunca os ocupados. Isso evita
 *    expor nome de cliente, motivo de bloqueio ou a rotina do estudio;
 *  - so aceita datas de hoje ate 60 dias a frente;
 *  - considera todas as profissionais ativas: se QUALQUER uma estiver
 *    livre naquele horario, ele aparece. Quem decide qual profissional
 *    vai atender e voce, na hora de confirmar.
 *
 * A regra de horario de funcionamento, bloqueios e intervalo entre
 * atendimentos e exatamente a mesma da agenda interna - reaproveita as
 * mesmas funcoes, entao nao ha risco de divergir do que voce ve no CRM.
 */
export async function listarHorariosPublicos(
  data: string,
  duracao = 60,
): Promise<string[]> {
  if (!data) return [];

  const hoje = new Date();
  const inicioHoje = new Date(
    hoje.getFullYear(),
    hoje.getMonth(),
    hoje.getDate(),
  );

  const dataAlvo = parseLocalDateTime(`${data}T00:00`);
  if (Number.isNaN(dataAlvo.getTime())) return [];

  const limite = addMinutes(inicioHoje, 60 * 24 * 60);
  if (dataAlvo < inicioHoje || dataAlvo > limite) return [];

  const [configuracaoClinica, profissionais] = await Promise.all([
    prisma.configuracaoClinica.findFirst({
      select: {
        horarioAtendimento: true,
        intervaloAgenda: true,
        intervaloEntreAtendimentos: true,
      },
    }),
    prisma.profissional.findMany({
      where: { status: "Ativa" },
      select: { id: true, area: true },
    }),
  ]);

  // Quem realmente atende Limpeza de Pele.
  //
  // Sem esse filtro, bastava UMA profissional livre para o horario aparecer -
  // e como a agenda de cilios/sobrancelhas costuma estar vazia, a pagina
  // mostrava o dia inteiro livre mesmo com a estetica lotada.
  //
  // *** E AQUI QUE SE MUDA QUEM ATENDE PELO LINK PUBLICO ***
  // Hoje considera quem tem "facial", "corporal" ou "estetica" na area.
  // Se ninguem casar, cai para todas as ativas, para a pagina nunca ficar
  // vazia por engano de cadastro.
  const AREAS_DO_LINK_PUBLICO = ["facial", "corporal", "estetica"];

  const normalizar = (valor?: string | null) =>
    (valor || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();

  const habilitadas = profissionais.filter((item) => {
    const area = normalizar(item.area);
    return AREAS_DO_LINK_PUBLICO.some((termo) => area.includes(termo));
  });

  const profissionaisDoLink =
    habilitadas.length > 0 ? habilitadas : profissionais;

  if (profissionaisDoLink.length === 0) return [];

  const intervaloEntreAtendimentos = Math.max(
    0,
    configuracaoClinica?.intervaloEntreAtendimentos ?? 30,
  );

  const configuracaoHorario = parseHorarioFuncionamento(
    configuracaoClinica?.horarioAtendimento,
    configuracaoClinica?.intervaloAgenda || 30,
  );

  const diaSemana = getDiaSemana(data);
  const funcionamento =
    diaSemana === 0
      ? configuracaoHorario.domingo
      : diaSemana === 6
        ? configuracaoHorario.sabado
        : configuracaoHorario.semana;

  const slots = gerarSlotsDisponibilidade(
    funcionamento,
    configuracaoHorario.intervalo,
  );

  if (slots.length === 0) return [];

  const inicioDia = parseLocalDateTime(`${data}T00:00`);
  const fimDia = addMinutes(inicioDia, 24 * 60);
  const idsProfissionais = profissionaisDoLink.map((item) => item.id);

  const [agendamentosDoDia, bloqueiosDoDia] = await Promise.all([
    prisma.agendamento.findMany({
      where: {
        profissionalId: { in: idsProfissionais },
        data: { gte: inicioDia, lt: fimDia },
        status: { notIn: ["Cancelado"] },
      },
      select: { profissionalId: true, data: true, duracao: true },
    }),
    prisma.bloqueioAgenda.findMany({
      where: {
        profissionalId: { in: idsProfissionais },
        data: { gte: inicioDia, lt: fimDia },
        status: "Ativo",
      },
      select: { profissionalId: true, data: true, duracao: true },
    }),
  ]);

  const agora = new Date();

  return slots.filter((hora) => {
    const inicioNovo = montarHorario(data, hora);
    const fimNovo = addMinutes(inicioNovo, duracao);

    // Nao oferece horario que ja passou.
    if (inicioNovo <= agora) return false;

    // Basta UMA profissional livre para o horario ser oferecido.
    return idsProfissionais.some((profissionalId) => {
      const ocupada = agendamentosDoDia.some((agendamento) => {
        if (agendamento.profissionalId !== profissionalId) return false;
        const inicioExistente = new Date(agendamento.data);
        const fimExistente = addMinutes(inicioExistente, agendamento.duracao);
        return inicioExistente < fimNovo && fimExistente > inicioNovo;
      });

      if (ocupada) return false;

      const bloqueada = bloqueiosDoDia.some((bloqueio) => {
        if (bloqueio.profissionalId !== profissionalId) return false;
        const inicioExistente = new Date(bloqueio.data);
        const fimExistente = addMinutes(inicioExistente, bloqueio.duracao);

        return (
          (inicioExistente < fimNovo && fimExistente > inicioNovo) ||
          conflitaComIntervaloEntreAtendimentos(
            inicioNovo,
            fimNovo,
            inicioExistente,
            fimExistente,
            intervaloEntreAtendimentos,
          )
        );
      });

      if (bloqueada) return false;

      const semIntervalo = agendamentosDoDia.some((agendamento) => {
        if (agendamento.profissionalId !== profissionalId) return false;
        const inicioExistente = new Date(agendamento.data);
        const fimExistente = addMinutes(inicioExistente, agendamento.duracao);

        return conflitaComIntervaloEntreAtendimentos(
          inicioNovo,
          fimNovo,
          inicioExistente,
          fimExistente,
          intervaloEntreAtendimentos,
        );
      });

      return !semIntervalo;
    });
  });
}

export type ResultadoHorariosLivres = {
  /** Hoje em Sao Paulo, "AAAA-MM-DD". */
  hojeISO: string;
  inicio: string;
  /** Primeiro dia da proxima busca ("Próxima semana"). */
  proximoInicio: string;
  duracao: number;
  dias: DiaHorariosLivres[];
  /** Feriados pulados no caminho. */
  fechados: { data: string; motivo: string }[];
};

/**
 * Horarios livres dos proximos 7 dias de atendimento de uma profissional,
 * para responder rapido quem pede "manha" ou "tarde". Uma consulta so ao
 * banco, e so quando a tela pede (nada roda sozinho).
 *
 * Livre = cabe a duracao inteira antes de fechar, nao bate em atendimento nem
 * bloqueio e respeita o intervalo entre atendimentos. Pula domingo/dia
 * fechado e feriado (ponto facultativo conta como dia normal) e horario que
 * ja passou.
 */
export async function buscarHorariosLivresSemana({
  profissionalId,
  duracao = 60,
  inicio,
  periodo = "qualquer",
}: {
  profissionalId: number;
  duracao?: number;
  inicio?: string;
  periodo?: PeriodoHorario;
}): Promise<ResultadoHorariosLivres> {
  await requirePermission("agenda.visualizar");

  const profissional = Number(profissionalId);
  if (!Number.isInteger(profissional) || profissional <= 0) {
    throw new Error("Escolha a profissional.");
  }
  const duracaoMin = Math.min(600, Math.max(15, Math.round(Number(duracao) || 60)));
  const hojeISO = formatDateSaoPaulo(new Date());
  const inicioISO =
    inicio && /^\d{4}-\d{2}-\d{2}$/.test(inicio) && inicio > hojeISO ? inicio : hojeISO;

  const configuracaoClinica = await prisma.configuracaoClinica.findFirst({
    select: {
      horarioAtendimento: true,
      intervaloAgenda: true,
      intervaloEntreAtendimentos: true,
    },
  });
  const intervaloEntre = Math.max(0, configuracaoClinica?.intervaloEntreAtendimentos ?? 30);
  const configuracaoHorario = parseHorarioFuncionamento(
    configuracaoClinica?.horarioAtendimento,
    configuracaoClinica?.intervaloAgenda || 30,
  );

  // Proximos 7 dias de atendimento (olha no maximo 3 semanas, nunca trava).
  const diasAtendimento: { data: string; funcionamento: NonNullable<HorarioFuncionamento> }[] = [];
  const fechados: { data: string; motivo: string }[] = [];
  let ultimoOlhado = inicioISO;
  for (let i = 0; i < 21 && diasAtendimento.length < 7; i += 1) {
    const data = somarDiasISO(inicioISO, i);
    ultimoOlhado = data;
    const diaSemana = getDiaSemana(data);
    const funcionamento =
      diaSemana === 0
        ? configuracaoHorario.domingo
        : diaSemana === 6
          ? configuracaoHorario.sabado
          : configuracaoHorario.semana;
    if (!funcionamento) continue;
    const feriado = feriadoDoDia(data);
    if (feriado && feriado.tipo !== "facultativo") {
      fechados.push({ data, motivo: feriado.nome });
      continue;
    }
    diasAtendimento.push({ data, funcionamento });
  }

  const proximoInicio = somarDiasISO(ultimoOlhado, 1);
  if (diasAtendimento.length === 0) {
    return { hojeISO, inicio: inicioISO, proximoInicio, duracao: duracaoMin, dias: [], fechados };
  }

  const inicioFaixa = parseLocalDateTime(`${diasAtendimento[0].data}T00:00`);
  const fimFaixa = parseLocalDateTime(
    `${somarDiasISO(diasAtendimento[diasAtendimento.length - 1].data, 1)}T00:00`,
  );

  const [agendamentos, bloqueios] = await Promise.all([
    prisma.agendamento.findMany({
      where: {
        profissionalId: profissional,
        data: { gte: inicioFaixa, lt: fimFaixa },
        status: { notIn: ["Cancelado"] },
      },
      select: {
        data: true,
        duracao: true,
        procedimento: true,
        preReserva: true,
        cliente: { select: { nome: true } },
      },
    }),
    prisma.bloqueioAgenda.findMany({
      where: {
        profissionalId: profissional,
        data: { gte: inicioFaixa, lt: fimFaixa },
        status: "Ativo",
      },
      select: { data: true, duracao: true, motivo: true },
    }),
  ]);

  // Ocupado de cada dia, ja com o intervalo entre atendimentos dos dois lados.
  const ocupadoPorDia = new Map<string, { inicio: number; fim: number }[]>();
  // O mesmo, para a tela: quem esta marcado e os bloqueios (em minutos do dia).
  const visivelPorDia = new Map<string, (OcupadoDoDia & { ini: number; fimMin: number })[]>();
  for (const item of [
    ...agendamentos.map((ag) => ({ ...ag, motivo: null as string | null })),
    ...bloqueios.map((bl) => ({ ...bl, procedimento: null as string | null, preReserva: null as string | null, cliente: null })),
  ]) {
    const inicioItem = new Date(item.data);
    const dia = formatDateSaoPaulo(inicioItem);
    const lista = ocupadoPorDia.get(dia) ?? [];
    lista.push({
      inicio: addMinutes(inicioItem, -intervaloEntre).getTime(),
      fim: addMinutes(inicioItem, (item.duracao || 0) + intervaloEntre).getTime(),
    });
    ocupadoPorDia.set(dia, lista);

    const ini = minutosDoHorario(formatHourMinute(inicioItem));
    const fimMin = ini + (item.duracao || 0);
    const hhmm = (minutos: number) =>
      `${String(Math.floor(minutos / 60)).padStart(2, "0")}:${String(minutos % 60).padStart(2, "0")}`;
    const visiveis = visivelPorDia.get(dia) ?? [];
    visiveis.push({
      ini,
      fimMin,
      inicio: hhmm(ini),
      fim: hhmm(fimMin),
      tipo: item.cliente ? "agendamento" : "bloqueio",
      titulo: item.cliente ? nomeCurto(item.cliente.nome) : item.motivo || "Bloqueado",
      detalhe: item.cliente
        ? `${item.procedimento || ""}${item.preReserva === "PENDENTE" ? " · pré-reserva" : ""}`
        : undefined,
    });
    visivelPorDia.set(dia, visiveis);
  }

  const agora = Date.now();
  const passo = Math.max(5, configuracaoHorario.intervalo || 30);
  // Almoco da agenda (Configuracoes): nao oferece horario que tire o almoco.
  const almoco = lerAlmoco(configuracaoClinica?.horarioAtendimento);
  const dias: DiaHorariosLivres[] = diasAtendimento.map(({ data, funcionamento }) => {
    const fechamento = minutosDoHorario(funcionamento.fechamento);
    const ocupados = ocupadoPorDia.get(data) ?? [];
    const visiveis = (visivelPorDia.get(data) ?? []).sort((a, b) => a.ini - b.ini);
    const horarios = gerarSlotsDisponibilidade(funcionamento, configuracaoHorario.intervalo).filter(
      (hora) => {
        if (!horaNoPeriodo(hora, periodo)) return false;
        if (minutosDoHorario(hora) + duracaoMin > fechamento) return false;
        const inicioNovo = montarHorario(data, hora).getTime();
        if (inicioNovo <= agora) return false;
        const fimNovo = inicioNovo + duracaoMin * 60_000;
        return ocupados.every((item) => !(item.inicio < fimNovo && item.fim > inicioNovo));
      },
    );
    // Almoco: vale nos dias marcados, se ainda nao houver bloqueio de almoco.
    const temBloqueioAlmoco = visiveis.some(
      (item) => item.tipo === "bloqueio" && /almo/i.test(item.titulo),
    );
    const cuidaAlmoco =
      almoco.ativo && almoco.dias.includes(getDiaSemana(data)) && !temBloqueioAlmoco;
    const ocupadosMin = visiveis.map((item) => ({ ini: item.ini, fim: item.fimMin }));
    const semAlmoco = cuidaAlmoco && !almocoCabe(ocupadosMin, almoco);
    if (cuidaAlmoco && !semAlmoco) {
      const comAlmoco = horarios.filter((hora) => {
        const ini = minutosDoHorario(hora);
        return almocoCabe([...ocupadosMin, { ini, fim: ini + duracaoMin }], almoco);
      });
      horarios.splice(0, horarios.length, ...comAlmoco);
    }
    // "Colado": o primeiro horario possivel depois de um atendimento/bloqueio,
    // ou o que termina logo antes do proximo. Encaixa sem deixar buraco.
    const colados = horarios.filter((hora) => {
      const ini = minutosDoHorario(hora);
      const fim = ini + duracaoMin;
      return visiveis.some(
        (item) =>
          (ini >= item.fimMin + intervaloEntre && ini < item.fimMin + intervaloEntre + passo) ||
          (fim + intervaloEntre <= item.ini && fim + intervaloEntre > item.ini - passo),
      );
    });
    return {
      data,
      horarios,
      semAlmoco,
      colados,
      ocupados: visiveis.map(({ inicio, fim, tipo, titulo, detalhe }) => ({ inicio, fim, tipo, titulo, detalhe })),
    };
  });

  return { hojeISO, inicio: inicioISO, proximoInicio, duracao: duracaoMin, dias, fechados };
}

export async function buscarDisponibilidadeAgenda({
  profissionalId,
  data,
  duracao = 60,
  ignoreId,
  ignoreBloqueioId,
  permitirEncaixeSemIntervalo = false,
}: {
  profissionalId?: number;
  data: string;
  duracao?: number;
  ignoreId?: number;
  ignoreBloqueioId?: number;
  permitirEncaixeSemIntervalo?: boolean;
}): Promise<HorarioDisponivelAgenda[]> {
  await requirePermission("agenda.visualizar");

  if (!profissionalId || !data) {
    return [];
  }

  const configuracaoClinica = await prisma.configuracaoClinica.findFirst({
    select: {
      horarioAtendimento: true,
      intervaloAgenda: true,
      intervaloEntreAtendimentos: true,
    },
  });

  const intervaloEntreAtendimentos = Math.max(
    0,
    configuracaoClinica?.intervaloEntreAtendimentos ?? 30,
  );

  const configuracaoHorario = parseHorarioFuncionamento(
    configuracaoClinica?.horarioAtendimento,
    configuracaoClinica?.intervaloAgenda || 30,
  );

  const diaSemana = getDiaSemana(data);
  const funcionamento =
    diaSemana === 0
      ? configuracaoHorario.domingo
      : diaSemana === 6
        ? configuracaoHorario.sabado
        : configuracaoHorario.semana;

  const slots = gerarSlotsDisponibilidade(
    funcionamento,
    configuracaoHorario.intervalo,
  );

  if (slots.length === 0) {
    return [];
  }

  const inicioDia = parseLocalDateTime(`${data}T00:00`);
  const fimDia = addMinutes(inicioDia, 24 * 60);

  const [agendamentosDoDia, bloqueiosDoDia] = await Promise.all([
    prisma.agendamento.findMany({
      where: {
        profissionalId,
        data: {
          gte: inicioDia,
          lt: fimDia,
        },
        status: {
          notIn: ["Cancelado"],
        },
        ...(ignoreId ? { id: { not: ignoreId } } : {}),
      },
      select: {
        id: true,
        data: true,
        duracao: true,
        cliente: {
          select: {
            nome: true,
          },
        },
      },
      orderBy: {
        data: "asc",
      },
    }),
    prisma.bloqueioAgenda.findMany({
      where: {
        profissionalId,
        data: {
          gte: inicioDia,
          lt: fimDia,
        },
        status: "Ativo",
        ...(ignoreBloqueioId ? { id: { not: ignoreBloqueioId } } : {}),
      },
      select: {
        id: true,
        data: true,
        duracao: true,
        motivo: true,
      },
      orderBy: {
        data: "asc",
      },
    }),
  ]);

  return slots.map((hora) => {
    const inicioNovo = montarHorario(data, hora);
    const fimNovo = addMinutes(inicioNovo, duracao);

    const conflitoAgendamento = agendamentosDoDia.find((agendamento) => {
      const inicioExistente = new Date(agendamento.data);
      const fimExistente = addMinutes(inicioExistente, agendamento.duracao);

      return inicioExistente < fimNovo && fimExistente > inicioNovo;
    });

    if (conflitoAgendamento) {
      const inicio = formatHourMinute(conflitoAgendamento.data);
      const fim = formatHourMinute(
        addMinutes(conflitoAgendamento.data, conflitoAgendamento.duracao),
      );

      return {
        hora,
        disponivel: false,
        motivo: `${conflitoAgendamento.cliente.nome} · ${inicio} às ${fim}`,
        tipo: "agendamento" as const,
      };
    }

    const conflitoBloqueio = bloqueiosDoDia.find((bloqueio) => {
      const inicioExistente = new Date(bloqueio.data);
      const fimExistente = addMinutes(inicioExistente, bloqueio.duracao);

      return inicioExistente < fimNovo && fimExistente > inicioNovo;
    });

    if (conflitoBloqueio) {
      const inicio = formatHourMinute(conflitoBloqueio.data);
      const fim = formatHourMinute(
        addMinutes(conflitoBloqueio.data, conflitoBloqueio.duracao),
      );

      return {
        hora,
        disponivel: false,
        motivo: `${conflitoBloqueio.motivo} · ${inicio} às ${fim}`,
        tipo: "bloqueio" as const,
      };
    }

    const conflitoIntervaloBloqueio = bloqueiosDoDia.find((bloqueio) => {
      const inicioExistente = new Date(bloqueio.data);
      const fimExistente = addMinutes(inicioExistente, bloqueio.duracao);

      return conflitaComIntervaloEntreAtendimentos(
        inicioNovo,
        fimNovo,
        inicioExistente,
        fimExistente,
        intervaloEntreAtendimentos,
      );
    });

    if (conflitoIntervaloBloqueio) {
      const inicioExistente = new Date(conflitoIntervaloBloqueio.data);
      const fimExistente = addMinutes(
        inicioExistente,
        conflitoIntervaloBloqueio.duracao,
      );

      const motivo = motivoIntervaloEntreAtendimentos({
        inicioNovo,
        fimNovo,
        inicioExistente,
        fimExistente,
        intervaloMinutos: intervaloEntreAtendimentos,
        clienteNome: `bloqueio "${conflitoIntervaloBloqueio.motivo}"`,
      });

      return {
        hora,
        disponivel: permitirEncaixeSemIntervalo,
        motivo,
        tipo: "intervalo" as const,
        encaixe: permitirEncaixeSemIntervalo,
      };
    }

    const conflitoIntervalo = agendamentosDoDia.find((agendamento) => {
      const inicioExistente = new Date(agendamento.data);
      const fimExistente = addMinutes(inicioExistente, agendamento.duracao);

      return conflitaComIntervaloEntreAtendimentos(
        inicioNovo,
        fimNovo,
        inicioExistente,
        fimExistente,
        intervaloEntreAtendimentos,
      );
    });

    if (conflitoIntervalo) {
      const inicioExistente = new Date(conflitoIntervalo.data);
      const fimExistente = addMinutes(
        inicioExistente,
        conflitoIntervalo.duracao,
      );
      const motivo = motivoIntervaloEntreAtendimentos({
        inicioNovo,
        fimNovo,
        inicioExistente,
        fimExistente,
        intervaloMinutos: intervaloEntreAtendimentos,
        clienteNome: conflitoIntervalo.cliente.nome,
      });

      return {
        hora,
        disponivel: permitirEncaixeSemIntervalo,
        motivo,
        tipo: "intervalo" as const,
        encaixe: permitirEncaixeSemIntervalo,
      };
    }

    return {
      hora,
      disponivel: true,
      tipo: "livre" as const,
    };
  });
}

/**
 * HISTORICO DE VISITAS NA BUSCA DA AGENDA
 *
 * Usada quando a pessoa busca uma cliente na Agenda e clica em
 * "Histórico de visitas". So roda nesse clique (nao na hora de digitar),
 * entao a busca continua leve: o historico de cada cliente so e carregado
 * se alguem realmente pedir para ver.
 *
 * Traz os atendimentos finalizados ("Atendido") e as faltas ("Faltou"),
 * do mais recente para o mais antigo.
 */
export type HistoricoVisitasCliente = {
  visitas: ResultadoBuscaAgendamentoAgenda[];
  totalAtendidas: number;
  totalFaltas: number;
};

export async function buscarHistoricoVisitasCliente(
  clienteId: number,
): Promise<HistoricoVisitasCliente> {
  await requirePermission("agenda.visualizar");

  const id = Number(clienteId);

  if (!Number.isInteger(id) || id <= 0) {
    return { visitas: [], totalAtendidas: 0, totalFaltas: 0 };
  }

  const [agendamentos, totalAtendidas, totalFaltas] = await Promise.all([
    prisma.agendamento.findMany({
      where: {
        clienteId: id,
        status: { in: ["Atendido", "Faltou"] },
      },
      select: {
        id: true,
        clienteId: true,
        procedimento: true,
        data: true,
        status: true,
        profissionalId: true,
        cliente: {
          select: { nome: true, telefone: true, whatsapp: true },
        },
        profissional: {
          select: { nome: true },
        },
      },
      orderBy: { data: "desc" },
      take: 200,
    }),
    prisma.agendamento.count({
      where: { clienteId: id, status: "Atendido" },
    }),
    prisma.agendamento.count({
      where: { clienteId: id, status: "Faltou" },
    }),
  ]);

  return {
    totalAtendidas,
    totalFaltas,
    visitas: agendamentos.map((agendamento) => ({
      id: agendamento.id,
      clienteId: agendamento.clienteId,
      clienteNome: agendamento.cliente.nome,
      clienteTelefone: agendamento.cliente.telefone,
      clienteWhatsapp: agendamento.cliente.whatsapp,
      procedimento: agendamento.procedimento,
      data: agendamento.data.toISOString(),
      dataAgenda: formatDateSaoPaulo(agendamento.data),
      status: agendamento.status,
      profissionalId: agendamento.profissionalId,
      profissionalNome: agendamento.profissional?.nome ?? null,
    })),
  };
}
