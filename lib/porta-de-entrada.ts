import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/prisma";

/**
 * Relatorio "Porta de entrada": o primeiro procedimento PAGO de cada cliente
 * e a porta por onde ela entrou. Mostra se quem entrou pela limpeza de pele
 * comprou outro procedimento depois e se voltou para outra limpeza.
 *
 * So conta o que foi pago de verdade: itens de servico de vendas ativas e
 * pagas, com valor maior que zero (sessao de pacote ja pago e retorno gratis
 * ficam fora; sinal de horario futuro nao e venda, entao tambem fica fora).
 * A conta pesada (juntar vendas, clientes e origem) e feita no banco; so as
 * linhas de servico pago voltam, e a pagina manda para a tela so o resumo.
 */

export type GrupoEntrada = "google" | "instagram" | "indicacao" | "organico";

export const NOMES_GRUPO: Record<GrupoEntrada, string> = {
  google: "Anúncio Google",
  instagram: "Anúncio Instagram",
  indicacao: "Indicação",
  organico: "Sem anúncio / orgânico",
};

export const ORDEM_GRUPOS: GrupoEntrada[] = ["google", "instagram", "indicacao", "organico"];

export type CompraServico = {
  clienteId: number;
  nome: string;
  dia: string; // AAAA-MM-DD (Sao Paulo)
  procedimento: string;
  valor: number;
  grupo: GrupoEntrada;
  // false = produto ou kit (entra no total gasto, mas nao e porta de entrada
  // nem "outro procedimento"). Sem o campo = servico.
  servico?: boolean;
};

export type LinhaPorta = {
  procedimento: string;
  clientes: number;
  porGrupo: Record<GrupoEntrada, number>;
  // Tudo o que essas clientes pagaram ate hoje (servicos e produtos).
  gastoTotal: number;
  mediaPorCliente: number;
};

export type LinhaGrupo = {
  grupo: GrupoEntrada;
  entraram: number;
  compraramOutro: number;
  valorOutros: number;
  voltaramLimpeza: number;
};

export type PessoaQueComprou = {
  nome: string;
  grupo: GrupoEntrada;
  entrada: string; // dia da primeira limpeza
  procedimentos: string[];
  valor: number;
  mesmoDia: boolean; // comprou o outro procedimento no mesmo dia da limpeza
};

export type ResultadoPortaEntrada = {
  totalClientesQueEntraram: number; // por qualquer porta, no periodo
  portas: LinhaPorta[]; // portas de entrada, da que mais trouxe clientes
  limpeza: LinhaGrupo;
  porGrupo: LinhaGrupo[];
  pessoas: PessoaQueComprou[];
  recentes: number; // entraram pela limpeza ha menos de 60 dias (pouco tempo para voltar)
};

function normalizar(texto: string) {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

export function ehLimpeza(procedimento: string) {
  return normalizar(procedimento).includes("limpeza");
}

function diasEntre(a: string, b: string) {
  const [ya, ma, da] = a.split("-").map(Number);
  const [yb, mb, db] = b.split("-").map(Number);
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86400000);
}

function linhaVazia(grupo: GrupoEntrada): LinhaGrupo {
  return { grupo, entraram: 0, compraramOutro: 0, valorOutros: 0, voltaramLimpeza: 0 };
}

/** Conta pura (sem banco): recebe as compras pagas em ordem de data. */
export function calcularPortaEntrada(
  compras: CompraServico[],
  inicio: string,
  fim: string,
  hoje: string,
): ResultadoPortaEntrada {
  const porCliente = new Map<number, CompraServico[]>();
  const gastoPorCliente = new Map<number, number>();
  for (const compra of compras) {
    gastoPorCliente.set(compra.clienteId, (gastoPorCliente.get(compra.clienteId) ?? 0) + compra.valor);
    if (compra.servico === false) continue;
    const lista = porCliente.get(compra.clienteId) ?? [];
    lista.push(compra);
    porCliente.set(compra.clienteId, lista);
  }

  const contagemPortas = new Map<
    string,
    { rotulo: string; clientes: number; porGrupo: Record<GrupoEntrada, number>; gastoTotal: number }
  >();
  const limpeza = linhaVazia("google");
  const grupos = new Map<GrupoEntrada, LinhaGrupo>(ORDEM_GRUPOS.map((g) => [g, linhaVazia(g)]));
  const pessoas: PessoaQueComprou[] = [];
  let totalClientesQueEntraram = 0;
  let recentes = 0;

  for (const [clienteId, lista] of porCliente) {
    lista.sort((a, b) => a.dia.localeCompare(b.dia));
    const primeiroDia = lista[0].dia;
    // A porta de entrada e de quem ENTROU no periodo (primeira compra paga nele).
    if (primeiroDia < inicio || primeiroDia > fim) continue;
    totalClientesQueEntraram += 1;

    const doPrimeiroDia = lista.filter((c) => c.dia === primeiroDia);
    const chavesDoDia = new Map<string, string>();
    for (const compra of doPrimeiroDia) {
      const nome = compra.procedimento.trim();
      if (!chavesDoDia.has(normalizar(nome))) chavesDoDia.set(normalizar(nome), nome);
    }
    for (const [chave, nome] of chavesDoDia) {
      const atual = contagemPortas.get(chave) ?? {
        rotulo: nome,
        clientes: 0,
        porGrupo: { google: 0, instagram: 0, indicacao: 0, organico: 0 },
        gastoTotal: 0,
      };
      atual.clientes += 1;
      atual.porGrupo[lista[0].grupo] += 1;
      atual.gastoTotal += gastoPorCliente.get(clienteId) ?? 0;
      contagemPortas.set(chave, atual);
    }

    if (!doPrimeiroDia.some((c) => ehLimpeza(c.procedimento))) continue;

    const grupo = lista[0].grupo;
    const linha = grupos.get(grupo)!;
    linha.entraram += 1;
    limpeza.entraram += 1;
    if (diasEntre(primeiroDia, hoje) < 60) recentes += 1;

    // Outro procedimento: qualquer servico que nao seja limpeza, no mesmo dia
    // da entrada ou depois.
    const outros = lista.filter((c) => !ehLimpeza(c.procedimento));
    if (outros.length > 0) {
      const valor = outros.reduce((total, c) => total + c.valor, 0);
      linha.compraramOutro += 1;
      linha.valorOutros += valor;
      limpeza.compraramOutro += 1;
      limpeza.valorOutros += valor;
      pessoas.push({
        nome: lista[0].nome,
        grupo,
        entrada: primeiroDia,
        procedimentos: [...new Set(outros.map((c) => c.procedimento.trim()))],
        valor,
        mesmoDia: outros.every((c) => c.dia === primeiroDia),
      });
    }

    // Voltou para outra limpeza: limpeza paga em outro dia depois da entrada.
    if (lista.some((c) => c.dia > primeiroDia && ehLimpeza(c.procedimento))) {
      linha.voltaramLimpeza += 1;
      limpeza.voltaramLimpeza += 1;
    }
  }

  return {
    totalClientesQueEntraram,
    portas: [...contagemPortas.values()]
      .sort((a, b) => b.clientes - a.clientes || a.rotulo.localeCompare(b.rotulo))
      .slice(0, 12)
      .map((p) => ({
        procedimento: p.rotulo,
        clientes: p.clientes,
        porGrupo: p.porGrupo,
        gastoTotal: p.gastoTotal,
        mediaPorCliente: p.clientes > 0 ? p.gastoTotal / p.clientes : 0,
      })),
    limpeza,
    porGrupo: ORDEM_GRUPOS.map((g) => grupos.get(g)!),
    pessoas: pessoas.sort((a, b) => b.valor - a.valor),
    recentes,
  };
}

