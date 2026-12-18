"use server";

import { Prisma } from "@prisma/client";

import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

// Calendario da Agenda: quais dias tem cliente e quais estao bloqueados.
// Uma consulta pequena por mes (so os dias, sem os horarios), feita quando o
// calendario e aberto.

const MINUTOS_DIA_FECHADO = 6 * 60; // bloqueio de 6 h ou mais no dia = fechado

function diaValido(valor: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(valor);
}

export async function resumoDoCalendario(inicio: string, fim: string) {
  await requirePermission("agenda.visualizar");
  if (!diaValido(inicio) || !diaValido(fim) || fim < inicio) return { comCliente: [], bloqueados: [] };
  const de = new Date(`${inicio}T00:00:00-03:00`);
  const ate = new Date(`${fim}T23:59:59-03:00`);

  const [dias, bloqueios] = await Promise.all([
    prisma.$queryRaw<Array<{ dia: string; total: number }>>(Prisma.sql`
      SELECT to_char(("data" AT TIME ZONE 'UTC') AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD') AS "dia",
             COUNT(*)::int AS "total"
      FROM "Agendamento"
      WHERE "data" >= ${de} AND "data" <= ${ate} AND "status" <> 'Cancelado'
      GROUP BY 1
    `),
    prisma.bloqueioAgenda.findMany({
      where: { data: { gte: de, lte: ate }, status: "Ativo" },
      select: { data: true, duracao: true, motivo: true },
    }),
  ]);

  const porDia = new Map<string, { minutos: number; motivo: string }>();
  const formato = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  for (const bloqueio of bloqueios) {
    const dia = formato.format(bloqueio.data);
    const atual = porDia.get(dia) ?? { minutos: 0, motivo: bloqueio.motivo };
    atual.minutos += Math.max(0, bloqueio.duracao || 0);
    porDia.set(dia, atual);
  }

  return {
    comCliente: dias.map((item) => ({ dia: item.dia, total: Number(item.total) })),
    bloqueados: Array.from(porDia.entries())
      .filter(([, valor]) => valor.minutos >= MINUTOS_DIA_FECHADO)
      .map(([dia, valor]) => ({ dia, motivo: valor.motivo })),
  };
}
