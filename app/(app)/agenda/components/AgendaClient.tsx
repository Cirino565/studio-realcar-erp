/* eslint-disable react-hooks/set-state-in-effect */
"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { CalendarDays, Clock3, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { produtosEKitsDaAgenda } from "@/actions/finalizar-agenda.actions";

// As janelas grandes (detalhes, novo horario, finalizar...) nao vem junto com
// a Agenda: carregam logo depois que ela aparece na tela, sem atrasar a abertura.
const carregarDetalhes = () => import("./AppointmentDetailsModal");
const carregarNovo = () => import("./NovoAgendamentoModal");
const carregarFinalizar = () => import("./FinalizarAtendimentoModal");
const carregarMensagem = () => import("./AppointmentMessageModal");
const carregarHorariosLivres = () => import("./HorariosLivresModal");
const AppointmentDetailsModal = dynamic(carregarDetalhes, { ssr: false });
const NovoAgendamentoModal = dynamic(carregarNovo, { ssr: false });
const FinalizarAtendimentoModal = dynamic(carregarFinalizar, { ssr: false });
const AppointmentMessageModal = dynamic(carregarMensagem, { ssr: false });
const HorariosLivresModal = dynamic(carregarHorariosLivres, { ssr: false });
import type { KitVendaOption, ProdutoVendaOption } from "@/lib/vendas.types";

import AgendaCalendar, { type NovoHorarioPayload } from "./AgendaCalendar";
import AgendaSearch from "./AgendaSearch";
import type {
  AppointmentDetails,
  ClienteAtendimentoDetalhes,
} from "./AppointmentDetailsModal";
import type {
  AtendimentoFinalizadoPayload,
  FormaPagamentoFinalizacao,
  PacoteAbertoFinalizacao,
} from "./FinalizarAtendimentoModal";
import ParaRemarcarPainel from "./ParaRemarcarPainel";
import type { HorarioLivreParaAgendar } from "./HorariosLivresModal";
import PreReservasPainel from "./PreReservasPainel";
import ProximoHorarioEscolha, { type TipoProximoHorario } from "./ProximoHorarioEscolha";
import type { PreReservasDaAgenda } from "@/lib/pre-reserva-lista";
import type { RemarcacaoPendente } from "@/lib/remarcacao";
import type { PresenteAniversarioAviso } from "@/components/aniversario/AvisoPresenteAniversario";
import {
  lerProcedimentosExtras,
  type ProcedimentoExtraAgenda,
} from "@/lib/procedimentos-extras";

type ClienteAgenda = {
  id: number;
  nome: string;
  telefone: string;
  whatsapp: string | null;
  areaEstetica: boolean;
  areaCilios: boolean;
};

type ProfissionalAgenda = {
  id: number;
  nome: string;
  area: string | null;
  cor: string;
  status: string;
};

type OrigemClienteAgenda = {
  id: number;
  nome: string;
};

type ServicoAgenda = {
  id: number;
  nome: string;
  categoria: string | null;
  duracaoPadrao: number;
  valorPadrao: number;
  custoPadrao: number;
};

type AgendamentoAgenda = AppointmentDetails;

type BloqueioAgenda = {
  id: number;
  profissionalId: number;
  data: string;
  duracao: number;
  motivo: string;
  observacoes: string | null;
  status: string;
  serieId?: string | null;
  recorrenciaTipo?: string | null;
  recorrenciaIntervalo?: number | null;
  recorrenciaIndice?: number | null;
  recorrenciaTotal?: number | null;
  createdAt?: string;
  updatedAt?: string;
  profissional: ProfissionalAgenda;
};

type NovoAgendamentoPayload = NovoHorarioPayload & {
  procedimentosExtras?: ProcedimentoExtraAgenda[];
  agendamentoId?: number;
  bloqueioId?: number;
  modo?: "novo" | "retorno" | "edicao" | "edicao_bloqueio";
  tipoAtendimento?: "agendamento" | "bloqueio";
  motivoBloqueio?: string;
  serieId?: string | null;
  recorrenciaTipo?: string | null;
  recorrenciaIndice?: number | null;
  recorrenciaTotal?: number | null;
  clienteId?: number;
  procedimento?: string;
  duracao?: number;
  valor?: number;
  status?: string;
  observacoes?: string;
  sinalPago?: boolean;
  valorSinal?: number;
  semMensagemAutomatica?: boolean;
  naturezaAtendimento?: "PROCEDIMENTO" | "RETORNO";
  agendamentoOrigemId?: number | null;
  preReserva?: boolean;
};