/** Itens pagos (valor > 0): servicos, produtos e kits, com a origem do primeiro contato. */
export async function buscarComprasPagas(): Promise<CompraServico[]> {
  const linhas = await prisma.$queryRaw<
    Array<{ clienteId: number; nome: string; dia: string; procedimento: string; valor: number; servico: boolean; grupo: GrupoEntrada }>
  >(Prisma.sql`
    WITH compras AS (
      SELECT v."clienteId" AS "clienteId",
             to_char((v."data" AT TIME ZONE 'UTC') AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD') AS "dia",
             COALESCE(ps."nome", vi."descricao") AS "procedimento",
             vi."valorTotal"::float8 AS "valor",
             (vi."tipo" = 'SERVICO') AS "servico",
             v."data" AS "quando",
             vi."id" AS "itemId"
      FROM "VendaItem" vi
      JOIN "Venda" v ON v."id" = vi."vendaId"
      LEFT JOIN "ProcedimentoServico" ps ON ps."id" = vi."procedimentoServicoId"
      WHERE vi."tipo" IN ('SERVICO', 'PRODUTO', 'KIT')
        AND vi."valorTotal" > 0
        AND v."situacao" = 'ATIVA'
        AND v."statusPagamento" = 'Pago'
        AND v."clienteId" IS NOT NULL
    ),
    grupos AS (
      SELECT c."id", c."nome",
        CASE
          WHEN cm."canal" ILIKE '%google%'
            OR c."origem" ILIKE '%google%'
            OR EXISTS (
              SELECT 1 FROM "Lead" l
              WHERE l."clienteId" = c."id" AND l."gclid" IS NOT NULL AND l."gclid" <> ''
            ) THEN 'google'
          WHEN c."origem" ILIKE '%instagram ads%'
            OR cm."canal" ILIKE '%instagram%' OR cm."canal" ILIKE '%meta%' OR cm."canal" ILIKE '%facebook%'
            OR EXISTS (
              SELECT 1 FROM "Lead" l
              WHERE l."clienteId" = c."id" AND l."origem" ILIKE '%instagram ads%'
            ) THEN 'instagram'
          WHEN c."indicadaPorId" IS NOT NULL OR c."origem" ILIKE '%indica%' THEN 'indicacao'
          ELSE 'organico'
        END AS "grupo"
      FROM "Cliente" c
      LEFT JOIN "CampanhaMarketing" cm ON cm."id" = c."campanhaAquisicaoId"
      WHERE c."id" IN (SELECT DISTINCT "clienteId" FROM compras)
    )
    SELECT co."clienteId", g."nome", co."dia", co."procedimento", co."valor", co."servico", g."grupo"
    FROM compras co
    JOIN grupos g ON g."id" = co."clienteId"
    ORDER BY co."quando" ASC, co."itemId" ASC
  `);
  return linhas.map((l) => ({ ...l, clienteId: Number(l.clienteId), valor: Number(l.valor) }));
}

/** Dia da primeira venda paga registrada (comeco dos dados confiaveis). */
export async function primeiroDiaComVenda(): Promise<string | null> {
  const linha = await prisma.$queryRaw<Array<{ dia: string | null }>>(Prisma.sql`
    SELECT to_char((MIN(v."data") AT TIME ZONE 'UTC') AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD') AS "dia"
    FROM "Venda" v
    WHERE v."situacao" = 'ATIVA' AND v."statusPagamento" = 'Pago'
  `);
  return linha[0]?.dia ?? null;
}
