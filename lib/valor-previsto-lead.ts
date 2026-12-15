import type { Prisma } from "@prisma/client";

import { prisma } from "@/lib/prisma";

/**
 * "Valor previsto" do lead pelo preco do procedimento de interesse.
 *
 * - Lead com valor vazio/R$ 0,00 e interesse que e um procedimento cadastrado:
 *   recebe o preco desse procedimento (marcado como automatico).
 * - Interesse trocado e o valor ainda e o automatico: vai para o preco do novo.
 * - Valor digitado a mao: nunca e mexido.
 * Procedimento com versao "pacote": usa o preco da sessao avulsa (o que nao
 * tem "pacote" no nome). Na duvida (mais de um procedimento possivel), nao preenche.
 */

type Banco = Prisma.TransactionClient | typeof prisma;

const ETAPAS_FECHADAS = new Set(["Convertido", "Perdido"]);

function chave(texto?: string | null) {
  return (texto || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export type PrecoProcedimento = { nome: string; valorPadrao: number };

/** Preco da sessao avulsa do procedimento com esse nome (ou null). */
export function precoDoInteresse(interesse: string | null | undefined, procedimentos: PrecoProcedimento[]): number | null {
  const alvo = chave(interesse);
  if (!alvo) return null;
  const avulsos = procedimentos.filter((item) => item.valorPadrao > 0 && !chave(item.nome).includes("pacote"));
  const exato = avulsos.filter((item) => chave(item.nome) === alvo);
  if (exato.length === 1) return Math.round(exato[0].valorPadrao * 100) / 100;
  if (exato.length > 1) return null;
  // "Limpeza de pele profunda" no interesse e "Limpeza de pele profunda (60 min)"
  // no cadastro: aceita se for o UNICO que comeca igual.
  const parecidos = avulsos.filter((item) => chave(item.nome).startsWith(`${alvo} `) || chave(item.nome).startsWith(`${alvo}(`));
  return parecidos.length === 1 ? Math.round(parecidos[0].valorPadrao * 100) / 100 : null;
}

async function listarPrecos(db: Banco): Promise<PrecoProcedimento[]> {
  return db.procedimentoServico.findMany({ select: { nome: true, valorPadrao: true } });
}

/** Ajusta o valor previsto de um lead (chamar depois de criar/editar). */
export async function ajustarValorPrevistoDoLead(leadId: number, db: Banco = prisma) {
  const lead = await db.lead.findUnique({
    where: { id: leadId },
    select: { interesse: true, valorPrevisto: true, valorPrevistoAutomatico: true, etapa: true },
  });
  if (!lead || ETAPAS_FECHADAS.has(lead.etapa)) return;
  const vazio = !lead.valorPrevisto || lead.valorPrevisto <= 0;
  if (!vazio && !lead.valorPrevistoAutomatico) return; // digitado a mao
  const preco = precoDoInteresse(lead.interesse, await listarPrecos(db));
  if (preco !== null) {
    if (lead.valorPrevisto !== preco || !lead.valorPrevistoAutomatico) {
      await db.lead.update({ where: { id: leadId }, data: { valorPrevisto: preco, valorPrevistoAutomatico: true } });
    }
  } else if (lead.valorPrevistoAutomatico) {
    // Interesse sem preco: tira o valor automatico do interesse anterior.
    await db.lead.update({ where: { id: leadId }, data: { valorPrevisto: 0, valorPrevistoAutomatico: false } });
  }
}

/** Leads abertos com R$ 0,00 e interesse: preenche (roda ao subir, leve). */
export async function preencherValorPrevistoAbertos() {
  const leads = await prisma.lead.findMany({
    where: { valorPrevisto: 0, interesse: { not: null }, etapa: { notIn: Array.from(ETAPAS_FECHADAS) } },
    select: { id: true, interesse: true },
  });
  if (leads.length === 0) return 0;
  const precos = await listarPrecos(prisma);
  let preenchidos = 0;
  for (const lead of leads) {
    const preco = precoDoInteresse(lead.interesse, precos);
    if (preco === null) continue;
    await prisma.lead.updateMany({
      where: { id: lead.id, valorPrevisto: 0 },
      data: { valorPrevisto: preco, valorPrevistoAutomatico: true },
    });
    preenchidos += 1;
  }
  return preenchidos;
}
