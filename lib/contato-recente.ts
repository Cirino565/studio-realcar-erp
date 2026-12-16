/**
 * Trava unica de mensagens de "chamada" para a mesma cliente.
 *
 * Chamada = mensagem que convida a cliente a voltar (retorno/reativacao,
 * aniversario, promocao, lembrete de sessoes do pacote). Se ela recebeu uma nos ultimos 15 dias, nenhuma
 * outra lista oferece mandar de novo: aparece "recebeu mensagem ha X dias".
 * Confirmacao, pos-atendimento e avisos de falta NAO contam (sao do dia a dia).
 *
 * Uma unica consulta pequena (usa o indice clienteId + createdAt).
 */
import { prisma } from "@/lib/prisma";

export const DIAS_ENTRE_CHAMADAS = 15;

export const CATEGORIAS_CHAMADA = ["Reativação", "Aniversário", "Promoção", "Pacote", "Remarcação"] as const;

const UM_DIA_MS = 24 * 60 * 60 * 1000;

export type ChamadaRecente = {
  categoria: string;
  em: Date;
};

/**
 * Ultima mensagem de chamada (dos ultimos 15 dias) de cada cliente.
 * Quem nao recebeu nada nesse prazo nao aparece no mapa.
 */
export async function chamadasRecentes(
  clienteIds: number[],
  opcoes: { ignorar?: string[]; agora?: Date } = {},
): Promise<Map<number, ChamadaRecente>> {
  const ids = Array.from(new Set(clienteIds.filter((id) => Number.isInteger(id) && id > 0)));
  const resultado = new Map<number, ChamadaRecente>();
  if (ids.length === 0) return resultado;

  const agora = opcoes.agora ?? new Date();
  const ignorar = new Set(opcoes.ignorar ?? []);
  const categorias = CATEGORIAS_CHAMADA.filter((categoria) => !ignorar.has(categoria));
  if (categorias.length === 0) return resultado;

  const registros = await prisma.comunicacaoRegistro.findMany({
    where: {
      clienteId: { in: ids },
      categoria: { in: categorias },
      createdAt: { gte: new Date(agora.getTime() - DIAS_ENTRE_CHAMADAS * UM_DIA_MS) },
      OR: [{ status: "Enviada" }, { enviadoEm: { not: null } }],
    },
    select: { clienteId: true, categoria: true, createdAt: true, enviadoEm: true },
    orderBy: { createdAt: "desc" },
  });

  for (const registro of registros) {
    if (!registro.clienteId || resultado.has(registro.clienteId)) continue;
    resultado.set(registro.clienteId, {
      categoria: registro.categoria,
      em: registro.enviadoEm ?? registro.createdAt,
    });
  }

  return resultado;
}

function rotuloCategoria(categoria: string) {
  if (categoria === "Reativação") return "retorno";
  if (categoria === "Aniversário") return "aniversário";
  if (categoria === "Promoção") return "promoção";
  if (categoria === "Pacote") return "sessões do pacote";
  if (categoria === "Remarcação") return "remarcar";
  return categoria.toLowerCase();
}

export function diasDesdeChamada(chamada: ChamadaRecente, agora: Date = new Date()) {
  return Math.max(0, Math.floor((agora.getTime() - chamada.em.getTime()) / UM_DIA_MS));
}

/** "Recebeu mensagem de aniversário há 5 dias" / "... hoje". */
export function textoChamadaRecente(chamada: ChamadaRecente, agora: Date = new Date()) {
  const dias = diasDesdeChamada(chamada, agora);
  const quando = dias === 0 ? "hoje" : dias === 1 ? "ontem" : `há ${dias} dias`;
  return `Recebeu mensagem de ${rotuloCategoria(chamada.categoria)} ${quando}`;
}

/** Quando a trava acaba (a cliente pode ser chamada de novo). */
export function liberaEm(chamada: ChamadaRecente) {
  return new Date(chamada.em.getTime() + DIAS_ENTRE_CHAMADAS * UM_DIA_MS);
}
