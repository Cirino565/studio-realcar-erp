import { prisma } from "@/lib/prisma";
import { feriadoDoDia } from "@/lib/feriados";
import { somarDiasISO } from "@/lib/horarios-livres";

/*
 * Dias em que o Studio NAO atende nas proximas semanas, para a atendente
 * virtual nao dizer "funcionamos" num dia fechado: domingo/dia sem horario,
 * feriado e dia bloqueado na Agenda (bloqueio de 6 h ou mais para todas as
 * profissionais ativas). Dia com bloqueio parcial vai como "horario reduzido".
 * Uma consulta pequena, guardada 10 minutos.
 */

const DIAS = 21;
const MINUTOS_DIA_FECHADO = 6 * 60;
const MINUTOS_REDUZIDO = 2 * 60;
const GUARDA_MS = 10 * 60 * 1000;

declare global {
  var __diasFechadosIa: { ate: number; chave: string; texto: string } | undefined;
}

const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

function rotulo(dia: string) {
  const semana = SEMANA[new Date(`${dia}T12:00:00Z`).getUTCDay()];
  return `${semana} ${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
}

export type DiaFechado = { dia: string; motivo: string; parcial: boolean };

export async function diasFechados(hojeISO: string, abreNoSabado: boolean, abreNoDomingo: boolean): Promise<DiaFechado[]> {
  const fim = somarDiasISO(hojeISO, DIAS);
  const [profissionais, bloqueios] = await Promise.all([
    prisma.profissional.findMany({ where: { status: "Ativa" }, select: { id: true } }),
    prisma.bloqueioAgenda.findMany({
      where: {
        status: "Ativo",
        data: { gte: new Date(`${hojeISO}T00:00:00-03:00`), lt: new Date(`${fim}T00:00:00-03:00`) },
      },
      select: { profissionalId: true, data: true, duracao: true, motivo: true },
    }),
  ]);
  const formato = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  // dia -> profissional -> minutos bloqueados (e o motivo mais comum)
  const porDia = new Map<string, { minutos: Map<number, number>; motivo: string }>();
  for (const bloqueio of bloqueios) {
    const dia = formato.format(bloqueio.data);
    const atual = porDia.get(dia) ?? { minutos: new Map<number, number>(), motivo: bloqueio.motivo };
    atual.minutos.set(
      bloqueio.profissionalId,
      (atual.minutos.get(bloqueio.profissionalId) ?? 0) + Math.max(0, bloqueio.duracao || 0),
    );
    porDia.set(dia, atual);
  }

  const ids = profissionais.map((item) => item.id);
  const lista: DiaFechado[] = [];
  for (let i = 0; i < DIAS; i += 1) {
    const dia = somarDiasISO(hojeISO, i);
    const semana = new Date(`${dia}T12:00:00Z`).getUTCDay();
    if ((semana === 0 && !abreNoDomingo) || (semana === 6 && !abreNoSabado)) continue; // ja dito no funcionamento
    const feriado = feriadoDoDia(dia);
    if (feriado && feriado.tipo !== "facultativo") {
      lista.push({ dia, motivo: feriado.nome, parcial: false });
      continue;
    }
    const bloqueado = porDia.get(dia);
    if (!bloqueado || ids.length === 0) continue;
    const minutos = ids.map((id) => bloqueado.minutos.get(id) ?? 0);
    if (minutos.every((valor) => valor >= MINUTOS_DIA_FECHADO)) {
      lista.push({ dia, motivo: bloqueado.motivo || "agenda fechada", parcial: false });
    } else if (minutos.every((valor) => valor >= MINUTOS_REDUZIDO)) {
      lista.push({ dia, motivo: bloqueado.motivo || "horário reduzido", parcial: true });
    }
  }
  return lista;
}

/** Texto para as instrucoes da atendente (guardado 10 minutos). */
export async function textoDiasFechados(hojeISO: string, abreNoSabado: boolean, abreNoDomingo: boolean) {
  const chave = `${hojeISO}|${abreNoSabado}|${abreNoDomingo}`;
  const guardado = globalThis.__diasFechadosIa;
  if (guardado && guardado.chave === chave && guardado.ate > Date.now()) return guardado.texto;
  const lista = await diasFechados(hojeISO, abreNoSabado, abreNoDomingo).catch(() => null);
  if (!lista) return "";
  const fechados = lista.filter((item) => !item.parcial).map((item) => `${rotulo(item.dia)} (${item.motivo})`);
  const reduzidos = lista.filter((item) => item.parcial).map((item) => rotulo(item.dia));
  const partes: string[] = [];
  if (fechados.length) partes.push(`FECHADO (não atende, nem encaixe): ${fechados.join("; ")}.`);
  if (reduzidos.length) partes.push(`Horário reduzido (confira com ver_horarios_livres antes de falar horário): ${reduzidos.join(", ")}.`);
  const texto = partes.join("\n");
  globalThis.__diasFechadosIa = { ate: Date.now() + GUARDA_MS, chave, texto };
  return texto;
}
