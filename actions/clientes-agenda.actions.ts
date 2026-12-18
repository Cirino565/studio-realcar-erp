"use server";

import { Prisma } from "@prisma/client";

import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

// Busca de clientes da Agenda: o banco procura quando a pessoa digita, em vez
// de a Agenda carregar a lista inteira de clientes toda vez que abre (era o
// que deixava a Agenda mais lenta a cada cliente nova).

export type ClienteDaAgenda = {
  id: number;
  nome: string;
  telefone: string;
  whatsapp: string | null;
  areaEstetica: boolean;
  areaCilios: boolean;
};

const COM_ACENTO = "ÁÀÂÃÄáàâãäÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñ";
const SEM_ACENTO = "AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNn";

function semAcento(valor: string) {
  return valor
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function paraLike(valor: string) {
  return `%${valor.replace(/[\\%_]/g, (letra) => `\\${letra}`)}%`;
}

/**
 * Ate 8 clientes pelo nome (sem ligar para acento e maiuscula) ou pelo
 * telefone/WhatsApp (so os numeros).
 */
export async function buscarClientesAgenda(termo: string, minimoDigitos = 2): Promise<ClienteDaAgenda[]> {
  await requirePermission("agenda.visualizar");
  const texto = semAcento(String(termo || "")).slice(0, 80);
  const digitos = String(termo || "").replace(/\D/g, "").slice(0, 15);
  const porNome = texto.length >= 2;
  const porTelefone = digitos.length >= Math.max(2, minimoDigitos);
  if (!porNome && !porTelefone) return [];

  const condicoes: Prisma.Sql[] = [];
  if (porNome) {
    condicoes.push(
      Prisma.sql`lower(translate("nome", ${COM_ACENTO}, ${SEM_ACENTO})) LIKE ${paraLike(texto)} ESCAPE '\\'`,
    );
  }
  if (porTelefone) {
    const like = paraLike(digitos);
    condicoes.push(Prisma.sql`regexp_replace("telefone", '\\D', '', 'g') LIKE ${like}`);
    condicoes.push(Prisma.sql`regexp_replace(coalesce("whatsapp", ''), '\\D', '', 'g') LIKE ${like}`);
  }

  return prisma.$queryRaw<ClienteDaAgenda[]>(Prisma.sql`
    SELECT "id", "nome", "telefone", "whatsapp", "areaEstetica", "areaCilios"
    FROM "Cliente"
    WHERE ${Prisma.join(condicoes, " OR ")}
    ORDER BY "nome" ASC, "id" ASC
    LIMIT 8
  `);
}

/** Clientes pelo numero da ficha (ex.: quem esta na lista Para remarcar). */
export async function clientesAgendaPorIds(ids: number[]): Promise<ClienteDaAgenda[]> {
  await requirePermission("agenda.visualizar");
  const lista = Array.from(new Set((ids || []).map(Number).filter((id) => Number.isInteger(id) && id > 0))).slice(0, 50);
  if (lista.length === 0) return [];
  return prisma.cliente.findMany({
    where: { id: { in: lista } },
    select: { id: true, nome: true, telefone: true, whatsapp: true, areaEstetica: true, areaCilios: true },
  });
}