type Props = {
  clientes: ClienteAgenda[];
  agendamentos: AgendamentoAgenda[];
  bloqueios: BloqueioAgenda[];
  profissionais: ProfissionalAgenda[];
  origensCliente: OrigemClienteAgenda[];
  servicos: ServicoAgenda[];
  /** Nao vem mais com a pagina: carrega ao tocar em Finalizar. */
  produtos?: ProdutoVendaOption[];
  kits?: KitVendaOption[];
  formasPagamento: FormaPagamentoFinalizacao[];
  pacotesAbertos: PacoteAbertoFinalizacao[];
  presentesAniversario?: PresenteAniversarioAviso[];
  podeAutorizarEstoqueNegativo: boolean;
  areaPadraoAgendamento: "estetica" | "cilios" | null;
  initialDate: string;
  initialProfissionalFiltro: string;
  initialClienteId?: string | null;
  initialAgendamentoId?: string | null;
  initialView: "day" | "week";
  horarioAtendimento?: string | null;
  intervaloEntreAtendimentos: number;
  sinalPadrao?: number;
  podeEditarCliente: boolean;
  podeRegistrarEvolucao: boolean;
  driveConfigurado?: boolean;
  // Clientes que desmarcaram e ainda nao tem nova data (lista "Para remarcar").
  remarcacoesPendentes?: RemarcacaoPendente[];
  // Pre-reservas dos proximos 7 dias ainda sem confirmacao.
  preReservas?: PreReservasDaAgenda;
};

function parseLocalDate(value: string) {
  const [year, month, day] = value.split("-").map(Number);

  if (!year || !month || !day) {
    return new Date();
  }

  return new Date(year, month - 1, day);
}

function toDateInput(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function toSaoPauloDateInput(value: Date | string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: "America/Sao_Paulo",
  }).formatToParts(new Date(value));

  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;

  if (!year || !month || !day) return "";

  return `${year}-${month}-${day}`;
}

function toTimeInput(value: Date | string) {
  const parts = new Intl.DateTimeFormat("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "America/Sao_Paulo",
  }).formatToParts(new Date(value));

  const hour = parts.find((part) => part.type === "hour")?.value || "00";
  const minute = parts.find((part) => part.type === "minute")?.value || "00";

  return `${hour}:${minute}`;
}

function normalizarTextoSimples(value?: string | null) {
  return (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

function formatarDataCurta(value: Date | string) {
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "America/Sao_Paulo",
  }).format(new Date(value));
}

// Procedimentos fechados DURANTE a finalização (ex.: veio fazer
// Microagulhamento e fechou um Jato de Plasma na hora) continuam sendo
// registros próprios - é isso que garante evolução clínica e relatórios
// separados. Mas na AGENDA eles aparecem dentro do atendimento principal,
// sem ocupar outro horário e sem ficar por cima da próxima cliente.
const MARCADOR_PROCEDIMENTO_ADICIONAL = "Fechado durante o atendimento de ";

function diaSaoPauloAgenda(valor: string) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(valor));
}

function ehProcedimentoAdicional(item: AgendamentoAgenda) {
  return (
    item.status === "Atendido" &&
    Boolean(item.observacoes?.startsWith(MARCADOR_PROCEDIMENTO_ADICIONAL))
  );
}

