"use client";

import { type TouchEvent, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  BadgeCheck,
  Ban,
  CalendarClock,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  MessageCircle,
  Plus,
  Repeat2,
  UserRound,
  UsersRound,
  X,
  Sparkles,
} from "lucide-react";
import type { AppointmentDetails } from "./AppointmentDetailsModal";
import { feriadoDoDia, rotuloTipoFeriado } from "@/lib/feriados";
import { resumoDoCalendario } from "@/actions/calendario-agenda.actions";
import { motivoDesmarque } from "@/lib/motivo-desmarque";
import { lerProcedimentosExtras, nomesComExtras } from "@/lib/procedimentos-extras";
import {
  getMutedTextColor,
  getOverlayBackground,
  getOverlayBorder,
  getReadableTextColor,
  mixHexColors,
  normalizeAgendaColor,
  withAlpha,
} from "@/lib/color-contrast";

type ProfissionalAgenda = {
  id: number;
  nome: string;
  area: string | null;
  cor: string;
  status: string;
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

export type NovoHorarioPayload = {
  data: string;
  hora: string;
  profissionalId?: number;
};

type Props = {
  selectedDate: Date;
  onDateChange: (date: Date) => void;
  profissionalFiltro: string;
  onProfissionalFiltroChange: (value: string) => void;
  profissionais: ProfissionalAgenda[];
  todosProfissionais: ProfissionalAgenda[];
  agendamentos: AgendamentoAgenda[];
  focusAgendamentoId?: string | null;
  bloqueios: BloqueioAgenda[];
  onNovoHorario: (payload: NovoHorarioPayload) => void;
  onSelectAppointment: (appointment: AgendamentoAgenda) => void;
  onSelectBlock: (bloqueio: BloqueioAgenda) => void;
  onMessage: (appointment: AgendamentoAgenda) => void;
  horarioAtendimento?: string | null;
  viewMode: "day" | "week";
};

const DEFAULT_START_TIME = "09:00";
const SLOT_MINUTES = 30;
const MINUTE_HEIGHT = 1.5;
const SAO_PAULO_TIMEZONE = "America/Sao_Paulo";
const DATE_STRIP_BATCH_DAYS = 30;
const DATE_STRIP_INITIAL_BEFORE = 21;
const DATE_STRIP_INITIAL_AFTER = 42;

type AlmocoVisualConfig = {
  ativo: boolean;
  inicio: string;
  fim: string;
  dias: number[];
};

const ALMOCO_VISUAL_PADRAO: AlmocoVisualConfig = {
  ativo: true,
  inicio: "12:00",
  fim: "13:00",
  dias: [1, 2, 3, 4, 5, 6],
};

type HorarioFuncionamento = {
  abertura: string;
  fechamento: string;
} | null;

type HorariosFuncionamentoConfig = {
  semana: HorarioFuncionamento;
  sabado: HorarioFuncionamento;
  domingo: HorarioFuncionamento;
};

const HORARIOS_FUNCIONAMENTO_PADRAO: HorariosFuncionamentoConfig = {
  semana: { abertura: "09:00", fechamento: "19:00" },
  sabado: { abertura: "09:00", fechamento: "17:00" },
  domingo: null,
};

function parseHorariosFuncionamento(
  value?: string | null,
): HorariosFuncionamentoConfig {
  if (!value) return HORARIOS_FUNCIONAMENTO_PADRAO;

  const semana = value.match(/SEG-SEX=(\d{2}:\d{2})-(\d{2}:\d{2})/i);
  const sabado = value.match(
    /SAB=(FECHADO|(\d{2}:\d{2})-(\d{2}:\d{2}))/i,
  );
  const domingo = value.match(
    /DOM=(FECHADO|(\d{2}:\d{2})-(\d{2}:\d{2}))/i,
  );

  return {
    semana: semana
      ? { abertura: semana[1], fechamento: semana[2] }
      : HORARIOS_FUNCIONAMENTO_PADRAO.semana,
    sabado:
      sabado?.[1]?.toUpperCase() === "FECHADO"
        ? null
        : sabado?.[2] && sabado?.[3]
          ? { abertura: sabado[2], fechamento: sabado[3] }
          : HORARIOS_FUNCIONAMENTO_PADRAO.sabado,
    domingo:
      domingo?.[1]?.toUpperCase() === "FECHADO"
        ? null
        : domingo?.[2] && domingo?.[3]
          ? { abertura: domingo[2], fechamento: domingo[3] }
          : HORARIOS_FUNCIONAMENTO_PADRAO.domingo,
  };
}

function getFuncionamentoDia(
  value: string | null | undefined,
  date: Date,
): HorarioFuncionamento {
  const configuracao = parseHorariosFuncionamento(value);
  const diaSemana = date.getDay();

  if (diaSemana === 0) return configuracao.domingo;
  if (diaSemana === 6) return configuracao.sabado;
  return configuracao.semana;
}

function parseAlmocoVisual(value?: string | null): AlmocoVisualConfig {
  if (!value) return { ...ALMOCO_VISUAL_PADRAO, dias: [...ALMOCO_VISUAL_PADRAO.dias] };

  const horario = value.match(/ALMOCO=(\d{2}:\d{2})-(\d{2}:\d{2})/i);
  const ativo = value.match(/ALMOCO_ATIVO=(0|1)/i);
  const dias = value.match(/ALMOCO_DIAS=([0-6](?:,[0-6])*)/i);

  return {
    ativo: ativo ? ativo[1] === "1" : ALMOCO_VISUAL_PADRAO.ativo,
    inicio: horario?.[1] || ALMOCO_VISUAL_PADRAO.inicio,
    fim: horario?.[2] || ALMOCO_VISUAL_PADRAO.fim,
    dias: dias ? dias[1].split(",").map(Number) : [...ALMOCO_VISUAL_PADRAO.dias],
  };
}

function minutosHorario(value: string) {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

function formatDateInput(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function addDays(date: Date, amount: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + amount);
  return next;
}

function isSameDay(first: Date, second: Date) {
  return (
    first.getFullYear() === second.getFullYear() &&
    first.getMonth() === second.getMonth() &&
    first.getDate() === second.getDate()
  );
}

function startOfWeek(date: Date) {
  const result = new Date(date);
  result.setDate(result.getDate() - result.getDay());
  return result;
}

function formatWeekday(date: Date) {
  return new Intl.DateTimeFormat("pt-BR", {
    weekday: "short",
  })
    .format(date)
    .replace(".", "")
    .slice(0, 3);
}

function formatMonthYear(date: Date) {
  const value = new Intl.DateTimeFormat("pt-BR", {
    month: "long",
    year: "numeric",
  }).format(date);

  return value.charAt(0).toUpperCase() + value.slice(1);
}

function formatSelectedDateTitle(date: Date) {
  const day = String(date.getDate()).padStart(2, "0");
  const month = new Intl.DateTimeFormat("pt-BR", {
    month: "long",
  }).format(date);

  return `${day} de ${month.charAt(0).toUpperCase() + month.slice(1)}`;
}

function getCalendarDays(viewDate: Date) {
  const firstDay = new Date(viewDate.getFullYear(), viewDate.getMonth(), 1);
  const firstVisible = new Date(firstDay);
  firstVisible.setDate(firstDay.getDate() - firstDay.getDay());

  return Array.from({ length: 42 }, (_, index) => addDays(firstVisible, index));
}


function formatDateCompact(date: Date) {
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

function getSaoPauloTimeParts(value: Date | string) {
  const parts = new Intl.DateTimeFormat("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: SAO_PAULO_TIMEZONE,
  }).formatToParts(new Date(value));

  const hour = Number(parts.find((part) => part.type === "hour")?.value || 0);
  const minute = Number(parts.find((part) => part.type === "minute")?.value || 0);

  return { hour, minute };
}

function formatTime(value: Date | string) {
  return new Intl.DateTimeFormat("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: SAO_PAULO_TIMEZONE,
  }).format(new Date(value));
}

function addMinutes(date: Date, minutes: number) {
  return new Date(date.getTime() + minutes * 60_000);
}

function appointmentEnd(appointment: AgendamentoAgenda) {
  return addMinutes(new Date(appointment.data), appointment.duracao);
}

function blockEnd(bloqueio: BloqueioAgenda) {
  return addMinutes(new Date(bloqueio.data), bloqueio.duracao);
}

function createPalette(solid: string, gradientEnd: string) {
  const middle = mixHexColors(solid, gradientEnd, 0.5);
  const text = getReadableTextColor(middle);

  return {
    solid,
    gradientEnd,
    soft: withAlpha(solid, 0.10),
    border: withAlpha(gradientEnd, 0.42),
    text,
    mutedText: getMutedTextColor(text),
    overlayBackground: getOverlayBackground(text),
    overlayBorder: getOverlayBorder(text),
  };
}

function getPalette(color: string, index: number) {
  const normalized = (color || "").trim().toLowerCase();
  const fallback = index % 2 === 1 ? "#be123c" : "#7c3aed";
  const solid = normalizeAgendaColor(normalized, fallback);
  const lightColor = getReadableTextColor(solid) === "#0f172a";
  const gradientEnd = mixHexColors(
    solid,
    lightColor ? "#0f172a" : "#ffffff",
    lightColor ? 0.18 : 0.12,
  );

  return createPalette(solid, gradientEnd);
}

// Cancelados ficam escondidos na agenda por padrao (so poluem a tela). Um
// aviso acima da grade mostra quantos sao e deixa ver quando precisar.
function ehCancelado(status?: string | null) {
  return (status || "").trim().toLowerCase() === "cancelado";
}

function getStatusPalette(status: string) {
  const normalized = (status || "Agendado").toLowerCase();

  if (normalized === "confirmado") {
    return createPalette("#059669", "#10b981");
  }

  if (normalized === "em atendimento") {
    return createPalette("#0891b2", "#06b6d4");
  }

  if (normalized === "atendido") {
    return createPalette("#2563eb", "#3b82f6");
  }

  if (normalized === "faltou") {
    return createPalette("#d97706", "#fbbf24");
  }

  if (normalized === "cancelado") {
    return createPalette("#64748b", "#94a3b8");
  }

  return createPalette("#7c3aed", "#a21caf");
}

function agendaHref(
  date: Date,
  profissionalFiltro: string,
  viewMode: "day" | "week" = "day",
) {
  const data = formatDateInput(date);
  const profissional =
    profissionalFiltro !== "todas" ? `&profissional=${profissionalFiltro}` : "";
  const view = viewMode === "week" ? "&view=week" : "";

  return `/agenda?data=${data}${profissional}${view}`;
}

function formatSaoPauloDateKey(value: Date | string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: SAO_PAULO_TIMEZONE,
  }).formatToParts(new Date(value));

  const year = parts.find((part) => part.type === "year")?.value || "";
  const month = parts.find((part) => part.type === "month")?.value || "";
  const day = parts.find((part) => part.type === "day")?.value || "";

  return `${year}-${month}-${day}`;
}

function getAppointmentNote(appointment: AgendamentoAgenda) {
  const note = appointment.observacoes?.split("\n").find(Boolean)?.trim();
  if (note) return note;

  if (appointment.valor > 0) {
    return appointment.valor.toLocaleString("pt-BR", {
      style: "currency",
      currency: "BRL",
    });
  }

  return appointment.status;
}

// A observação de verdade (o texto que a Vivian digitou), separada do
// fallback acima - usada para decidir se ela aparece já nos horários
// curtos, tipo uma avaliação de 30-40 minutos.
function getObservacaoReal(appointment: AgendamentoAgenda) {
  return appointment.observacoes?.split("\n").find(Boolean)?.trim() || null;
}

