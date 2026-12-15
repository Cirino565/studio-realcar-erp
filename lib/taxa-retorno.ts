import { prisma } from "@/lib/prisma";

/**
 * Taxa de retorno por procedimento (Painel do Dono).
 *
 * Para cada procedimento com prazo para considerar retorno (Configuracoes >
 * servicos; vazio = o prazo do lembrete):
 * olha a PRIMEIRA vez que cada cliente fez aquele procedimento. Se ja passou o
 * prazo desde essa primeira vez, a cliente "ja devia ter voltado". Voltou =
 * fez o mesmo procedimento de novo depois (atendimento concluido). Retorno
 * clinico gratuito nao conta como fazer de novo. Separado pela origem da
 * cliente. Conta pessoas, uma vez por procedimento. Uma consulta so.
 */

import type { GrupoOrigem } from "@/lib/taxa-retorno-nomes";

export type { GrupoOrigem } from "@/lib/taxa-retorno-nomes";

export type ContagemRetorno = { deviam: number; voltaram: number; naoVoltaram: number };

export type RetornoProcedimento = {
  procedimento: string;
  prazoDias: number;
  total: ContagemRetorno;
  porOrigem: Record<GrupoOrigem, ContagemRetorno>;
};

const UM_DIA_MS = 24 * 60 * 60 * 1000;

function semAcento(valor?: string | null) {
  return (valor || "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
}

export function grupoDaOrigem(origem?: string | null): GrupoOrigem {
  const texto = semAcento(origem);
  if (texto.includes("google")) return "google";
  if (texto.includes("instagram") || texto.includes("facebook") || texto.includes("meta")) return "instagram";
  if (texto.includes("indica")) return "indicacao";
  return "outros";
}

const vazio = (): ContagemRetorno => ({ deviam: 0, voltaram: 0, naoVoltaram: 0 });

export function calcularTaxaRetorno(
  procedimentos: { nome: string; intervaloRetornoDias: number | null; prazoConsiderarRetornoDias?: number | null }[],
  atendimentos: { clienteId: number; procedimento: string | null; data: Date; origem: string | null }[],
  agora: Date = new Date(),
): RetornoProcedimento[] {
  const prazos = new Map<string, number>();
  for (const item of procedimentos) {
    // Prazo proprio para medir; vazio = o mesmo do lembrete.
    const prazo = item.prazoConsiderarRetornoDias || item.intervaloRetornoDias;
    if (prazo && prazo > 0) prazos.set(item.nome.trim(), prazo);
  }

  // procedimento -> cliente -> { primeira, voltou, origem }
  const mapa = new Map<string, Map<number, { primeira: Date; voltou: boolean; origem: string | null }>>();
  for (const atendimento of atendimentos) {
    const nome = (atendimento.procedimento || "").trim();
    if (!prazos.has(nome)) continue;
    let clientes = mapa.get(nome);
    if (!clientes) {
      clientes = new Map();
      mapa.set(nome, clientes);
    }
    const atual = clientes.get(atendimento.clienteId);
    if (!atual) {
      clientes.set(atendimento.clienteId, { primeira: atendimento.data, voltou: false, origem: atendimento.origem });
    } else if (atendimento.data.getTime() - atual.primeira.getTime() >= 12 * 60 * 60 * 1000) {
      // Lista vem em ordem de data: outra visita (em outro dia) = voltou.
      atual.voltou = true;
    }
  }

  const resultado: RetornoProcedimento[] = [];
  for (const [procedimento, prazoDias] of prazos) {
    const total = vazio();
    const porOrigem = { google: vazio(), instagram: vazio(), indicacao: vazio(), outros: vazio() };
    for (const item of mapa.get(procedimento)?.values() ?? []) {
      if (agora.getTime() - item.primeira.getTime() < prazoDias * UM_DIA_MS) continue;
      const grupo = porOrigem[grupoDaOrigem(item.origem)];
      for (const contagem of [total, grupo]) {
        contagem.deviam += 1;
        if (item.voltou) contagem.voltaram += 1;
        else contagem.naoVoltaram += 1;
      }
    }
    if (total.deviam > 0) resultado.push({ procedimento, prazoDias, total, porOrigem });
  }
  return resultado.sort((a, b) => b.total.deviam - a.total.deviam);
}

export async function obterTaxaRetorno(agora: Date = new Date()): Promise<RetornoProcedimento[]> {
  try {
    const procedimentos = await prisma.procedimentoServico.findMany({
      where: { OR: [{ intervaloRetornoDias: { gt: 0 } }, { prazoConsiderarRetornoDias: { gt: 0 } }] },
      select: { nome: true, intervaloRetornoDias: true, prazoConsiderarRetornoDias: true },
    });
    if (procedimentos.length === 0) return [];
    const atendimentos = await prisma.agendamento.findMany({
      where: {
        status: "Atendido",
        procedimento: { in: procedimentos.map((item) => item.nome) },
        NOT: { naturezaAtendimento: "RETORNO" },
        data: { lte: agora },
      },
      select: { clienteId: true, procedimento: true, data: true, cliente: { select: { origem: true } } },
      orderBy: { data: "asc" },
    });
    return calcularTaxaRetorno(
      procedimentos,
      atendimentos.map((item) => ({
        clienteId: item.clienteId,
        procedimento: item.procedimento,
        data: item.data,
        origem: item.cliente?.origem ?? null,
      })),
      agora,
    );
  } catch (erro) {
    console.error("[taxa-retorno]", erro);
    return [];
  }
}