function agruparProcedimentosAdicionais(lista: AgendamentoAgenda[]) {
  const adicionaisPorPrincipal = new Map<number, AgendamentoAgenda[]>();
  const principalDoAdicional = new Map<number, number>();

  const principais = lista.filter(
    (item) => item.status === "Atendido" && !ehProcedimentoAdicional(item),
  );

  for (const adicional of lista) {
    if (!ehProcedimentoAdicional(adicional)) continue;

    const dia = diaSaoPauloAgenda(adicional.data);
    const inicio = new Date(adicional.data).getTime();
    const texto = adicional.observacoes || "";

    const candidatos = principais.filter(
      (principal) =>
        principal.clienteId === adicional.clienteId &&
        diaSaoPauloAgenda(principal.data) === dia &&
        new Date(principal.data).getTime() <= inicio,
    );

    if (candidatos.length === 0) continue;

    const pontuar = (principal: AgendamentoAgenda) =>
      (texto.startsWith(
        `${MARCADOR_PROCEDIMENTO_ADICIONAL}${principal.procedimento} em`,
      )
        ? 2
        : 0) + (principal.profissionalId === adicional.profissionalId ? 1 : 0);

    candidatos.sort(
      (a, b) =>
        pontuar(b) - pontuar(a) ||
        new Date(b.data).getTime() - new Date(a.data).getTime(),
    );

    const principal = candidatos[0];
    const doPrincipal = adicionaisPorPrincipal.get(principal.id) || [];
    doPrincipal.push(adicional);
    adicionaisPorPrincipal.set(principal.id, doPrincipal);
    principalDoAdicional.set(adicional.id, principal.id);
  }

  for (const adicionais of adicionaisPorPrincipal.values()) {
    adicionais.sort(
      (a, b) => new Date(a.data).getTime() - new Date(b.data).getTime(),
    );
  }

  const naGrade = lista
    .filter((item) => !principalDoAdicional.has(item.id))
    .map((item) => {
      const adicionais = adicionaisPorPrincipal.get(item.id);
      if (!adicionais) return item;

      return {
        ...item,
        procedimento: [
          item.procedimento,
          ...adicionais.map((adicional) => adicional.procedimento),
        ].join(" + "),
        valor:
          item.valor +
          adicionais.reduce((total, adicional) => total + adicional.valor, 0),
      };
    });

  return { naGrade, adicionaisPorPrincipal, principalDoAdicional };
}