export default function AgendaCalendar({
  selectedDate,
  onDateChange,
  profissionalFiltro,
  onProfissionalFiltroChange,
  profissionais,
  todosProfissionais,
  agendamentos: todosAgendamentos,
  focusAgendamentoId,
  bloqueios,
  onNovoHorario,
  onSelectAppointment,
  onSelectBlock,
  onMessage,
  horarioAtendimento,
  viewMode,
}: Props) {
  const [now, setNow] = useState(() => new Date());
  const [mostrarCancelados, setMostrarCancelados] = useState(false);
  // Lista com o motivo de cada cancelado (o que foi escrito ao desmarcar).
  const [verMotivosCancelados, setVerMotivosCancelados] = useState(false);
  // No celular a faixa de cancelados vem fechada (uma linha so).
  const [canceladosAbertos, setCanceladosAbertos] = useState(false);
  const agendamentos = useMemo(
    () =>
      mostrarCancelados
        ? todosAgendamentos
        : todosAgendamentos.filter((appointment) => !ehCancelado(appointment.status)),
    [mostrarCancelados, todosAgendamentos],
  );
  const today = now;
  const selectedDateInput = formatDateInput(selectedDate);
  const selectedDateIsToday = selectedDateInput === formatSaoPauloDateKey(now);
  const funcionamentoDia = useMemo(
    () => getFuncionamentoDia(horarioAtendimento, selectedDate),
    [horarioAtendimento, selectedDate],
  );
  const isClosedDay = funcionamentoDia === null;
  const agendaOpeningMinutes = funcionamentoDia
    ? minutosHorario(funcionamentoDia.abertura)
    : minutosHorario(DEFAULT_START_TIME);
  const agendaLastStartMinutes = funcionamentoDia
    ? minutosHorario(funcionamentoDia.fechamento)
    : agendaOpeningMinutes;
  const latestScheduledEndMinutes = useMemo(() => {
    let latest = agendaLastStartMinutes + SLOT_MINUTES;

    agendamentos.forEach((appointment) => {
      if (formatSaoPauloDateKey(appointment.data) !== selectedDateInput) return;
      const end = getSaoPauloTimeParts(appointmentEnd(appointment));
      latest = Math.max(latest, end.hour * 60 + end.minute);
    });

    bloqueios.forEach((bloqueio) => {
      if (formatSaoPauloDateKey(bloqueio.data) !== selectedDateInput) return;
      const end = getSaoPauloTimeParts(blockEnd(bloqueio));
      latest = Math.max(latest, end.hour * 60 + end.minute);
    });

    return latest;
  }, [agendaLastStartMinutes, agendamentos, bloqueios, selectedDateInput]);
  // Um agendamento de excecao (fora do horario de funcionamento normal, ex.:
  // atendimento marcado as 8h com a clinica abrindo as 9h) comecava antes do
  // topo da grade - ficava salvo certinho, so nao aparecia na tela, porque so
  // existia logica para ESTICAR o fim da grade (acima), nunca o inicio.
  const earliestScheduledStartMinutes = useMemo(() => {
    let earliest = agendaOpeningMinutes;

    agendamentos.forEach((appointment) => {
      if (formatSaoPauloDateKey(appointment.data) !== selectedDateInput) return;
      const start = getSaoPauloTimeParts(appointment.data);
      earliest = Math.min(earliest, start.hour * 60 + start.minute);
    });

    bloqueios.forEach((bloqueio) => {
      if (formatSaoPauloDateKey(bloqueio.data) !== selectedDateInput) return;
      const start = getSaoPauloTimeParts(bloqueio.data);
      earliest = Math.min(earliest, start.hour * 60 + start.minute);
    });

    return earliest;
  }, [agendaOpeningMinutes, agendamentos, bloqueios, selectedDateInput]);
  const agendaStartMinutes = Math.min(
    agendaOpeningMinutes,
    earliestScheduledStartMinutes,
  );
  const agendaVisualEndMinutes = Math.max(
    agendaLastStartMinutes + SLOT_MINUTES,
    latestScheduledEndMinutes,
  );
  const totalMinutes = Math.max(
    0,
    agendaVisualEndMinutes - agendaStartMinutes,
  );
  const gridHeight = totalMinutes * MINUTE_HEIGHT;
  const almocoVisual = useMemo(
    () => parseAlmocoVisual(horarioAtendimento),
    [horarioAtendimento],
  );
  const almocoRange = useMemo(() => {
    const diaSemana = selectedDate.getDay();

    if (
      isClosedDay ||
      !almocoVisual.ativo ||
      !almocoVisual.dias.includes(diaSemana)
    ) {
      return null;
    }

    const inicio = minutosHorario(almocoVisual.inicio) - agendaStartMinutes;
    const fim = minutosHorario(almocoVisual.fim) - agendaStartMinutes;
    const visibleStart = Math.max(0, inicio);
    const visibleEnd = Math.min(totalMinutes, fim);

    if (visibleEnd <= visibleStart) return null;

    return {
      top: visibleStart * MINUTE_HEIGHT,
      height: (visibleEnd - visibleStart) * MINUTE_HEIGHT,
    };
  }, [agendaStartMinutes, almocoVisual, isClosedDay, selectedDate, totalMinutes]);

  const [hiddenProfessionalIds, setHiddenProfessionalIds] = useState<number[]>([]);
  const [showVisibilityPanel, setShowVisibilityPanel] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [calendarViewDate, setCalendarViewDate] = useState(
    () => new Date(selectedDate),
  );
  const [calendarDraftDate, setCalendarDraftDate] = useState(
    () => new Date(selectedDate),
  );
  const [dateStripRange, setDateStripRange] = useState(() => ({
    start: addDays(selectedDate, -DATE_STRIP_INITIAL_BEFORE),
    end: addDays(selectedDate, DATE_STRIP_INITIAL_AFTER),
  }));
  const [dateStripVisibleMonth, setDateStripVisibleMonth] = useState(
    () => new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1),
  );
  const dateStripRef = useRef<HTMLDivElement | null>(null);
  const prependScrollWidthRef = useRef<number | null>(null);
  const extendingDateStripRef = useRef(false);
  const centeredDateStripRef = useRef(false);
  const dateStripScrollFrameRef = useRef<number | null>(null);
  const agendaScrollRef = useRef<HTMLDivElement | null>(null);

  // No computador (ate 2 profissionais) a agenda nao tem rolagem propria:
  // quem rola e a pagina inteira, com uma barra so. No celular a rolagem
  // interna e mantida. Estes ajudantes fazem o "ir para agora" e a rolagem
  // automatica funcionarem nos dois casos.
  function agendaRolaNaPagina() {
    const container = agendaScrollRef.current;
    if (!container) return false;
    return container.scrollHeight <= container.clientHeight + 1;
  }

  function alturaVisivelAgenda() {
    const container = agendaScrollRef.current;
    if (!container) return 0;
    return agendaRolaNaPagina() ? window.innerHeight : container.clientHeight;
  }

  function posicaoAtualAgenda() {
    const container = agendaScrollRef.current;
    if (!container) return 0;

    if (!agendaRolaNaPagina()) return container.scrollTop;

    const topoNaPagina = container.getBoundingClientRect().top + window.scrollY;
    return Math.max(0, window.scrollY - topoNaPagina);
  }

  function rolarAgendaPara(destino: number, suave: boolean) {
    const container = agendaScrollRef.current;
    if (!container) return;

    if (!agendaRolaNaPagina()) {
      container.scrollTo({ top: destino, behavior: suave ? "smooth" : "auto" });
      return;
    }

    const topoNaPagina = container.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({
      top: topoNaPagina + destino,
      behavior: suave ? "smooth" : "auto",
    });
  }
  const autoScrolledAgendaKeyRef = useRef<string | null>(null);
  const focusAgendamentoConsumidoRef = useRef<number | null>(null);
  const [agendamentoDestacadoId, setAgendamentoDestacadoId] =
    useState<number | null>(null);
  const agendaSwipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const [mostrarBotaoAgora, setMostrarBotaoAgora] = useState(false);

  useEffect(() => {
    const updateNow = () => setNow(new Date());
    updateNow();

    const interval = window.setInterval(updateNow, 30_000);
    return () => window.clearInterval(interval);
  }, []);

  const weekDays = useMemo(() => {
    const weekStart = startOfWeek(selectedDate);
    return Array.from({ length: 7 }, (_, index) => addDays(weekStart, index));
  }, [selectedDate]);

  const dateStripDays = useMemo(() => {
    const totalDays = Math.max(
      1,
      Math.round(
        (dateStripRange.end.getTime() - dateStripRange.start.getTime()) /
          86_400_000,
      ) + 1,
    );

    return Array.from({ length: totalDays }, (_, index) =>
      addDays(dateStripRange.start, index),
    );
  }, [dateStripRange]);

  // Cores do calendario: dias com cliente e dias fechados. Busca uma vez por
  // mes, so quando o calendario esta aberto (guarda o que ja buscou).
  const [resumoMeses, setResumoMeses] = useState<
    Record<string, { comCliente: Map<string, number>; bloqueados: Map<string, string> }>
  >({});
  const chaveMesCalendario = `${calendarViewDate.getFullYear()}-${calendarViewDate.getMonth()}`;
  useEffect(() => {
    if (!calendarOpen || resumoMeses[chaveMesCalendario]) return;
    const primeiro = new Date(calendarViewDate.getFullYear(), calendarViewDate.getMonth(), 1);
    const inicio = new Date(primeiro);
    inicio.setDate(1 - primeiro.getDay());
    const fim = new Date(inicio);
    fim.setDate(inicio.getDate() + 41);
    let ativo = true;
    resumoDoCalendario(formatDateInput(inicio), formatDateInput(fim))
      .then((resumo) => {
        if (!ativo) return;
        setResumoMeses((atual) => ({
          ...atual,
          [chaveMesCalendario]: {
            comCliente: new Map(resumo.comCliente.map((item) => [item.dia, item.total])),
            bloqueados: new Map(resumo.bloqueados.map((item) => [item.dia, item.motivo])),
          },
        }));
      })
      .catch(() => undefined);
    return () => {
      ativo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calendarOpen, chaveMesCalendario]);
  const resumoMesAtual = resumoMeses[chaveMesCalendario];

  const calendarDays = useMemo(
    () => getCalendarDays(calendarViewDate),
    [calendarViewDate],
  );

  useEffect(() => {
    setDateStripVisibleMonth(
      new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1),
    );
  }, [selectedDate, selectedDateInput]);

  useEffect(() => {
    const container = dateStripRef.current;
    if (!container || centeredDateStripRef.current) return;

    const selected = container.querySelector<HTMLElement>(
      `[data-agenda-date="${selectedDateInput}"]`,
    );

    if (!selected) return;

    selected.scrollIntoView({
      behavior: "auto",
      block: "nearest",
      inline: "center",
    });
    centeredDateStripRef.current = true;
  }, [dateStripDays, selectedDateInput]);

  useEffect(() => {
    const container = dateStripRef.current;
    const previousScrollWidth = prependScrollWidthRef.current;

    if (!container || previousScrollWidth === null) return;

    container.scrollLeft += container.scrollWidth - previousScrollWidth;
    prependScrollWidthRef.current = null;
    extendingDateStripRef.current = false;
  }, [dateStripRange.start]);

  function updateDateStripVisibleMonth() {
    const container = dateStripRef.current;
    if (!container) return;

    // Mede pela posicao na tela (e nao por offsetLeft, que e contado a partir
    // de outro elemento e fazia o mes do topo ficar atrasado).
    const caixa = container.getBoundingClientRect();
    const center = caixa.left + caixa.width / 2;
    let closestDate = "";
    let closestDistance = Number.POSITIVE_INFINITY;

    container
      .querySelectorAll<HTMLElement>("[data-agenda-date]")
      .forEach((element) => {
        const retangulo = element.getBoundingClientRect();
        const elementCenter = retangulo.left + retangulo.width / 2;
        const distance = Math.abs(elementCenter - center);

        if (distance < closestDistance) {
          closestDistance = distance;
          closestDate = element.dataset.agendaDate || "";
        }
      });

    if (!closestDate) return;

    const [year, month] = closestDate.split("-").map(Number);
    if (!year || !month) return;

    setDateStripVisibleMonth((current) => {
      if (current.getFullYear() === year && current.getMonth() === month - 1) {
        return current;
      }

      return new Date(year, month - 1, 1);
    });
  }

  function handleDateStripScroll() {
    const container = dateStripRef.current;
    if (!container) return;

    if (dateStripScrollFrameRef.current === null) {
      dateStripScrollFrameRef.current = window.requestAnimationFrame(() => {
        updateDateStripVisibleMonth();
        dateStripScrollFrameRef.current = null;
      });
    }

    if (extendingDateStripRef.current) return;

    const distanceToRight =
      container.scrollWidth - container.scrollLeft - container.clientWidth;

    if (container.scrollLeft < 220) {
      extendingDateStripRef.current = true;
      prependScrollWidthRef.current = container.scrollWidth;
      setDateStripRange((current) => ({
        ...current,
        start: addDays(current.start, -DATE_STRIP_BATCH_DAYS),
      }));
      return;
    }

    if (distanceToRight < 220) {
      extendingDateStripRef.current = true;
      setDateStripRange((current) => ({
        ...current,
        end: addDays(current.end, DATE_STRIP_BATCH_DAYS),
      }));
    }
  }

  useEffect(() => {
    if (prependScrollWidthRef.current === null) {
      extendingDateStripRef.current = false;
    }
  }, [dateStripRange.end]);

  useEffect(() => {
    return () => {
      if (dateStripScrollFrameRef.current !== null) {
        window.cancelAnimationFrame(dateStripScrollFrameRef.current);
      }
    };
  }, []);

  const slots = useMemo(() => {
    if (isClosedDay || totalMinutes <= 0) return [];

    const offsets: number[] = [];

    for (let offset = 0; offset < totalMinutes; offset += SLOT_MINUTES) {
      offsets.push(offset);
    }

    offsets.push(totalMinutes);

    return offsets.map((offset) => {
      const total = agendaStartMinutes + offset;
      const hour = Math.floor(total / 60);
      const minute = total % 60;

      return {
        label: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
        offset: offset * MINUTE_HEIGHT,
        startAllowed: total <= agendaLastStartMinutes,
      };
    });
  }, [agendaLastStartMinutes, agendaStartMinutes, isClosedDay, totalMinutes]);

  const visibleProfessionals = useMemo(() => {
    const result = profissionais.filter(
      (profissional) => !hiddenProfessionalIds.includes(profissional.id),
    );

    return result.length > 0 ? result : profissionais;
  }, [hiddenProfessionalIds, profissionais]);

  const appointmentsByProfessional = useMemo(() => {
    return visibleProfessionals.map((profissional, index) => ({
      profissional,
      index,
      appointments: agendamentos
        .filter((appointment) => appointment.profissionalId === profissional.id)
        .sort(
          (a, b) => new Date(a.data).getTime() - new Date(b.data).getTime(),
        ),
      blocks: bloqueios
        .filter((bloqueio) => bloqueio.profissionalId === profissional.id)
        .sort(
          (a, b) => new Date(a.data).getTime() - new Date(b.data).getTime(),
        ),
    }));
  }, [agendamentos, bloqueios, visibleProfessionals]);

  const shouldEnableHorizontalScroll = visibleProfessionals.length > 2;
  const gridMinWidth =
    visibleProfessionals.length <= 2
      ? "100%"
      : `${58 + visibleProfessionals.length * 220}px`;

  function minutesFromStart(value: Date | string) {
    const { hour, minute } = getSaoPauloTimeParts(value);
    return hour * 60 + minute - agendaStartMinutes;
  }

  function goToDate(date: Date) {
    onDateChange(date);
    window.location.href = agendaHref(date, profissionalFiltro, viewMode);
  }

  function openCalendar() {
    const selected = new Date(selectedDate);
    setCalendarDraftDate(selected);
    setCalendarViewDate(new Date(selected.getFullYear(), selected.getMonth(), 1));
    setCalendarOpen(true);
  }

  function closeCalendar() {
    setCalendarOpen(false);
  }

  useEffect(() => {
    function handleOpenAgendaCalendar(event: Event) {
      event.preventDefault();

      const selected = new Date(selectedDate);

      setCalendarDraftDate(selected);
      setCalendarViewDate(
        new Date(selected.getFullYear(), selected.getMonth(), 1),
      );
      setCalendarOpen(true);
    }

    window.addEventListener(
      "studio-realcar:open-agenda-calendar",
      handleOpenAgendaCalendar,
    );

    return () => {
      window.removeEventListener(
        "studio-realcar:open-agenda-calendar",
        handleOpenAgendaCalendar,
      );
    };
  }, [selectedDate]);

  function changeCalendarMonth(amount: number) {
    setCalendarViewDate((current) =>
      new Date(current.getFullYear(), current.getMonth() + amount, 1),
    );
  }

  function confirmCalendarDate() {
    const next = new Date(calendarDraftDate);
    setCalendarOpen(false);
    goToDate(next);
  }

  function abrirNovo(
    profissionalId: number,
    hora = funcionamentoDia?.abertura || DEFAULT_START_TIME,
  ) {
    if (isClosedDay) return;

    onNovoHorario({
      data: selectedDateInput,
      hora,
      profissionalId,
    });
  }

  function abrirNovoPadrao() {
    if (isClosedDay) return;

    const profissional = visibleProfessionals[0] || profissionais[0];
    if (profissional) abrirNovo(profissional.id);
  }

  function selecionarFiltroProfissional(value: string) {
    setHiddenProfessionalIds([]);
    onProfissionalFiltroChange(value);
    setShowVisibilityPanel(false);
  }

  function toggleProfessional(profissionalId: number) {
    setHiddenProfessionalIds((current) => {
      const isHidden = current.includes(profissionalId);

      if (isHidden) {
        return current.filter((id) => id !== profissionalId);
      }

      if (profissionais.length - current.length <= 1) return current;
      return [...current, profissionalId];
    });
  }

  const weeklyOverview = useMemo(() => {
    const visibleIds = new Set(visibleProfessionals.map((item) => item.id));

    return weekDays.map((day) => {
      const dateKey = formatDateInput(day);
      const funcionamento = getFuncionamentoDia(horarioAtendimento, day);
      const items: Array<
        | { kind: "appointment"; minute: number; appointment: AgendamentoAgenda }
        | { kind: "block"; minute: number; bloqueio: BloqueioAgenda }
        | { kind: "lunch"; minute: number }
      > = [];

      agendamentos.forEach((appointment) => {
        if (
          appointment.profissionalId &&
          visibleIds.has(appointment.profissionalId) &&
          formatSaoPauloDateKey(appointment.data) === dateKey
        ) {
          const time = getSaoPauloTimeParts(appointment.data);
          items.push({
            kind: "appointment",
            minute: time.hour * 60 + time.minute,
            appointment,
          });
        }
      });

      bloqueios.forEach((bloqueio) => {
        if (
          visibleIds.has(bloqueio.profissionalId) &&
          formatSaoPauloDateKey(bloqueio.data) === dateKey
        ) {
          const time = getSaoPauloTimeParts(bloqueio.data);
          items.push({
            kind: "block",
            minute: time.hour * 60 + time.minute,
            bloqueio,
          });
        }
      });

      if (
        funcionamento &&
        almocoVisual.ativo &&
        almocoVisual.dias.includes(day.getDay())
      ) {
        items.push({
          kind: "lunch",
          minute: minutosHorario(almocoVisual.inicio),
        });
      }

      items.sort((a, b) => a.minute - b.minute);

      return { day, dateKey, items, funcionamento };
    });
  }, [
    agendamentos,
    almocoVisual,
    bloqueios,
    horarioAtendimento,
    visibleProfessionals,
    weekDays,
  ]);

  const currentTimeOffsetMinutes = useMemo(() => {
    if (!selectedDateIsToday || isClosedDay) return null;

    const current = getSaoPauloTimeParts(now);
    return current.hour * 60 + current.minute - agendaStartMinutes;
  }, [agendaStartMinutes, isClosedDay, now, selectedDateIsToday]);

  const currentTimeLine =
    currentTimeOffsetMinutes !== null &&
    currentTimeOffsetMinutes >= 0 &&
    currentTimeOffsetMinutes <= totalMinutes
      ? currentTimeOffsetMinutes * MINUTE_HEIGHT
      : null;

  const currentTimeLabel = formatTime(now);

  const nextAppointmentIds = useMemo(() => {
    const nextIds = new Set<number>();
    if (!selectedDateIsToday) return nextIds;

    const nowTimestamp = now.getTime();

    visibleProfessionals.forEach((profissional) => {
      const nextAppointment = agendamentos
        .filter((appointment) => {
          const normalizedStatus = (appointment.status || "").toLowerCase();

          return (
            appointment.profissionalId === profissional.id &&
            formatSaoPauloDateKey(appointment.data) === selectedDateInput &&
            new Date(appointment.data).getTime() >= nowTimestamp &&
            !["atendido", "cancelado", "faltou"].includes(normalizedStatus)
          );
        })
        .sort(
          (first, second) =>
            new Date(first.data).getTime() - new Date(second.data).getTime(),
        )[0];

      if (nextAppointment) {
        nextIds.add(nextAppointment.id);
      }
    });

    return nextIds;
  }, [
    agendamentos,
    now,
    selectedDateInput,
    selectedDateIsToday,
    visibleProfessionals,
  ]);

  useEffect(() => {
    if (
      viewMode !== "day" ||
      isClosedDay ||
      !selectedDateIsToday ||
      Boolean(focusAgendamentoId)
    ) {
      return;
    }

    const container = agendaScrollRef.current;
    const autoScrollKey = `${selectedDateInput}-${viewMode}`;

    if (!container || autoScrolledAgendaKeyRef.current === autoScrollKey) return;

    const current = getSaoPauloTimeParts(now);
    const currentMinutes = current.hour * 60 + current.minute - agendaStartMinutes;
    const clampedMinutes = Math.min(Math.max(currentMinutes, 0), totalMinutes);
    const markerTop = clampedMinutes * MINUTE_HEIGHT;

    const frame = window.requestAnimationFrame(() => {
      const alturaVisivel = alturaVisivelAgenda();
      const breathingRoom = Math.min(140, alturaVisivel * 0.28);
      const maxScrollTop = Math.max(0, container.scrollHeight - alturaVisivel);
      const targetScrollTop = Math.min(
        maxScrollTop,
        Math.max(0, markerTop - breathingRoom),
      );

      rolarAgendaPara(targetScrollTop, false);

      autoScrolledAgendaKeyRef.current = autoScrollKey;
    });

    return () => window.cancelAnimationFrame(frame);
  }, [
    agendaStartMinutes,
    focusAgendamentoId,
    isClosedDay,
    now,
    selectedDateInput,
    selectedDateIsToday,
    totalMinutes,
    viewMode,
  ]);

  useEffect(() => {
    if (!focusAgendamentoId || viewMode !== "day") return;

    const id = Number(focusAgendamentoId);

    if (
      !Number.isFinite(id) ||
      focusAgendamentoConsumidoRef.current === id
    ) {
      return;
    }

    const agendamento = agendamentos.find(
      (item) => item.id === id,
    );

    if (!agendamento) return;

    if (
      formatSaoPauloDateKey(agendamento.data) !==
      selectedDateInput
    ) {
      return;
    }

    focusAgendamentoConsumidoRef.current = id;
    setAgendamentoDestacadoId(id);

    const frame = window.requestAnimationFrame(() => {
      const elemento =
        document.querySelector<HTMLElement>(
          `[data-agendamento-id="${id}"]`,
        );

      if (!elemento) return;

      elemento.scrollIntoView({
        behavior: "smooth",
        block: "center",
        inline: "center",
      });
    });

    const timer = window.setTimeout(() => {
      setAgendamentoDestacadoId((atual) =>
        atual === id ? null : atual,
      );
    }, 3200);

    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [
    agendamentos,
    focusAgendamentoId,
    selectedDateInput,
    viewMode,
  ]);

  function irParaAgora() {
    const container = agendaScrollRef.current;

    if (!container) return;

    const current = getSaoPauloTimeParts(now);
    const currentMinutes =
      current.hour * 60 + current.minute - agendaStartMinutes;

    const clampedMinutes = Math.min(
      Math.max(currentMinutes, 0),
      totalMinutes,
    );

    const markerTop = clampedMinutes * MINUTE_HEIGHT;

    const alturaVisivel = alturaVisivelAgenda();

    const espacoSuperior = Math.min(140, alturaVisivel * 0.28);

    const maxScrollTop = Math.max(
      0,
      container.scrollHeight - alturaVisivel,
    );

    const destino = Math.min(
      maxScrollTop,
      Math.max(0, markerTop - espacoSuperior),
    );

    rolarAgendaPara(destino, true);
  }

  function handleAgendaTouchStart(event: TouchEvent<HTMLDivElement>) {
    if (viewMode !== "day" || shouldEnableHorizontalScroll) {
      agendaSwipeStartRef.current = null;
      return;
    }

    const target = event.target as HTMLElement;

    if (
      target.closest(
        "article, input, textarea, select, [role='dialog']",
      )
    ) {
      agendaSwipeStartRef.current = null;
      return;
    }

    const touch = event.touches[0];

    if (!touch) return;

    agendaSwipeStartRef.current = {
      x: touch.clientX,
      y: touch.clientY,
    };
  }

  function handleAgendaTouchEnd(event: TouchEvent<HTMLDivElement>) {
    const inicio = agendaSwipeStartRef.current;
    agendaSwipeStartRef.current = null;

    if (
      !inicio ||
      viewMode !== "day" ||
      shouldEnableHorizontalScroll
    ) {
      return;
    }

    const touch = event.changedTouches[0];

    if (!touch) return;

    const deltaX = touch.clientX - inicio.x;
    const deltaY = touch.clientY - inicio.y;

    const distanciaHorizontal = Math.abs(deltaX);
    const distanciaVertical = Math.abs(deltaY);

    if (
      distanciaHorizontal < 70 ||
      distanciaHorizontal < distanciaVertical * 1.35
    ) {
      return;
    }

    event.preventDefault();

    if (deltaX < 0) {
      goToDate(addDays(selectedDate, 1));
      return;
    }

    goToDate(addDays(selectedDate, -1));
  }

  useEffect(() => {
    if (
      viewMode !== "day" ||
      isClosedDay ||
      !selectedDateIsToday ||
      currentTimeLine === null
    ) {
      setMostrarBotaoAgora(false);
      return;
    }

    const container = agendaScrollRef.current;

    if (!container) return;

    function verificarHorarioAtualVisivel() {
      if (!container || currentTimeLine === null) return;

      const alturaVisivel = alturaVisivelAgenda();
      const inicioVisivel = posicaoAtualAgenda();
      const fimVisivel = inicioVisivel + alturaVisivel;

      const margem = Math.min(70, alturaVisivel * 0.15);

      const linhaEstaVisivel =
        currentTimeLine >= inicioVisivel + margem &&
        currentTimeLine <= fimVisivel - margem;

      setMostrarBotaoAgora(!linhaEstaVisivel);
    }

    verificarHorarioAtualVisivel();

    // IMPORTANTE: a verificacao acima mede posicoes na tela, e medir posicao
    // obriga o navegador a recalcular o layout. O evento de rolagem dispara
    // dezenas de vezes por segundo - fazer essa conta em todas elas trava a
    // rolagem. Aqui limitamos a no maximo UMA vez por quadro de video, que
    // e o suficiente para o botao aparecer na hora certa sem pesar.
    let quadroAgendado: number | null = null;

    function agendarVerificacao() {
      if (quadroAgendado !== null) return;

      quadroAgendado = window.requestAnimationFrame(() => {
        quadroAgendado = null;
        verificarHorarioAtualVisivel();
      });
    }

    container.addEventListener("scroll", agendarVerificacao, { passive: true });

    // No computador quem rola e a pagina, entao tambem escutamos a janela.
    window.addEventListener("scroll", agendarVerificacao, { passive: true });
    window.addEventListener("resize", agendarVerificacao);

    return () => {
      if (quadroAgendado !== null) {
        window.cancelAnimationFrame(quadroAgendado);
      }

      container.removeEventListener("scroll", agendarVerificacao);
      window.removeEventListener("scroll", agendarVerificacao);
      window.removeEventListener("resize", agendarVerificacao);
    };
  }, [
    currentTimeLine,
    isClosedDay,
    selectedDateIsToday,
    viewMode,
  ]);

  return (
    <>
      <section className="relative w-full max-w-full overflow-hidden border border-slate-300 bg-white text-slate-900 shadow-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 sm:rounded-xl lg:overflow-visible">
      <div className="border-b border-slate-300 bg-slate-50 dark:border-slate-700 dark:bg-slate-900">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-1.5 gap-y-1 px-2 py-1.5 lg:grid-cols-[auto_minmax(0,1fr)_auto] lg:gap-4 lg:px-3 lg:py-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <div className="flex shrink-0 overflow-hidden rounded-lg border border-violet-300 bg-white dark:border-violet-500/50 dark:bg-slate-950">
              <a
                href={agendaHref(selectedDate, profissionalFiltro, "day")}
                className={`flex h-9 items-center px-2.5 text-[0.68rem] font-extrabold uppercase tracking-wide transition sm:px-3 sm:text-xs ${
                  viewMode === "day"
                    ? "bg-violet-700 text-white"
                    : "text-violet-700 hover:bg-violet-50 dark:text-violet-200 dark:hover:bg-violet-500/10"
                }`}
              >
                Dia
              </a>
              <a
                href={agendaHref(selectedDate, profissionalFiltro, "week")}
                className={`flex h-9 items-center border-l border-violet-200 px-2.5 text-[0.68rem] font-extrabold uppercase tracking-wide transition sm:px-3 sm:text-xs dark:border-violet-500/40 ${
                  viewMode === "week"
                    ? "bg-violet-700 text-white"
                    : "text-violet-700 hover:bg-violet-50 dark:text-violet-200 dark:hover:bg-violet-500/10"
                }`}
              >
                Semana
              </a>
            </div>

            <div className="flex overflow-hidden rounded-md border border-violet-300 bg-white dark:border-violet-500/50 dark:bg-slate-950">
              <button
                type="button"
                onClick={() => goToDate(addDays(selectedDate, viewMode === "week" ? -7 : -1))}
                className="flex h-9 w-9 items-center justify-center border-r border-violet-200 text-violet-700 transition hover:bg-violet-50 dark:border-violet-500/40 dark:text-violet-200 dark:hover:bg-violet-500/10"
                aria-label="Dia anterior"
              >
                <ChevronLeft size={17} />
              </button>

              <button
                type="button"
                onClick={() => {
                  if (selectedDateIsToday && viewMode === "day") {
                    irParaAgora();
                    return;
                  }

                  goToDate(today);
                }}
                className="h-9 border-r border-violet-200 px-3 text-xs font-extrabold uppercase tracking-wide text-violet-700 transition hover:bg-violet-50 dark:border-violet-500/40 dark:text-violet-200 dark:hover:bg-violet-500/10"
              >
                Hoje
              </button>

              <button
                type="button"
                onClick={() => goToDate(addDays(selectedDate, viewMode === "week" ? 7 : 1))}
                className="flex h-9 w-9 items-center justify-center text-violet-700 transition hover:bg-violet-50 dark:text-violet-200 dark:hover:bg-violet-500/10"
                aria-label="Próximo dia"
              >
                <ChevronRight size={17} />
              </button>
            </div>

            <button
              type="button"
              onClick={openCalendar}
              className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-md text-violet-700 transition hover:bg-violet-50 dark:text-violet-200 dark:hover:bg-violet-500/10 sm:flex"
              title={formatDateCompact(selectedDate)}
              aria-label="Abrir calendário"
            >
              <CalendarDays size={19} />
            </button>
          </div>

          <div className="order-3 col-span-2 min-w-0 lg:order-none lg:col-span-1">
            <div className="mb-1 flex items-center justify-between gap-3 px-1">
              <p
                className="truncate px-1 text-[0.7rem] font-extrabold capitalize tracking-wide text-slate-600 dark:text-slate-200 sm:text-xs"
                aria-live="polite"
              >
                {formatMonthYear(dateStripVisibleMonth)}
              </p>
              <span className="hidden text-[0.65rem] font-medium text-slate-400 sm:inline dark:text-slate-500">
                Deslize para navegar
              </span>
            </div>

            <div
              ref={dateStripRef}
              onScroll={handleDateStripScroll}
              className="touch-scroll-x min-w-0 snap-x snap-mandatory overflow-x-auto overscroll-x-contain px-0 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mx-auto sm:max-w-[598px] sm:px-0 sm:scrollbar-premium sm:[scrollbar-width:auto]"
              aria-label="Navegação contínua por datas"
            >
              <div className="grid w-full grid-flow-col auto-cols-[calc((100%-1.5rem)/7)] items-center gap-1 sm:flex sm:w-max sm:min-w-max sm:gap-1">
                {dateStripDays.map((day) => {
                  const active = isSameDay(day, selectedDate);
                  const todayItem = isSameDay(day, today);
                  const dayOfWeek = day.getDay();
                  const saturday = dayOfWeek === 6;
                  const feriado = feriadoDoDia(formatDateInput(day));
                  // Feriado aparece com a mesma cor do domingo, mais o ponto vermelho.
                  const sunday = dayOfWeek === 0 || Boolean(feriado);

                  return (
                    <a
                      key={formatDateInput(day)}
                      data-agenda-date={formatDateInput(day)}
                      href={agendaHref(day, profissionalFiltro, viewMode)}
                      aria-current={active ? "date" : undefined}
                      aria-label={`${formatWeekday(day)}, ${formatDateCompact(day)}${todayItem ? ", hoje" : ""}${feriado ? `, ${feriado.nome}` : ""}`}
                      title={feriado ? `${formatDateCompact(day)} · ${feriado.nome} (${rotuloTipoFeriado(feriado.tipo)})` : formatDateCompact(day)}
                      className={`relative flex h-11 w-full snap-center flex-col items-center justify-center rounded-xl border text-center transition sm:h-10 sm:w-[82px] sm:flex-none sm:rounded-lg ${
                        active
                          ? "border-violet-700 bg-violet-700 text-white shadow-[0_5px_14px_rgba(109,40,217,0.22)]"
                          : todayItem
                            ? "border-violet-400 bg-white text-violet-800 ring-1 ring-violet-200 hover:bg-violet-50 dark:border-violet-400/70 dark:bg-slate-950 dark:text-violet-100 dark:ring-violet-500/30"
                            : saturday
                              ? "border-violet-100 bg-violet-50/90 text-violet-700 hover:border-violet-200 hover:bg-violet-100 dark:border-violet-500/20 dark:bg-violet-500/10 dark:text-violet-200 dark:hover:bg-violet-500/15"
                              : sunday
                                ? "border-rose-100 bg-rose-50/90 text-rose-700 hover:border-rose-200 hover:bg-rose-100 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-200 dark:hover:bg-rose-500/15"
                                : "border-transparent bg-transparent text-slate-600 hover:bg-violet-50 hover:text-violet-700 dark:text-slate-300 dark:hover:bg-violet-500/10 dark:hover:text-violet-100"
                      }`}
                    >
                      {todayItem && !active ? (
                        <span
                          className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-violet-600 dark:bg-violet-300"
                          aria-hidden="true"
                        />
                      ) : null}
                      {feriado ? (
                        <span
                          className={`absolute left-1.5 top-1.5 h-1.5 w-1.5 rounded-full ${active ? "bg-white" : "bg-rose-500"}`}
                          aria-hidden="true"
                        />
                      ) : null}
                      <span
                        className={`text-[0.58rem] font-extrabold uppercase tracking-[0.08em] sm:text-[0.62rem] ${
                          active || todayItem || saturday || sunday ? "opacity-100" : "opacity-80"
                        }`}
                      >
                        {formatWeekday(day)}
                      </span>
                      <span className="mt-0.5 text-base font-black leading-none sm:text-sm">
                        {String(day.getDate()).padStart(2, "0")}
                      </span>
                    </a>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="order-2 flex items-center justify-end gap-1 lg:order-none lg:gap-1.5">
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowVisibilityPanel((current) => !current)}
                className="flex h-8 w-8 items-center justify-center rounded-full text-violet-700 transition hover:bg-violet-50 dark:text-violet-200 dark:hover:bg-violet-500/10 sm:h-9 sm:w-auto sm:gap-2 sm:rounded-md sm:px-2.5"
                title="Selecionar agendas"
              >
                <UsersRound size={18} />
                <span className="hidden text-xs font-bold sm:inline">Agendas</span>
                <ChevronDown size={13} className="hidden sm:block" />
              </button>

              {showVisibilityPanel ? (
                <div className="absolute right-0 top-11 z-50 w-72 rounded-xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-900">
                  <div className="flex items-center justify-between px-2 py-1.5">
                    <p className="text-xs font-bold uppercase tracking-[0.14em] text-slate-400">
                      Profissionais
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowVisibilityPanel(false)}
                      className="rounded-md p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <X size={14} />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => selecionarFiltroProfissional("todas")}
                    className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <span>Todas as agendas</span>
                    {profissionalFiltro === "todas" ? (
                      <Check size={15} className="text-violet-600" />
                    ) : null}
                  </button>

                  {todosProfissionais.map((profissional) => {
                    const active = profissionalFiltro === String(profissional.id);
                    const hidden = hiddenProfessionalIds.includes(profissional.id);

                    return (
                      <div
                        key={profissional.id}
                        className="flex items-center rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <button
                          type="button"
                          onClick={() => selecionarFiltroProfissional(String(profissional.id))}
                          className="min-w-0 flex-1 px-3 py-2 text-left text-sm"
                        >
                          <span className="block truncate">{profissional.nome}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => toggleProfessional(profissional.id)}
                          className="p-2 text-slate-400 hover:text-violet-600"
                          title={hidden ? "Mostrar agenda" : "Ocultar agenda"}
                        >
                          {hidden ? <X size={14} /> : <Check size={14} />}
                        </button>

                        {active ? <Check size={14} className="mr-2 text-violet-600" /> : null}
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>

            <button
              type="button"
              onClick={abrirNovoPadrao}
              disabled={isClosedDay || (!visibleProfessionals[0] && !profissionais[0])}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-violet-700 text-white shadow-md shadow-violet-700/25 transition hover:bg-violet-800 disabled:cursor-not-allowed disabled:opacity-50 sm:h-11 sm:w-11"
              title="Novo agendamento"
            >
              <Plus size={21} />
              <span className="sr-only">Novo agendamento</span>
            </button>
          </div>
        </div>
      </div>

      {(() => {
        const feriadosVisiveis = (viewMode === "week" ? weekDays : [selectedDate])
          .map((dia) => ({ dia, feriado: feriadoDoDia(formatDateInput(dia)) }))
          .filter((item) => item.feriado);
        if (feriadosVisiveis.length === 0) return null;
        return (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200 sm:text-sm">
            {feriadosVisiveis.map(({ dia, feriado }) => (
              <span key={formatDateInput(dia)}>
                {viewMode === "week" ? `${formatWeekday(dia)} ${String(dia.getDate()).padStart(2, "0")}: ` : "Feriado: "}
                {feriado!.nome} <span className="font-normal opacity-80">({rotuloTipoFeriado(feriado!.tipo)})</span>
              </span>
            ))}
          </div>
        );
      })()}

      {(() => {
        const diasVisiveis = new Set(
          (viewMode === "week" ? weekDays : [selectedDate]).map((dia) => formatDateInput(dia)),
        );
        const idsVisiveis = new Set(visibleProfessionals.map((item) => item.id));
        const cancelados = todosAgendamentos
          .filter(
            (appointment) =>
              ehCancelado(appointment.status) &&
              (!appointment.profissionalId || idsVisiveis.has(appointment.profissionalId)) &&
              diasVisiveis.has(formatSaoPauloDateKey(appointment.data)),
          )
          .sort((a, b) => new Date(a.data).getTime() - new Date(b.data).getTime());
        if (cancelados.length === 0) return null;
        const LIMITE = 8;
        const visiveis = cancelados.slice(0, LIMITE);
        const diaCurto = (valor: Date | string) =>
          new Intl.DateTimeFormat("pt-BR", { weekday: "short", timeZone: SAO_PAULO_TIMEZONE })
            .format(new Date(valor))
            .replace(".", "");
        return (
          <>
          {!canceladosAbertos ? (
            <button
              type="button"
              onClick={() => setCanceladosAbertos(true)}
              className="flex w-full items-center gap-1.5 border-t border-slate-200 bg-slate-50 px-3 py-1.5 text-left text-xs font-bold text-slate-700 sm:hidden dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200"
            >
              <Ban size={13} className="shrink-0 text-rose-500" />
              {cancelados.length} cancelado{cancelados.length === 1 ? "" : "s"}
              {viewMode === "week" ? " na semana" : selectedDateIsToday ? " hoje" : " neste dia"}
              <span className="ml-auto font-semibold text-violet-700 dark:text-violet-200">ver</span>
            </button>
          ) : null}
          <div className={`${canceladosAbertos ? "flex" : "hidden sm:flex"} flex-wrap items-center gap-x-2 gap-y-1.5 border-t border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300`}>
            <span className="inline-flex shrink-0 items-center gap-1.5 font-bold text-slate-700 dark:text-slate-200">
              <Ban size={13} className="text-rose-500" />
              {viewMode === "week" ? "Cancelados na semana:" : selectedDateIsToday ? "Cancelados hoje:" : "Cancelados neste dia:"}
            </span>
            {visiveis.map((appointment) => (
              <button
                key={`cancelado-${appointment.id}`}
                type="button"
                onClick={() => onSelectAppointment(appointment)}
                title="Abrir o agendamento cancelado"
                className="inline-flex max-w-full items-center gap-1 rounded-full border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 transition hover:border-rose-300 hover:bg-rose-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-rose-500/10"
              >
                <span className="truncate line-through decoration-slate-400">{appointment.cliente.nome}</span>
                <span className="shrink-0 font-normal text-slate-500 dark:text-slate-400">
                  · {viewMode === "week" ? `${diaCurto(appointment.data)} ` : ""}
                  {formatTime(appointment.data)}
                </span>
              </button>
            ))}
            {cancelados.length > LIMITE ? (
              <span className="text-[11px] font-semibold text-slate-500">+{cancelados.length - LIMITE}</span>
            ) : null}
            <button
              type="button"
              onClick={() => setVerMotivosCancelados((atual) => !atual)}
              aria-expanded={verMotivosCancelados}
              className="shrink-0 rounded-md border border-rose-200 bg-white px-2 py-1 text-[11px] font-bold text-rose-700 transition hover:bg-rose-50 dark:border-rose-400/30 dark:bg-slate-800 dark:text-rose-200"
            >
              {verMotivosCancelados ? "Esconder motivos" : "Ver motivos"}
            </button>
            {verMotivosCancelados ? (
              <ul className="order-last w-full space-y-1 pt-1">
                {cancelados.map((appointment) => (
                  <li key={`motivo-${appointment.id}`}>
                    <button
                      type="button"
                      onClick={() => onSelectAppointment(appointment)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-left text-[11px] leading-4 hover:border-rose-300 dark:border-slate-700 dark:bg-slate-800"
                    >
                      <span className="font-bold text-slate-800 dark:text-slate-100">
                        {appointment.cliente.nome} · {viewMode === "week" ? `${diaCurto(appointment.data)} ` : ""}
                        {formatTime(appointment.data)}
                      </span>
                      <span className="block text-slate-600 dark:text-slate-300">
                        {motivoDesmarque(appointment.observacoes) || "Sem observação."}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            <button
              type="button"
              onClick={() => setMostrarCancelados((atual) => !atual)}
              className="ml-auto shrink-0 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-bold text-slate-700 transition hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              {mostrarCancelados ? "Esconder da agenda" : "Mostrar na agenda"}
            </button>
            <button
              type="button"
              onClick={() => setCanceladosAbertos(false)}
              className="shrink-0 rounded-md px-2 py-1 text-[11px] font-bold text-violet-700 sm:hidden dark:text-violet-200"
            >
              Fechar
            </button>
          </div>
          </>
        );
      })()}

      {viewMode === "week" ? (
        <div className="w-full overflow-x-auto border-t border-slate-300 dark:border-slate-700">
          <div className="grid min-w-[1180px] grid-cols-7 bg-slate-200 dark:bg-slate-800">
            {weeklyOverview.map(({ day, dateKey, items, funcionamento }) => {
              const closed = funcionamento === null;
              const active = isSameDay(day, selectedDate);
              const dayOfWeek = day.getDay();
              const saturday = dayOfWeek === 6;
              const sunday = dayOfWeek === 0;
              const appointmentCount = items.filter(
                (item) => item.kind === "appointment" && !ehCancelado(item.appointment.status),
              ).length;
              const canceladosDia = todosAgendamentos.filter(
                (appointment) =>
                  ehCancelado(appointment.status) &&
                  formatSaoPauloDateKey(appointment.data) === dateKey &&
                  (!appointment.profissionalId ||
                    visibleProfessionals.some((item) => item.id === appointment.profissionalId)),
              ).length;

              return (
                <section
                  key={dateKey}
                  className={`min-h-[560px] border-r border-slate-300 last:border-r-0 dark:border-slate-700 ${
                    saturday
                      ? "bg-violet-50/35 dark:bg-violet-500/[0.035]"
                      : sunday
                        ? "bg-rose-50/45 dark:bg-rose-500/[0.035]"
                        : "bg-white dark:bg-slate-950"
                  }`}
                >
                  <a
                    href={agendaHref(day, profissionalFiltro, "day")}
                    className={`flex h-16 items-center justify-between border-b px-3 transition ${
                      active
                        ? "border-violet-300 bg-violet-50 dark:border-violet-500/40 dark:bg-violet-500/10"
                        : saturday
                          ? "border-violet-200 bg-violet-50/90 hover:bg-violet-100 dark:border-violet-500/25 dark:bg-violet-500/10 dark:hover:bg-violet-500/15"
                          : sunday
                            ? "border-rose-200 bg-rose-50/90 hover:bg-rose-100 dark:border-rose-500/25 dark:bg-rose-500/10 dark:hover:bg-rose-500/15"
                            : "border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-900"
                    }`}
                  >
                    <div>
                      <p
                        className={`text-[10px] font-bold uppercase tracking-[0.16em] ${
                          active
                            ? "text-violet-700 dark:text-violet-200"
                            : saturday
                              ? "text-violet-600 dark:text-violet-300"
                              : sunday
                                ? "text-rose-600 dark:text-rose-300"
                                : "text-slate-400"
                        }`}
                      >
                        {formatWeekday(day)}
                      </p>
                      <p className="mt-0.5 text-lg font-extrabold text-slate-900 dark:text-white">
                        {String(day.getDate()).padStart(2, "0")}
                      </p>
                      {feriadoDoDia(formatDateInput(day)) ? (
                        <p className="max-w-[9rem] truncate text-[10px] font-bold text-rose-600 dark:text-rose-300">
                          {feriadoDoDia(formatDateInput(day))!.nome}
                        </p>
                      ) : null}
                    </div>
                    {!closed ? (
                      <div className="flex flex-col items-end gap-1">
                        <span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-bold text-slate-500 dark:bg-slate-800 dark:text-slate-300">
                          {appointmentCount}
                        </span>
                        {canceladosDia > 0 ? (
                          <span
                            className="rounded-full bg-rose-50 px-2 py-0.5 text-[9px] font-bold text-rose-600 dark:bg-rose-500/10 dark:text-rose-300"
                            title={`${canceladosDia} cancelado(s) neste dia`}
                          >
                            {canceladosDia} cancel.
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                  </a>

                  <div className="space-y-2 p-2">
                    {closed ? (
                      <div className="rounded-md border border-dashed border-slate-300 bg-slate-50 px-3 py-6 text-center text-xs font-semibold text-slate-400 dark:border-slate-700 dark:bg-slate-900">
                        Fechado
                      </div>
                    ) : (
                      <>
                        {items.map((item, itemIndex) => {
                          if (item.kind === "lunch") {
                            return (
                              <div
                                key={`lunch-${dateKey}-${itemIndex}`}
                                className="h-3 rounded-sm border-y border-amber-300/90 bg-amber-100 dark:border-amber-400/30 dark:bg-amber-400/15"
                                title={`${almocoVisual.inicio} às ${almocoVisual.fim}`}
                                aria-label={`Intervalo de ${almocoVisual.inicio} às ${almocoVisual.fim}`}
                              />
                            );
                          }

                          if (item.kind === "block") {
                            const bloqueio = item.bloqueio;
                            return (
                              <button
                                key={`block-${bloqueio.id}`}
                                type="button"
                                onClick={() => onSelectBlock(bloqueio)}
                                className="w-full rounded-md border border-slate-300 bg-slate-100 p-2 text-left transition hover:border-slate-400 hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800"
                              >
                                <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-500">
                                  <Ban size={11} />
                                  {formatTime(bloqueio.data)}–{formatTime(blockEnd(bloqueio))}
                                </div>
                                <p className="mt-1 truncate text-xs font-extrabold uppercase text-slate-700 dark:text-slate-200">
                                  {bloqueio.motivo}
                                </p>
                                <div className="mt-1 flex min-w-0 items-center justify-between gap-2 text-[10px] text-slate-500">
                                  <span className="truncate">{bloqueio.profissional.nome}</span>
                                  {bloqueio.serieId ? (
                                    <span className="inline-flex shrink-0 items-center gap-1" title="Bloqueio recorrente">
                                      <Repeat2 size={10} />
                                      {bloqueio.recorrenciaIndice && bloqueio.recorrenciaTotal
                                        ? `${bloqueio.recorrenciaIndice}/${bloqueio.recorrenciaTotal}`
                                        : ""}
                                    </span>
                                  ) : null}
                                </div>
                              </button>
                            );
                          }

                          const appointment = item.appointment;
                          const palette = getStatusPalette(appointment.status);
                          const professionalIndex = Math.max(
                            0,
                            visibleProfessionals.findIndex(
                              (professional) => professional.id === appointment.profissionalId,
                            ),
                          );
                          const professionalPalette = getPalette(
                            appointment.profissional?.cor || "violet",
                            professionalIndex,
                          );

                          return (
                            <button
                              key={`appointment-${appointment.id}`}
                              type="button"
                              onClick={() => onSelectAppointment(appointment)}
                              className={`w-full overflow-hidden rounded-md border p-2 text-left shadow-sm transition hover:-translate-y-px hover:shadow-md ${ehCancelado(appointment.status) ? "opacity-55" : ""} ${appointment.preReserva === "PENDENTE" ? "border-2 border-dashed opacity-80" : ""} ${appointment.naturezaAtendimento === "RETORNO" ? "agenda-retorno relative" : ""}`}
                              style={{
                                borderColor: palette.border,
                                background: palette.soft,
                                borderLeftWidth: 4,
                                borderLeftColor: palette.solid,
                              }}
                            >
                              <p
                                className="text-[10px] font-extrabold"
                                style={{ color: palette.solid }}
                              >
                                {formatTime(appointment.data)}–{formatTime(appointmentEnd(appointment))}
                              </p>
                              <p className={`mt-1 truncate text-xs font-extrabold uppercase text-slate-900 dark:text-white ${ehCancelado(appointment.status) ? "line-through" : ""}`}>
                                {appointment.cliente.nome}
                              </p>
                              <p className="mt-1 line-clamp-2 text-[10px] leading-4 text-slate-600 dark:text-slate-300">
                                {nomesComExtras(appointment.procedimento, lerProcedimentosExtras(appointment.procedimentosExtras))}
                              </p>
                              <div className="mt-1 flex flex-wrap items-center gap-1">
                                <span
                                  className="inline-flex rounded px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wide"
                                  style={{
                                    backgroundColor: palette.solid,
                                    color: getReadableTextColor(palette.solid),
                                  }}
                                >
                                  {appointment.status}
                                </span>
                                {appointment.preReserva === "PENDENTE" ? (
                                  <span className="inline-flex items-center rounded border border-dashed border-amber-400 bg-amber-50 px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-amber-800 shadow-sm" title="Pré-reserva: ainda não confirmou">
                                    Pré
                                  </span>
                                ) : null}
                                {appointment.primeiraVez ? (
                                  <span className="inline-flex items-center gap-1 rounded bg-fuchsia-600 px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wide text-white shadow-sm" title="Primeira vez no studio">
                                    <Sparkles size={11} />
                                    1ª vez
                                  </span>
                                ) : null}
                                {appointment.naturezaAtendimento === "RETORNO" ? (
                                  <span className="inline-flex items-center gap-1 rounded bg-cyan-600 px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wide text-white shadow-sm">
                                    <CalendarClock size={11} />
                                    Retorno · R$ 0
                                  </span>
                                ) : null}
                                {appointment.sinalPago ? (
                                  <span className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-slate-700 shadow-sm dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100">
                                    <BadgeCheck size={10} className="text-violet-600 dark:text-violet-300" />
                                    Sinal pago
                                  </span>
                                ) : null}
                              </div>
                              <div className="mt-1 flex min-w-0 items-center justify-between gap-2 text-[10px] font-semibold text-slate-400">
                                <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
                                  <span
                                    className="size-1.5 shrink-0 rounded-full"
                                    style={{ backgroundColor: professionalPalette.solid }}
                                  />
                                  <span className="truncate">
                                    {appointment.profissional?.nome || "Sem profissional"}
                                  </span>
                                </span>
                                {appointment.serieId ? (
                                  <span className="inline-flex shrink-0 items-center gap-1" title="Agendamento recorrente">
                                    <Repeat2 size={10} />
                                    {appointment.recorrenciaIndice && appointment.recorrenciaTotal
                                      ? `${appointment.recorrenciaIndice}/${appointment.recorrenciaTotal}`
                                      : ""}
                                  </span>
                                ) : null}
                              </div>
                            </button>
                          );
                        })}

                        {items.length === 0 ? (
                          <div className="rounded-md border border-dashed border-slate-200 px-2 py-5 text-center text-[11px] text-slate-400 dark:border-slate-800">
                            Nenhum atendimento
                          </div>
                        ) : null}

                        <button
                          type="button"
                          onClick={() => {
                            const profissional = visibleProfessionals[0] || profissionais[0];
                            if (!profissional) return;
                            onNovoHorario({
                              data: dateKey,
                              hora: funcionamento?.abertura || DEFAULT_START_TIME,
                              profissionalId: profissional.id,
                            });
                          }}
                          className="flex w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-violet-300 px-2 py-2 text-[11px] font-bold text-violet-700 transition hover:bg-violet-50 dark:border-violet-500/40 dark:text-violet-300 dark:hover:bg-violet-500/10"
                        >
                          <Plus size={13} />
                          Novo
                        </button>
                      </>
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      ) : isClosedDay ? (
        <div className="flex min-h-[360px] items-center justify-center p-6">
          <div className="max-w-md text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-300">
              <CalendarDays size={22} />
            </div>
            <h3 className="mt-4 text-base font-bold text-slate-900 dark:text-white">
              Dia sem atendimento
            </h3>
            <p className="mt-2 text-sm leading-6 text-slate-500 dark:text-slate-400">
              Este dia está marcado como fechado nas configurações da agenda.
            </p>
          </div>
        </div>
      ) : (
        <div
          ref={agendaScrollRef}
          onTouchStart={handleAgendaTouchStart}
          onTouchEnd={handleAgendaTouchEnd}
          className={
            // Espaco extra no final da agenda para que o ultimo horario do
            // dia nao fique escondido: no celular, atras da barra de
            // navegacao de baixo; no computador, colado na borda.
            //
            // A rolagem propria da agenda e mantida nos dois casos - foi o
            // que sempre funcionou bem, sem travar.
            shouldEnableHorizontalScroll
              ? // Com 3+ profissionais a rolagem horizontal e necessaria,
                // entao a rolagem interna permanece (nao da para ter um eixo
                // rolando e o outro livre: o navegador converte "livre" em
                // "com rolagem" sozinho).
                "max-h-[calc(100dvh-165px)] w-full max-w-full overflow-auto overscroll-contain pb-[calc(170px+env(safe-area-inset-bottom))] lg:pb-24"
              : // Ate 2 profissionais (o caso normal) nao ha rolagem
                // horizontal: no computador liberamos os DOIS eixos e quem
                // rola passa a ser a pagina, com uma barra so.
                "max-h-[calc(100dvh-165px)] w-full max-w-full touch-pan-y overflow-y-auto overflow-x-hidden overscroll-contain pb-[calc(170px+env(safe-area-inset-bottom))] lg:max-h-none lg:overflow-visible lg:pb-24"
          }
        >
          <div
            className="relative w-full min-w-0"
            style={{
              display: "grid",
              minWidth: gridMinWidth,
              gridTemplateColumns: `58px repeat(${Math.max(
                visibleProfessionals.length,
                1,
              )}, minmax(0, 1fr))`,
            }}
          >
            <div className="sticky left-0 top-0 z-50 flex h-11 items-center justify-center border-b border-r border-slate-300 bg-white text-violet-700 shadow-[0_2px_5px_rgba(15,23,42,0.08)] dark:border-slate-700 dark:bg-slate-900 dark:text-violet-200">
              <UsersRound size={17} />
            </div>

            {appointmentsByProfessional.map(({ profissional, index }) => {
              const palette = getPalette(profissional.cor, index);

              return (
                <div
                  key={profissional.id}
                  className="sticky top-0 z-40 h-11 border-b border-r border-slate-300 bg-white px-2 shadow-[0_2px_5px_rgba(15,23,42,0.08)] dark:border-slate-700 dark:bg-slate-900"
                >
                  <button
                    type="button"
                    onClick={() => setShowVisibilityPanel(true)}
                    className="flex h-full w-full min-w-0 items-center justify-center gap-2 rounded-md px-1 transition hover:bg-violet-50/80 active:bg-violet-100 dark:hover:bg-violet-500/10 dark:active:bg-violet-500/15"
                    title="Trocar agenda ou profissional"
                    aria-label={`Trocar agenda. Profissional atual: ${profissional.nome}`}
                  >
                    <span
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border shadow-sm"
                      style={{
                        backgroundColor: palette.solid,
                        borderColor: palette.border,
                        color: palette.text,
                      }}
                    >
                      <UserRound size={14} />
                    </span>

                    <div className="min-w-0 text-left">
                      <p className="truncate text-xs font-extrabold text-slate-800 dark:text-slate-100 sm:text-sm">
                        {profissional.nome}
                      </p>

                      {profissional.area ? (
                        <p className="hidden truncate text-[0.64rem] text-slate-400 sm:block">
                          {profissional.area}
                        </p>
                      ) : null}
                    </div>

                    <ChevronDown
                      size={12}
                      className="shrink-0 text-slate-400 sm:hidden"
                    />
                  </button>
                </div>
              );
            })}

            <div
              className="sticky left-0 z-20 border-r border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-950"
              style={{ height: gridHeight }}
            >
              {slots.map((slot) => (
                <div
                  key={slot.label}
                  className="absolute left-0 right-0 border-t border-slate-300 pr-2 pt-1 text-right text-[0.66rem] font-semibold text-slate-500 dark:border-slate-700 dark:text-slate-400"
                  style={{ top: slot.offset }}
                >
                  {slot.label}
                </div>
              ))}

              {currentTimeLine !== null ? (
                <div
                  className="pointer-events-none absolute left-1 right-0 z-30 flex -translate-y-1/2 items-center"
                  style={{ top: currentTimeLine }}
                  aria-label={`Horário atual: ${currentTimeLabel}`}
                >
                  <span className="rounded-md bg-rose-500 px-1.5 py-0.5 text-[0.56rem] font-black leading-none text-white shadow-sm">
                    {currentTimeLabel}
                  </span>
                  <span className="h-px min-w-1 flex-1 bg-rose-500" />
                </div>
              ) : null}
            </div>

            {appointmentsByProfessional.map(
              ({ profissional, appointments, blocks, index }) => {
                const palette = getPalette(profissional.cor, index);

                return (
                  <div
                    key={`grid-${profissional.id}`}
                    className="relative border-r border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-950"
                    style={{ height: gridHeight }}
                  >
                    {slots.slice(0, -1).map((slot, slotIndex) => (
                      <button
                        key={`${profissional.id}-${slot.label}`}
                        type="button"
                        disabled={!slot.startAllowed}
                        onClick={() => abrirNovo(profissional.id, slot.label)}
                        className="absolute left-0 right-0 z-0 border-t border-slate-200 transition enabled:hover:bg-violet-50/80 disabled:cursor-default dark:border-slate-800 dark:enabled:hover:bg-violet-500/10"
                        style={{
                          top: slot.offset,
                          height: slots[slotIndex + 1].offset - slot.offset,
                        }}
                        title={
                          slot.startAllowed
                            ? `Criar agendamento às ${slot.label}`
                            : "Continuação de atendimento iniciado dentro do horário permitido"
                        }
                      >
                        <span className="sr-only">
                          {slot.startAllowed
                            ? `Criar agendamento às ${slot.label}`
                            : `Horário ${slot.label} reservado para continuidade de atendimentos`}
                        </span>
                      </button>
                    ))}

                    {almocoRange ? (
                      <div
                        className="pointer-events-none absolute left-0 right-0 z-[1] border-y border-amber-300/90 bg-amber-100/90 dark:border-amber-400/30 dark:bg-amber-400/15"
                        style={{
                          top: almocoRange.top,
                          height: almocoRange.height,
                        }}
                        title={`${almocoVisual.inicio} às ${almocoVisual.fim}`}
                        aria-label={`Intervalo de ${almocoVisual.inicio} às ${almocoVisual.fim}`}
                      />
                    ) : null}

                    {currentTimeLine !== null ? (
                      <div
                        className="pointer-events-none absolute left-0 right-0 z-20 flex items-center"
                        style={{ top: currentTimeLine }}
                      >
                        <span className="h-2.5 w-2.5 -translate-x-1.5 rounded-full border-2 border-white bg-rose-500 shadow-sm dark:border-slate-950" />
                        <span className="h-0.5 flex-1 bg-rose-500/90" />
                      </div>
                    ) : null}

                    {blocks.map((bloqueio) => {
                      const startMinutes = minutesFromStart(bloqueio.data);
                      const endMinutes = minutesFromStart(blockEnd(bloqueio));

                      if (endMinutes <= 0 || startMinutes >= totalMinutes) return null;

                      const top = Math.max(0, startMinutes * MINUTE_HEIGHT + 2);
                      const visibleEnd = Math.min(totalMinutes, endMinutes);
                      const visibleStart = Math.max(0, startMinutes);
                      const height = Math.max(
                        40,
                        (visibleEnd - visibleStart) * MINUTE_HEIGHT - 4,
                      );

                      return (
                        <article
                          key={`block-${bloqueio.id}`}
                          role="button"
                          tabIndex={0}
                          onClick={() => onSelectBlock(bloqueio)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter" || event.key === " ") {
                              onSelectBlock(bloqueio);
                            }
                          }}
                          className="absolute left-0.5 right-0.5 z-10 cursor-pointer overflow-hidden rounded-sm border border-slate-400/80 bg-slate-200 text-left shadow-sm transition hover:bg-slate-300 dark:border-slate-500 dark:bg-slate-700 dark:hover:bg-slate-600"
                          style={{
                            top,
                            height,
                            backgroundImage:
                              "repeating-linear-gradient(135deg, rgba(100,116,139,.12) 0, rgba(100,116,139,.12) 6px, rgba(255,255,255,.18) 6px, rgba(255,255,255,.18) 12px)",
                          }}
                        >
                          <div className="flex h-full min-w-0 flex-col px-2.5 py-1.5">
                            <div className="flex items-start gap-2">
                              <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-slate-700 text-white dark:bg-slate-200 dark:text-slate-800">
                                <Ban size={11} />
                              </span>
                              <div className="min-w-0 flex-1">
                                <p className="text-[0.64rem] font-extrabold leading-tight text-slate-700 dark:text-slate-100 sm:text-[0.7rem]">
                                  {formatTime(bloqueio.data)} - {formatTime(blockEnd(bloqueio))}
                                </p>
                                <p className="mt-0.5 truncate text-[0.72rem] font-extrabold uppercase leading-tight text-slate-900 dark:text-white sm:text-xs">
                                  {bloqueio.motivo}
                                </p>
                              </div>
                              {bloqueio.serieId ? (
                                <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-400/60 bg-white/50 px-1.5 py-1 text-[9px] font-bold text-slate-600 dark:bg-slate-800/70 dark:text-slate-200">
                                  <Repeat2 size={10} />
                                  {bloqueio.recorrenciaIndice && bloqueio.recorrenciaTotal
                                    ? `${bloqueio.recorrenciaIndice}/${bloqueio.recorrenciaTotal}`
                                    : ""}
                                </span>
                              ) : null}
                            </div>

                            {height >= 62 ? (
                              <p className="mt-1 line-clamp-1 text-[0.66rem] font-semibold text-slate-600 dark:text-slate-300">
                                {bloqueio.observacoes || "Horário indisponível"}
                              </p>
                            ) : null}
                          </div>
                        </article>
                      );
                    })}

                    {appointments.map((appointment) => {
                      const startMinutes = minutesFromStart(appointment.data);
                      const endMinutes = minutesFromStart(appointmentEnd(appointment));

                      if (endMinutes <= 0 || startMinutes >= totalMinutes) return null;

                      const top = Math.max(0, startMinutes * MINUTE_HEIGHT + 2);
                      const visibleEnd = Math.min(totalMinutes, endMinutes);
                      const visibleStart = Math.max(0, startMinutes);
                      const height = Math.max(
                        40,
                        (visibleEnd - visibleStart) * MINUTE_HEIGHT - 4,
                      );
                      const note = getAppointmentNote(appointment);
                      const observacaoReal = getObservacaoReal(appointment);
                      const statusPalette = getStatusPalette(appointment.status);
                      const isCompactAppointment = height < 70;
                      const isNextAppointment = nextAppointmentIds.has(appointment.id);
                      const isFocusedAppointment =
                        agendamentoDestacadoId === appointment.id;

                      return (
                        <article
                          key={appointment.id}
                          data-agendamento-id={appointment.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => onSelectAppointment(appointment)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter" || event.key === " ") {
                              onSelectAppointment(appointment);
                            }
                          }}
                          className={`agenda-card absolute left-0.5 right-0.5 z-10 cursor-pointer overflow-hidden rounded-sm border text-left shadow-sm transition-all duration-300 hover:brightness-105 hover:shadow-md sm:left-0.5 sm:right-0.5 ${ehCancelado(appointment.status) ? "opacity-55" : ""} ${appointment.preReserva === "PENDENTE" ? "border-2 border-dashed opacity-75" : ""} ${appointment.naturezaAtendimento === "RETORNO" ? "agenda-retorno" : ""}`}
                          style={{
                            top,
                            height,
                            color: statusPalette.text,
                            borderColor: statusPalette.overlayBorder,
                            background: `linear-gradient(135deg, ${statusPalette.solid}, ${statusPalette.gradientEnd})`,
                            ...({ "--ag-solid": statusPalette.solid, "--ag-end": statusPalette.gradientEnd } as Record<string, string>),
                            boxShadow: isFocusedAppointment
                              ? `0 0 0 3px rgba(124,58,237,.38), 0 12px 30px rgba(124,58,237,.28), inset 3px 0 0 ${palette.solid}`
                              : `inset 3px 0 0 ${palette.solid}`,
                            zIndex: isFocusedAppointment ? 30 : 10,
                            outline: isFocusedAppointment
                              ? "2px solid rgba(167,139,250,.72)"
                              : undefined,
                            outlineOffset: isFocusedAppointment
                              ? "2px"
                              : undefined,
                          }}
                        >
                          <div
                            className={`flex h-full min-w-0 flex-col px-2.5 ${
                              isCompactAppointment ? "py-1" : "py-1.5"
                            }`}
                          >
                            <div className="flex min-w-0 items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex min-w-0 items-center gap-1.5">
                                  <p
                                    className="shrink-0 text-[0.66rem] font-black leading-tight tracking-[0.01em] sm:text-[0.72rem]"
                                    style={{ color: statusPalette.text }}
                                  >
                                    {formatTime(appointment.data)}–{formatTime(appointmentEnd(appointment))}
                                  </p>

                                  {isNextAppointment ? (
                                    <span
                                      className={`inline-flex shrink-0 items-center gap-1 rounded-full border border-white/80 bg-white/90 font-black uppercase tracking-wide text-violet-700 shadow-sm ${
                                        isCompactAppointment
                                          ? "h-2.5 w-2.5 p-0"
                                          : "px-1.5 py-0.5 text-[0.48rem]"
                                      }`}
                                      title="Próximo atendimento"
                                      aria-label="Próximo atendimento"
                                    >
                                      <span
                                        className={`rounded-full bg-violet-600 ${
                                          isCompactAppointment ? "h-2.5 w-2.5" : "h-1.5 w-1.5"
                                        }`}
                                      />
                                      {!isCompactAppointment ? <span>Próximo</span> : null}
                                    </span>
                                  ) : null}
                                </div>
                                <p
                                  className={`mt-0.5 truncate text-[0.78rem] font-black leading-[1.05] sm:text-[0.84rem] ${ehCancelado(appointment.status) ? "line-through" : ""}`}
                                  style={{ color: statusPalette.text }}
                                >
                                  {appointment.cliente.nome}
                                </p>
                              </div>

                              <div className="flex shrink-0 items-center gap-1">
                                {appointment.preReserva === "PENDENTE" ? (
                                  <span
                                    className="inline-flex items-center rounded-md border border-dashed border-amber-400 bg-amber-50 px-1.5 py-1 text-[9px] font-extrabold uppercase tracking-wide text-amber-800 shadow-sm"
                                    title="Pré-reserva: ainda não confirmou"
                                  >
                                    Pré
                                  </span>
                                ) : null}
                                {appointment.primeiraVez ? (
                                  <span
                                    className="inline-flex items-center gap-1 rounded-md bg-fuchsia-600 px-1.5 py-1 text-[10px] font-black uppercase tracking-wide text-white shadow-sm"
                                    title="Primeira vez no studio"
                                  >
                                    <Sparkles size={11} />
                                    1ª vez
                                  </span>
                                ) : null}
                                {appointment.naturezaAtendimento === "RETORNO" ? (
                                  <span
                                    className="inline-flex items-center gap-1 rounded-md bg-cyan-600 px-2 py-1 text-[11px] font-black uppercase tracking-wide text-white shadow-sm"
                                    title="Retorno sem custo: não gera valor"
                                  >
                                    <CalendarClock size={13} />
                                    Retorno
                                    <span className="hidden sm:inline">· sem custo</span>
                                  </span>
                                ) : null}

                                {appointment.sinalPago ? (
                                  <span
                                    className="inline-flex items-center gap-1 rounded-md border border-white/80 bg-white/90 px-1.5 py-1 text-[9px] font-extrabold uppercase tracking-wide text-slate-800 shadow-sm"
                                    title="Sinal pago"
                                  >
                                    <BadgeCheck size={11} className="text-violet-600" />
                                    <span className="hidden xl:inline">Sinal</span>
                                  </span>
                                ) : null}

                                {appointment.serieId ? (
                                  <span
                                    className="hidden shrink-0 items-center gap-1 rounded-md border px-1.5 py-1 text-[10px] font-bold sm:inline-flex"
                                    style={{
                                      color: statusPalette.text,
                                      borderColor: statusPalette.overlayBorder,
                                      backgroundColor: statusPalette.overlayBackground,
                                    }}
                                    title="Agendamento recorrente"
                                  >
                                    <Repeat2 size={11} />
                                    {appointment.recorrenciaIndice && appointment.recorrenciaTotal
                                      ? `${appointment.recorrenciaIndice}/${appointment.recorrenciaTotal}`
                                      : ""}
                                  </span>
                                ) : null}

                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    onMessage(appointment);
                                  }}
                                  className="hidden shrink-0 rounded-md border p-1 transition hover:brightness-95 sm:block"
                                  style={{
                                    color: statusPalette.text,
                                    borderColor: statusPalette.overlayBorder,
                                    backgroundColor: statusPalette.overlayBackground,
                                  }}
                                  aria-label="Criar mensagem"
                                >
                                  <MessageCircle size={12} />
                                </button>
                              </div>
                            </div>

                            {height >= 52 ? (
                              // O PROCEDIMENTO vem sempre primeiro: e o que
                              // precisa ser visto de imediato. A observacao
                              // entra logo depois, na mesma linha, e e
                              // cortada se nao couber - assim horarios curtos
                              // (40-45 min) nao perdem mais o procedimento.
                              <p
                                className={`${
                                  isCompactAppointment ? "mt-0.5" : "mt-1"
                                } line-clamp-1 text-[0.64rem] font-semibold leading-tight sm:text-[0.7rem]`}
                                style={{ color: statusPalette.mutedText }}
                                title={
                                  observacaoReal
                                    ? `${nomesComExtras(appointment.procedimento, lerProcedimentosExtras(appointment.procedimentosExtras))} · ${observacaoReal}`
                                    : nomesComExtras(appointment.procedimento, lerProcedimentosExtras(appointment.procedimentosExtras))
                                }
                              >
                                {nomesComExtras(appointment.procedimento, lerProcedimentosExtras(appointment.procedimentosExtras))}
                                {observacaoReal ? ` · ${observacaoReal}` : ""}
                              </p>
                            ) : null}

                            {height >= 82 ? (
                              <p
                                className="mt-1 line-clamp-1 text-[0.59rem] font-medium opacity-90"
                                style={{ color: statusPalette.mutedText }}
                              >
                                {appointment.status}
                                {appointment.naturezaAtendimento === "RETORNO" ? " · retorno, não gera valor" : ""}
                                {!observacaoReal && note !== appointment.status
                                  ? ` · ${note}`
                                  : ""}
                              </p>
                            ) : null}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                );
              },
            )}
          </div>
        </div>
      )}
        {mostrarBotaoAgora ? (
          <button
            type="button"
            onClick={irParaAgora}
            className="absolute bottom-[calc(6.5rem+env(safe-area-inset-bottom))] right-3 z-[35] inline-flex items-center gap-2 rounded-full border border-rose-200/90 bg-white/90 px-3 py-2 text-[0.68rem] font-extrabold text-rose-600 shadow-[0_8px_24px_rgba(15,23,42,0.16)] backdrop-blur-xl transition active:scale-95 dark:border-rose-400/25 dark:bg-slate-900/90 dark:text-rose-300 lg:hidden"
            aria-label={`Voltar para o horário atual, ${currentTimeLabel}`}
            title={`Agora: ${currentTimeLabel}`}
          >
            <span className="relative flex size-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-400 opacity-50" />
              <span className="relative inline-flex size-2.5 rounded-full bg-rose-500" />
            </span>

            Agora

            <span className="font-black text-slate-500 dark:text-slate-300">
              {currentTimeLabel}
            </span>
          </button>
        ) : null}
      </section>

      {calendarOpen && typeof document !== "undefined"
        ? createPortal(
            <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[1px]">
              <button
                type="button"
                aria-label="Fechar calendário"
                onClick={closeCalendar}
                className="absolute inset-0"
              />

              <div
                role="dialog"
                aria-modal="true"
                aria-label="Selecionar data"
                className="relative z-10 w-full max-w-[340px] overflow-hidden rounded-xl bg-white shadow-2xl shadow-slate-950/30 dark:bg-slate-900"
              >
                <div className="bg-gradient-to-br from-violet-700 to-fuchsia-600 px-6 pb-5 pt-4 text-white">
                  <p className="text-[0.68rem] font-bold uppercase tracking-[0.18em] text-violet-100">
                    Data
                  </p>
                  <p className="mt-1 text-2xl font-bold tracking-tight">
                    {formatSelectedDateTitle(calendarDraftDate)}
                  </p>
                </div>

                <div className="px-5 pb-4 pt-5">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-bold text-slate-700 dark:text-slate-100">
                      {formatMonthYear(calendarViewDate)}
                    </p>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => changeCalendarMonth(-1)}
                        className="flex h-9 w-9 items-center justify-center rounded-full text-slate-500 transition hover:bg-violet-50 hover:text-violet-700 dark:text-slate-300 dark:hover:bg-violet-500/10 dark:hover:text-violet-200"
                        aria-label="Mês anterior"
                      >
                        <ChevronLeft size={20} />
                      </button>

                      <button
                        type="button"
                        onClick={() => changeCalendarMonth(1)}
                        className="flex h-9 w-9 items-center justify-center rounded-full text-slate-500 transition hover:bg-violet-50 hover:text-violet-700 dark:text-slate-300 dark:hover:bg-violet-500/10 dark:hover:text-violet-200"
                        aria-label="Próximo mês"
                      >
                        <ChevronRight size={20} />
                      </button>
                    </div>
                  </div>

                  <div className="mt-4 grid grid-cols-7 text-center">
                    {["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map(
                      (label) => (
                        <span
                          key={label}
                          className={`py-2 text-[0.68rem] font-semibold ${
                            label === "Dom" ? "text-sky-600 dark:text-sky-300" : "text-slate-500 dark:text-slate-400"
                          }`}
                        >
                          {label}
                        </span>
                      ),
                    )}
                  </div>

                  <div className="grid grid-cols-7 gap-y-1 text-center">
                    {calendarDays.map((day) => {
                      const inCurrentMonth =
                        day.getMonth() === calendarViewDate.getMonth();
                      const selected = isSameDay(day, calendarDraftDate);
                      const todayDay = isSameDay(day, today);
                      const diaISO = formatDateInput(day);
                      const clientesNoDia = resumoMesAtual?.comCliente.get(diaISO) ?? 0;
                      const feriado = feriadoDoDia(diaISO);
                      const bloqueio = resumoMesAtual?.bloqueados.get(diaISO);
                      const fechado = Boolean(bloqueio) || Boolean(feriado && feriado.tipo !== "facultativo");
                      const motivoFechado = bloqueio || feriado?.nome || "";
                      const domingo = day.getDay() === 0;

                      return (
                        <button
                          key={diaISO}
                          title={
                            fechado
                              ? `Fechado: ${motivoFechado}`
                              : clientesNoDia > 0
                                ? `${clientesNoDia} atendimento${clientesNoDia === 1 ? "" : "s"}`
                                : undefined
                          }
                          type="button"
                          onClick={() => {
                            setCalendarDraftDate(new Date(day));
                            if (!inCurrentMonth) {
                              setCalendarViewDate(
                                new Date(day.getFullYear(), day.getMonth(), 1),
                              );
                            }
                          }}
                          className={`relative mx-auto flex h-9 w-9 items-center justify-center rounded-full text-sm font-semibold transition ${
                            selected
                              ? "bg-violet-700 text-white shadow-md shadow-violet-700/25"
                              : fechado && inCurrentMonth
                                ? "bg-rose-50 text-rose-500 line-through decoration-rose-300 hover:bg-rose-100 dark:bg-rose-500/10 dark:text-rose-300"
                                : todayDay
                                  ? "ring-1 ring-violet-400 text-violet-700 hover:bg-violet-50 dark:text-violet-200"
                                  : domingo && inCurrentMonth
                                    ? "bg-sky-50 text-sky-700 hover:bg-sky-100 dark:bg-sky-500/10 dark:text-sky-300"
                                    : inCurrentMonth
                                    ? "text-slate-700 hover:bg-violet-50 hover:text-violet-700 dark:text-slate-200 dark:hover:bg-violet-500/10"
                                    : "text-slate-300 hover:bg-slate-50 dark:text-slate-600 dark:hover:bg-slate-800"
                          }`}
                        >
                          {day.getDate()}
                          {clientesNoDia > 0 && inCurrentMonth ? (
                            <span
                              className={`absolute bottom-0.5 left-1/2 size-1.5 -translate-x-1/2 rounded-full ${
                                selected ? "bg-white" : "bg-emerald-500"
                              }`}
                            />
                          ) : null}
                        </button>
                      );
                    })}
                  </div>

                  <div className="mt-3 flex items-center justify-center gap-4 text-[0.68rem] font-semibold text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="size-1.5 rounded-full bg-emerald-500" /> Tem cliente
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="size-3 rounded-full bg-rose-100 dark:bg-rose-500/20" /> Fechado
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="size-3 rounded-full bg-sky-100 dark:bg-sky-500/20" /> Domingo
                    </span>
                  </div>

                  <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => {
                        const currentToday = new Date();
                        setCalendarDraftDate(currentToday);
                        setCalendarViewDate(
                          new Date(
                            currentToday.getFullYear(),
                            currentToday.getMonth(),
                            1,
                          ),
                        );
                      }}
                      className="px-2 py-2 text-xs font-bold uppercase tracking-wide text-violet-700 transition hover:text-violet-900 dark:text-violet-300"
                    >
                      Hoje
                    </button>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={closeCalendar}
                        className="rounded-lg px-4 py-2 text-xs font-bold uppercase tracking-wide text-violet-700 transition hover:bg-violet-50 dark:text-violet-300 dark:hover:bg-violet-500/10"
                      >
                        Cancelar
                      </button>

                      <button
                        type="button"
                        onClick={confirmCalendarDate}
                        className="rounded-lg px-4 py-2 text-xs font-bold uppercase tracking-wide text-violet-700 transition hover:bg-violet-50 dark:text-violet-300 dark:hover:bg-violet-500/10"
                      >
                        OK
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}