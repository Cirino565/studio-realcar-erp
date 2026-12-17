import { prisma } from "@/lib/prisma";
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

// Horarios livres da semana de uma profissional (sem checar login): usado
// pela tela "Horarios livres" (que checa a permissao antes) e pela atendente
// virtual (IA) do WhatsApp. Copia fiel das regras da agenda.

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

function addMinutes(date: Date, minutes: number) {
  const next = new Date(date);
  next.setMinutes(next.getMinutes() + minutes);
  return next;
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

function montarHorario(data: string, hora: string) {
  return parseLocalDateTime(`${data}T${hora}`);
}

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

export async function calcularHorariosLivresSemana({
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