export default function AgendaClient({
  clientes,
  agendamentos,
  bloqueios,
  profissionais,
  origensCliente,
  servicos,
  produtos: produtosIniciais,
  kits: kitsIniciais,
  formasPagamento,
  pacotesAbertos,
  presentesAniversario = [],
  podeAutorizarEstoqueNegativo,
  areaPadraoAgendamento,
  initialDate,
  initialProfissionalFiltro,
  initialClienteId,
  initialAgendamentoId,
  initialView,
  horarioAtendimento,
  intervaloEntreAtendimentos,
  sinalPadrao = 30,
  podeEditarCliente,
  podeRegistrarEvolucao,
  driveConfigurado,
  remarcacoesPendentes = [],
  preReservas,
}: Props) {
  const [selectedDate, setSelectedDate] = useState(() =>
    parseLocalDate(initialDate),
  );

  const [profissionalFiltro, setProfissionalFiltro] = useState(
    initialProfissionalFiltro || "todas",
  );

  const [novoHorario, setNovoHorario] =
    useState<NovoAgendamentoPayload | null>(() =>
      initialClienteId
        ? {
            clienteId: Number(initialClienteId),
            data: initialDate,
            hora: "09:00",
            status: "Agendado",
          }
        : null,
    );

  const [agendamentosAtuais, setAgendamentosAtuais] =
    useState<AgendamentoAgenda[]>(agendamentos);

  useEffect(() => {
    setAgendamentosAtuais(agendamentos);
  }, [agendamentos]);

  const agendaAgrupada = useMemo(
    () => agruparProcedimentosAdicionais(agendamentosAtuais),
    [agendamentosAtuais],
  );

  // Se o link pedir para focar um procedimento extra, foca o atendimento
  // principal, que é o que aparece na agenda.
  const focoNaGrade = useMemo(() => {
    if (!initialAgendamentoId) return initialAgendamentoId;
    const principal = agendaAgrupada.principalDoAdicional.get(
      Number(initialAgendamentoId),
    );
    return principal ? String(principal) : initialAgendamentoId;
  }, [initialAgendamentoId, agendaAgrupada]);

  // O cartão da agenda mostra "A + B" e a soma dos valores; ao clicar,
  // abre o atendimento principal com os dados originais dele.
  function registroOriginal(item: AgendamentoAgenda) {
    return agendamentosAtuais.find((atual) => atual.id === item.id) ?? item;
  }

  const [selectedAppointment, setSelectedAppointment] =
    useState<AgendamentoAgenda | null>(null);

  // Voltou da ficha da cliente ("Ver ficha e histórico"): abre de novo o
  // atendimento que estava aberto e tira o aviso do endereco.
  const [reabriuDaFicha, setReabriuDaFicha] = useState(false);
  useEffect(() => {
    if (reabriuDaFicha) return;
    setReabriuDaFicha(true);
    try {
      const url = new URL(window.location.href);
      const aberto = Number(url.searchParams.get("aberto"));
      if (!aberto) return;
      url.searchParams.delete("aberto");
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}`);
      const item = agendamentosAtuais.find((atual) => atual.id === aberto);
      if (item) setSelectedAppointment(item);
    } catch {
      // nada: a agenda abre normal
    }
  }, [reabriuDaFicha, agendamentosAtuais]);

  const [messageAppointment, setMessageAppointment] =
    useState<AgendamentoAgenda | null>(null);

  const [finishAppointment, setFinishAppointment] =
    useState<AgendamentoAgenda | null>(null);

  // Produtos e kits: so quando alguem abre "Finalizar" (uma vez por tela).
  const [produtosEKits, setProdutosEKits] = useState<{
    produtos: ProdutoVendaOption[];
    kits: KitVendaOption[];
  } | null>(produtosIniciais && kitsIniciais ? { produtos: produtosIniciais, kits: kitsIniciais } : null);
  const precisaProdutos = Boolean(finishAppointment) && !produtosEKits;
  useEffect(() => {
    if (!precisaProdutos) return;
    let ativo = true;
    produtosEKitsDaAgenda()
      .then((resultado) => {
        if (ativo) setProdutosEKits(resultado as { produtos: ProdutoVendaOption[]; kits: KitVendaOption[] });
      })
      .catch(() => undefined);
    return () => {
      ativo = false;
    };
  }, [precisaProdutos]);
  // As janelas carregam logo apos a Agenda aparecer (detalhes primeiro).
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void carregarDetalhes()
        .then(() => Promise.all([carregarNovo(), carregarFinalizar(), carregarMensagem(), carregarHorariosLivres()]))
        .catch(() => undefined);
    }, 300);
    return () => window.clearTimeout(timer);
  }, []);

  // Ja deixa pronto quando o celular estiver parado (o Finalizar abre cheio).
  useEffect(() => {
    if (produtosEKits) return;
    const pedir = () => {
      produtosEKitsDaAgenda()
        .then((resultado) => setProdutosEKits((atual) => atual ?? (resultado as { produtos: ProdutoVendaOption[]; kits: KitVendaOption[] })))
        .catch(() => undefined);
    };
    const temIdle = typeof window !== "undefined" && "requestIdleCallback" in window;
    const id = temIdle
      ? (window as Window & { requestIdleCallback: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback(pedir, { timeout: 8000 })
      : window.setTimeout(pedir, 4000);
    return () => {
      if (temIdle) (window as Window & { cancelIdleCallback: (id: number) => void }).cancelIdleCallback(id);
      else window.clearTimeout(id);
    };
    // so uma vez, ao abrir a Agenda
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const profissionaisVisiveis = useMemo(() => {
    if (profissionalFiltro === "todas") {
      return profissionais;
    }

    return profissionais.filter(
      (profissional) => String(profissional.id) === String(profissionalFiltro),
    );
  }, [profissionais, profissionalFiltro]);

  function handleDateChange(date: Date) {
    setSelectedDate(date);
  }

  function handleProfissionalFiltroChange(value: string) {
    setProfissionalFiltro(value);

    const dataAtual = toDateInput(selectedDate);
    const profissional = value !== "todas" ? `&profissional=${value}` : "";
    const view = initialView === "week" ? "&view=week" : "";

    window.history.replaceState(
      null,
      "",
      `/agenda?data=${dataAtual}${profissional}${view}`,
    );
  }

  function abrirNovoHorario(payload: NovoHorarioPayload) {
    setNovoHorario({
      ...payload,
      modo: "novo",
      tipoAtendimento: "agendamento",
    });
  }

  // "Horários livres": ao escolher um horario, abre o novo agendamento ja preenchido.
  const [horariosLivresAberto, setHorariosLivresAberto] = useState(false);

  function agendarHorarioLivre(horario: HorarioLivreParaAgendar) {
    setHorariosLivresAberto(false);
    setNovoHorario({
      modo: "novo",
      tipoAtendimento: "agendamento",
      data: horario.data,
      hora: horario.hora,
      profissionalId: horario.profissionalId,
      procedimento: horario.procedimento,
      duracao: horario.duracao,
      status: "Agendado",
    });
  }

  // "Agendar" na lista Para remarcar: abre um novo horario ja com a cliente e o
  // procedimento. Ao salvar, o sistema tira ela da lista (e leva o sinal guardado).
  function abrirRemarcacao(pendente: RemarcacaoPendente) {
    // Nunca sugere uma data que ja passou.
    const hojeRemarcar = toDateInput(new Date());
    const diaVisto = toDateInput(selectedDate);
    setSelectedAppointment(null);
    setNovoHorario({
      modo: "novo",
      tipoAtendimento: "agendamento",
      data: diaVisto < hojeRemarcar ? hojeRemarcar : diaVisto,
      hora: toTimeInput(pendente.data),
      profissionalId: pendente.profissionalId || undefined,
      clienteId: pendente.clienteId,
      procedimento: pendente.procedimento,
      duracao: pendente.duracao || 60,
      naturezaAtendimento: pendente.naturezaAtendimento,
      agendamentoOrigemId: pendente.agendamentoOrigemId,
      valor: pendente.naturezaAtendimento === "RETORNO" ? 0 : undefined,
      status: "Agendado",
      sinalPago: false,
      observacoes: `Remarcação do horário de ${formatarDataCurta(pendente.data)}.`,
    });
  }

  function abrirEdicaoBloqueio(bloqueio: BloqueioAgenda) {
    setNovoHorario({
      bloqueioId: bloqueio.id,
      modo: "edicao_bloqueio",
      tipoAtendimento: "bloqueio",
      data: toSaoPauloDateInput(bloqueio.data),
      hora: toTimeInput(bloqueio.data),
      profissionalId: bloqueio.profissionalId,
      duracao: bloqueio.duracao || 60,
      motivoBloqueio: bloqueio.motivo,
      serieId: bloqueio.serieId,
      recorrenciaTipo: bloqueio.recorrenciaTipo,
      recorrenciaIndice: bloqueio.recorrenciaIndice,
      recorrenciaTotal: bloqueio.recorrenciaTotal,
      observacoes: bloqueio.observacoes || "",
    });
  }

  function abrirWhatsApp(appointment: AgendamentoAgenda) {
    setSelectedAppointment(null);
    setMessageAppointment(appointment);
  }

  function abrirEdicao(appointment: AgendamentoAgenda) {
    setSelectedAppointment(null);

    setNovoHorario({
      agendamentoId: appointment.id,
      modo: "edicao",
      data: toSaoPauloDateInput(appointment.data),
      hora: toTimeInput(appointment.data),
      profissionalId: appointment.profissionalId || undefined,
      clienteId: appointment.clienteId,
      procedimento: appointment.procedimento,
      procedimentosExtras: lerProcedimentosExtras(appointment.procedimentosExtras),
      duracao: appointment.duracao || 60,
      valor: appointment.valor || 0,
      status: appointment.status,
      sinalPago: appointment.sinalPago,
      valorSinal: appointment.valorSinal,
      semMensagemAutomatica: Boolean(appointment.semMensagemAutomatica),
      naturezaAtendimento: appointment.naturezaAtendimento,
      agendamentoOrigemId: appointment.agendamentoOrigemId,
      serieId: appointment.serieId,
      recorrenciaTipo: appointment.recorrenciaTipo,
      recorrenciaIndice: appointment.recorrenciaIndice,
      recorrenciaTotal: appointment.recorrenciaTotal,
      observacoes: appointment.observacoes || "",
      // Editando uma pre-reserva: mostra a escolha para marcar que confirmou.
      preReserva: appointment.preReserva === "PENDENTE" ? true : undefined,
    });
  }

  // "Agendar proximo" sem saber o tipo: pergunta antes (procedimento pago ou
  // retorno sem custo), em vez de abrir sempre como retorno.
  const [escolhaProximo, setEscolhaProximo] = useState<AgendamentoAgenda | null>(null);

  function abrirFinalizacao(appointment: AgendamentoAgenda) {
    setSelectedAppointment(null);
    setFinishAppointment(appointment);
  }

  function abrirReagendamento(
    appointment: AgendamentoAgenda,
    opcoes?: {
      procedimento?: string;
      duracao?: number;
      observacoes?: string;
      tipo?: TipoProximoHorario;
    },
  ) {
    // Cancelado ou faltou: "Remarcar" - novo horario igual ao que foi perdido
    // (mesmo procedimento, retorno continua retorno). O antigo fica no
    // historico e, se estava em "Para remarcar", sai da lista ao salvar.
    const statusAtual = (appointment.status || "").trim().toLowerCase();
    if (statusAtual === "cancelado" || statusAtual === "faltou") {
      const hojeInput = toDateInput(new Date());
      const selecionadoInput = toDateInput(selectedDate);
      setSelectedAppointment(null);
      setFinishAppointment(null);
      setNovoHorario({
        modo: "novo",
        tipoAtendimento: "agendamento",
        data: selecionadoInput < hojeInput ? hojeInput : selecionadoInput,
        hora: toTimeInput(appointment.data),
        profissionalId: appointment.profissionalId || undefined,
        clienteId: appointment.clienteId,
        procedimento: appointment.procedimento,
        procedimentosExtras: lerProcedimentosExtras(appointment.procedimentosExtras),
        duracao: appointment.duracao || 60,
        naturezaAtendimento: appointment.naturezaAtendimento,
        agendamentoOrigemId: appointment.agendamentoOrigemId,
        valor: appointment.naturezaAtendimento === "RETORNO" ? 0 : appointment.valor || 0,
        status: "Agendado",
        sinalPago: false,
        observacoes: `Remarcação do horário de ${formatarDataCurta(appointment.data)}.`,
      });
      return;
    }

    const dataBase = new Date(appointment.data);

    // Depois de uma AVALIACAO, o que vem em seguida quase sempre e o
    // procedimento de verdade (pago) - nao um retorno. Depois de um
    // procedimento, ai sim o normal e o retorno de acompanhamento.
    //
    // O formulario abre ja no tipo mais provavel, mas tudo continua
    // editavel antes de salvar.
    const veioDeAvaliacao = normalizarTextoSimples(
      appointment.procedimento,
    ).includes("avaliacao");

    const servicoDoProcedimento = servicos.find(
      (item) =>
        normalizarTextoSimples(item.nome) ===
        normalizarTextoSimples(appointment.procedimento),
    );

    const dataSugerida = new Date(dataBase);
    // Apos avaliacao a sessao costuma ser logo em seguida (sugere 7 dias);
    // apos procedimento, o retorno costuma ser mais espacado (30 dias).
    dataSugerida.setDate(dataSugerida.getDate() + (veioDeAvaliacao ? 7 : 30));

    setSelectedAppointment(null);
    setFinishAppointment(null);

    if (veioDeAvaliacao) {
      setNovoHorario({
        modo: "novo",
        data: toSaoPauloDateInput(dataSugerida),
        hora: toTimeInput(dataBase),
        profissionalId: appointment.profissionalId || undefined,
        clienteId: appointment.clienteId,
        procedimento: "",
        duracao: servicoDoProcedimento?.duracaoPadrao || 60,
        valor: 0,
        status: "Agendado",
        sinalPago: false,
        naturezaAtendimento: "PROCEDIMENTO",
        preReserva: false,
      });

      return;
    }

    // Sessao de pacote ja vem com o procedimento: segue direto (ja pago).
    // Sem tipo escolhido: pergunta primeiro.
    if (!opcoes?.procedimento && !opcoes?.tipo) {
      setSelectedAppointment(null);
      setFinishAppointment(null);
      setEscolhaProximo(appointment);
      return;
    }

    // Novo procedimento (pago), combinado no fim do atendimento: pre-reserva.
    if (opcoes?.tipo === "procedimento") {
      setNovoHorario({
        modo: "novo",
        tipoAtendimento: "agendamento",
        data: toSaoPauloDateInput(dataSugerida),
        hora: toTimeInput(dataBase),
        profissionalId: appointment.profissionalId || undefined,
        clienteId: appointment.clienteId,
        procedimento: appointment.procedimento,
        duracao: servicoDoProcedimento?.duracaoPadrao || appointment.duracao || 60,
        valor: servicoDoProcedimento?.valorPadrao || 0,
        status: "Agendado",
        sinalPago: false,
        naturezaAtendimento: "PROCEDIMENTO",
        observacoes: `Combinado no atendimento de ${formatarDataCurta(appointment.data)}.`,
        preReserva: true,
      });
      return;
    }

    setNovoHorario({
      modo: "retorno",
      data: toSaoPauloDateInput(dataSugerida),
      hora: toTimeInput(dataBase),
      profissionalId: appointment.profissionalId || undefined,
      clienteId: appointment.clienteId,
      procedimento: opcoes?.procedimento || appointment.procedimento,
      duracao: opcoes?.duracao || appointment.duracao || 60,
      valor: 0,
      status: "Agendado",
      sinalPago: false,
      naturezaAtendimento: "RETORNO",
      agendamentoOrigemId: appointment.id,
      observacoes:
        opcoes?.observacoes ||
        `Retorno referente ao atendimento de ${formatarDataCurta(
          appointment.data,
        )}.`,
      // Retorno (revisao sem custo ou sessao de pacote) ja sai marcado de
      // verdade. Pre-reserva fica para o novo procedimento pago combinado
      // no fim do atendimento (ex.: a proxima limpeza de pele).
      preReserva: false,
    });
  }

  function atualizarClienteNoFluxo(cliente: ClienteAtendimentoDetalhes) {
    setAgendamentosAtuais((atuais) =>
      atuais.map((item) =>
        item.clienteId === cliente.id
          ? { ...item, cliente: { ...item.cliente, ...cliente } }
          : item,
      ),
    );

    setSelectedAppointment((atual) =>
      atual && atual.clienteId === cliente.id
        ? { ...atual, cliente: { ...atual.cliente, ...cliente } }
        : atual,
    );
  }

  function marcarEvolucaoConcluida(agendamentoId: number) {
    const atualizado = {
      evolucaoStatus: "CONCLUIDA",
      evolucaoPendenteDesde: null,
      evolucaoRegistradaEm: new Date().toISOString(),
    };

    setAgendamentosAtuais((atuais) =>
      atuais.map((item) =>
        item.id === agendamentoId ? { ...item, ...atualizado } : item,
      ),
    );

    setSelectedAppointment((atual) =>
      atual?.id === agendamentoId ? { ...atual, ...atualizado } : atual,
    );
  }

  function marcarAtendimentoFinalizado(payload: AtendimentoFinalizadoPayload) {
    const atualizado = {
      status: "Atendido",
      statusAntesAtendimento: null,
      procedimento: payload.procedimento,
      valor: payload.valor,
      evolucaoStatus: payload.evolucaoRegistrada ? "CONCLUIDA" : "PENDENTE",
      evolucaoPendenteDesde: payload.evolucaoRegistrada
        ? null
        : payload.dataAtendimento,
      evolucaoRegistradaEm: payload.evolucaoRegistrada
        ? payload.dataAtendimento
        : null,
      updatedAt: payload.dataAtendimento,
    };

    setAgendamentosAtuais((atuais) =>
      atuais.map((item) =>
        item.id === payload.agendamentoId ? { ...item, ...atualizado } : item,
      ),
    );

    setSelectedAppointment((atual) =>
      atual?.id === payload.agendamentoId
        ? { ...atual, ...atualizado }
        : atual,
    );

  }

  return (
    <div className="w-full max-w-full overflow-x-hidden pb-6 lg:overflow-visible lg:pb-0">
      <div className="w-full max-w-full min-w-0">
        {profissionais.length === 0 ? (
          <section className="premium-card mx-0 p-4 sm:p-7">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="inline-flex items-center gap-2 rounded-full border border-violet-300/20 bg-violet-400/10 px-3 py-1 text-xs font-semibold text-violet-100">
                  <CalendarDays size={14} />
                  Agenda
                </div>

                <h1 className="mt-4 text-xl font-semibold tracking-tight text-white sm:text-2xl">
                  Nenhuma profissional ativa cadastrada
                </h1>

                <p className="mt-2 text-sm leading-6 text-slate-400">
                  Cadastre uma profissional ativa nas configurações para a
                  agenda exibir os horários.
                </p>
              </div>

              <Button asChild className="w-full sm:w-auto">
                <a href="/agenda/novo">
                  <Plus size={16} />
                  Novo agendamento
                </a>
              </Button>
            </div>
          </section>
        ) : (
          <>
            {/* Busca e "Horarios livres" na mesma linha: no celular sobra
                mais tela para a agenda. */}
            <div className="mb-2 flex items-center gap-2 sm:mb-3">
            <div className="min-w-0 flex-1">
            <AgendaSearch
              clientes={clientes}
              onSelect={(resultado) => {
                const params = new URLSearchParams({
                  data: resultado.dataAgenda,
                  agendamentoId: String(resultado.id),
                  view: "day",
                });

                if (resultado.profissionalId) {
                  params.set(
                    "profissional",
                    String(resultado.profissionalId),
                  );
                }

                window.location.assign(
                  `/agenda?${params.toString()}`,
                );
              }}
            />
            </div>
              <button
                type="button"
                onClick={() => setHorariosLivresAberto(true)}
                aria-label="Horários livres"
                className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-violet-200 bg-white px-3 text-sm font-semibold text-violet-700 shadow-sm hover:bg-violet-50 dark:border-violet-400/30 dark:bg-violet-500/10 dark:text-violet-100"
              >
                <Clock3 size={16} />
                <span className="sm:hidden">Livres</span>
                <span className="hidden sm:inline">Horários livres</span>
              </button>
            </div>

            <ParaRemarcarPainel
              pendentes={remarcacoesPendentes}
              onAgendar={abrirRemarcacao}
            />

            {preReservas ? (
              <PreReservasPainel
                itens={preReservas.itens}
                modelo={preReservas.modelo}
                clinica={preReservas.clinica}
                onAbrir={(id) => {
                  const item = preReservas.itens.find((atual) => atual.id === id);
                  if (!item) return;
                  const dia = new Date(item.data).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
                  window.location.href = `/agenda?data=${dia}&agendamentoId=${id}`;
                }}
              />
            ) : null}

            <AgendaCalendar
            selectedDate={selectedDate}
            onDateChange={handleDateChange}
            profissionalFiltro={profissionalFiltro}
            onProfissionalFiltroChange={handleProfissionalFiltroChange}
            profissionais={profissionaisVisiveis}
            todosProfissionais={profissionais}
            agendamentos={agendaAgrupada.naGrade}
            focusAgendamentoId={focoNaGrade}
            bloqueios={bloqueios}
            onNovoHorario={abrirNovoHorario}
            onSelectAppointment={(item) =>
              setSelectedAppointment(registroOriginal(item))
            }
            onSelectBlock={abrirEdicaoBloqueio}
            onMessage={(item) => abrirWhatsApp(registroOriginal(item))}
            horarioAtendimento={horarioAtendimento}
            viewMode={initialView}
          />
          </>
        )}
      </div>

      {escolhaProximo ? (
        <ProximoHorarioEscolha
          clienteNome={escolhaProximo.cliente.nome}
          procedimento={escolhaProximo.procedimento}
          onClose={() => setEscolhaProximo(null)}
          onEscolher={(tipo) => {
            const base = escolhaProximo;
            setEscolhaProximo(null);
            abrirReagendamento(base, { tipo });
          }}
        />
      ) : null}

      {horariosLivresAberto ? (
        <HorariosLivresModal
          servicos={servicos}
          profissionais={profissionais}
          profissionalInicialId={
            profissionalFiltro !== "todas" ? Number(profissionalFiltro) : undefined
          }
          onClose={() => setHorariosLivresAberto(false)}
          onAgendar={agendarHorarioLivre}
        />
      ) : null}

      <NovoAgendamentoModal
        open={Boolean(novoHorario)}
        onClose={() => setNovoHorario(null)}
        clientes={clientes}
        profissionais={profissionais}
        origensCliente={origensCliente}
        servicos={servicos}
        areaPadraoAgendamento={areaPadraoAgendamento}
        intervaloEntreAtendimentos={intervaloEntreAtendimentos}
        sinalPadrao={sinalPadrao}
        formasPagamento={formasPagamento}
        initialPayload={novoHorario}
        remarcacoesPendentes={remarcacoesPendentes}
      />

      <AppointmentDetailsModal
        open={Boolean(selectedAppointment)}
        appointment={selectedAppointment}
        podeEditarCliente={podeEditarCliente}
        podeRegistrarEvolucao={podeRegistrarEvolucao}
        onClose={() => setSelectedAppointment(null)}
        onWhatsApp={abrirWhatsApp}
        onEditar={abrirEdicao}
        onFinalizar={abrirFinalizacao}
        onReagendar={abrirReagendamento}
        onClienteUpdated={atualizarClienteNoFluxo}
        onEvolucaoRegistrada={marcarEvolucaoConcluida}
        pacotesAbertos={pacotesAbertos}
        presentesAniversario={presentesAniversario}
        formasPagamento={formasPagamento}
        servicos={servicos}
        procedimentosAdicionais={
          selectedAppointment
            ? agendaAgrupada.adicionaisPorPrincipal.get(selectedAppointment.id) ?? []
            : []
        }
      />

      <AppointmentMessageModal
        open={Boolean(messageAppointment)}
        appointment={messageAppointment}
        onClose={() => setMessageAppointment(null)}
      />

      <FinalizarAtendimentoModal
        open={Boolean(finishAppointment)}
        appointment={finishAppointment}
        servicos={servicos}
        produtos={produtosEKits?.produtos ?? []}
        kits={produtosEKits?.kits ?? []}
        formasPagamento={formasPagamento}
        pacotesAbertos={pacotesAbertos}
        podeAutorizarEstoqueNegativo={podeAutorizarEstoqueNegativo}
        driveConfigurado={driveConfigurado}
        onClose={() => setFinishAppointment(null)}
        onAgendarRetorno={abrirReagendamento}
        onFinalizado={marcarAtendimentoFinalizado}
      />
    </div>
  );
}