import { headers } from "next/headers";

import { canAccess, requirePagePermission } from "@/lib/auth";
import { diaDe, INICIO_PADRAO_ACERTO, somarDias } from "@/lib/gasto-google-ads";
import { prisma } from "@/lib/prisma";

import GastoGoogleAdsPainel, {
  type CampanhaGoogle,
  type CampanhaSistema,
  type ComparacaoCampanha,
} from "./components/GastoGoogleAdsPainel";

export const dynamic = "force-dynamic";

function arredondar(valor: number) {
  return Math.round(valor * 100) / 100;
}

export default async function GastoGoogleAdsPage() {
  const usuario = await requirePagePermission("marketing.visualizar");
  const podeGerenciar =
    canAccess(usuario, "marketing.gerenciar") && canAccess(usuario, "financeiro.gerenciar");

  const hoje = diaDe();
  const inicio30 = somarDias(hoje, -30);

  const [porCampanha, ultimos30, nomes, ultimoRecebimento, campanhas, manuais, automaticos] =
    await Promise.all([
      prisma.gastoGoogleAdsDia.groupBy({
        by: ["googleCampanhaId"],
        _min: { data: true },
        _max: { data: true },
        _sum: { custo: true },
      }),
      prisma.gastoGoogleAdsDia.groupBy({
        by: ["googleCampanhaId"],
        where: { data: { gte: inicio30 } },
        _sum: { custo: true },
      }),
      prisma.gastoGoogleAdsDia.findMany({
        orderBy: { data: "desc" },
        distinct: ["googleCampanhaId"],
        select: { googleCampanhaId: true, campanhaNome: true },
      }),
      prisma.auditoria.findFirst({
        where: {
          modulo: "Marketing",
          acao: { in: ["Gasto do Google Ads recebido", "Falha ao receber gasto do Google Ads"] },
        },
        orderBy: { createdAt: "desc" },
        select: { acao: true, detalhes: true, createdAt: true },
      }),
      prisma.campanhaMarketing.findMany({
        orderBy: [{ status: "asc" }, { nome: "asc" }],
        select: {
          id: true,
          nome: true,
          canal: true,
          status: true,
          googleAdsCampanhaId: true,
          gastoAutomaticoDesde: true,
        },
      }),
      // Gastos lancados a mao (blocos) ligados a campanhas.
      prisma.lancamento.findMany({
        where: {
          campanhaId: { not: null },
          tipo: "SAIDA",
          statusPagamento: "Pago",
          chaveGasto: null,
          venda: { is: null },
        },
        select: { campanhaId: true, data: true, valor: true },
      }),
      prisma.lancamento.findMany({
        where: {
          campanhaId: { not: null },
          statusPagamento: "Pago",
          chaveGasto: { startsWith: "gads:" },
        },
        select: { campanhaId: true, valor: true },
      }),
    ]);

  const nomePorId = new Map(nomes.map((item) => [item.googleCampanhaId, item.campanhaNome]));
  const trintaPorId = new Map(ultimos30.map((item) => [item.googleCampanhaId, item._sum.custo ?? 0]));

  const campanhasGoogle: CampanhaGoogle[] = porCampanha
    .map((item) => ({
      googleCampanhaId: item.googleCampanhaId,
      nome: nomePorId.get(item.googleCampanhaId) ?? `Campanha ${item.googleCampanhaId}`,
      primeiroDia: item._min.data ?? hoje,
      ultimoDia: item._max.data ?? hoje,
      total: arredondar(item._sum.custo ?? 0),
      ultimos30: arredondar(trintaPorId.get(item.googleCampanhaId) ?? 0),
    }))
    .sort((a, b) => b.ultimos30 - a.ultimos30 || a.nome.localeCompare(b.nome));

  const campanhasSistema: CampanhaSistema[] = campanhas.map((campanha) => {
    const doCampanha = manuais.filter((item) => item.campanhaId === campanha.id);
    const ultimoManual = doCampanha.reduce<Date | null>(
      (maior, item) => (!maior || item.data > maior ? item.data : maior),
      null,
    );
    const desde = campanha.gastoAutomaticoDesde;
    const limite = desde ? new Date(`${desde}T00:00:00-03:00`) : null;
    const antes = limite ? doCampanha.filter((item) => item.data < limite) : [];
    const depois = limite ? doCampanha.filter((item) => item.data >= limite) : [];
    const autos = automaticos.filter((item) => item.campanhaId === campanha.id);

    return {
      id: campanha.id,
      nome: campanha.nome,
      canal: campanha.canal,
      status: campanha.status,
      googleAdsCampanhaId: campanha.googleAdsCampanhaId,
      gastoAutomaticoDesde: desde,
      ultimoManualDia: ultimoManual ? diaDe(ultimoManual) : null,
      manuaisAntes: {
        quantidade: antes.length,
        total: arredondar(antes.reduce((soma, item) => soma + item.valor, 0)),
      },
      manuaisDepois: {
        quantidade: depois.length,
        total: arredondar(depois.reduce((soma, item) => soma + item.valor, 0)),
      },
      automaticos: {
        quantidade: autos.length,
        total: arredondar(autos.reduce((soma, item) => soma + item.valor, 0)),
      },
    };
  });

  // CRM x Google, mes a mes, por campanha do Google (desde o 1o dia recebido).
  const [diasGoogle, saidasLigadas] = await Promise.all([
    // Compara a partir de 01/06/2026 (o mesmo comeco do acerto).
    prisma.gastoGoogleAdsDia.findMany({
      where: { custo: { gt: 0 }, data: { gte: INICIO_PADRAO_ACERTO } },
      select: { googleCampanhaId: true, data: true, custo: true },
    }),
    prisma.lancamento.findMany({
      where: {
        campanha: { googleAdsCampanhaId: { not: null } },
        tipo: "SAIDA",
        statusPagamento: "Pago",
        venda: { is: null },
      },
      select: { campanhaId: true, data: true, valor: true, impostoIncluido: true },
    }),
  ]);
  const primeiroDiaGoogle = diasGoogle.reduce<string | null>(
    (menor, item) => (!menor || item.data < menor ? item.data : menor),
    null,
  );
  const campanhaPorGoogle = new Map(
    campanhas.filter((c) => c.googleAdsCampanhaId).map((c) => [c.googleAdsCampanhaId as string, c]),
  );
  const mapa = new Map<string, Map<string, { crm: number; google: number }>>();
  const celula = (googleId: string, mes: string) => {
    const porMes = mapa.get(googleId) ?? new Map<string, { crm: number; google: number }>();
    mapa.set(googleId, porMes);
    const valor = porMes.get(mes) ?? { crm: 0, google: 0 };
    porMes.set(mes, valor);
    return valor;
  };
  for (const item of diasGoogle) celula(item.googleCampanhaId, item.data.slice(0, 7)).google += item.custo;
  const googlePorCampanha = new Map(
    campanhas.filter((c) => c.googleAdsCampanhaId).map((c) => [c.id, c.googleAdsCampanhaId as string]),
  );
  for (const item of saidasLigadas) {
    const googleId = item.campanhaId != null ? googlePorCampanha.get(item.campanhaId) : undefined;
    const dia = diaDe(item.data);
    if (!googleId || !primeiroDiaGoogle || dia < primeiroDiaGoogle) continue;
    // Compara so o anuncio (sem o ajuste/imposto que o CRM soma a partir de 2027).
    celula(googleId, dia.slice(0, 7)).crm += item.valor - (item.impostoIncluido ?? 0);
  }
  const comparacao: ComparacaoCampanha[] = Array.from(mapa.entries())
    .map(([googleId, porMes]) => {
      const meses = Array.from(porMes.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([mes, v]) => ({ mes, crm: arredondar(v.crm), google: arredondar(v.google) }));
      const ligada = campanhaPorGoogle.get(googleId) ?? null;
      return {
        googleCampanhaId: googleId,
        nome: nomePorId.get(googleId) ?? `Campanha ${googleId}`,
        campanhaCrm: ligada ? ligada.nome : null,
        meses,
        totalCrm: arredondar(meses.reduce((t, m) => t + m.crm, 0)),
        totalGoogle: arredondar(meses.reduce((t, m) => t + m.google, 0)),
      };
    })
    .sort((a, b) => b.totalGoogle - a.totalGoogle);

  const cabecalhos = await headers();
  const host = cabecalhos.get("x-forwarded-host") ?? cabecalhos.get("host") ?? "app.studiorealcar.com.br";
  const protocolo = cabecalhos.get("x-forwarded-proto") ?? "https";

  return (
    <GastoGoogleAdsPainel
      campanhasGoogle={campanhasGoogle}
      campanhasSistema={campanhasSistema}
      endereco={`${protocolo}://${host}/api/marketing/gasto-google-ads`}
      ultimoRecebimento={
        ultimoRecebimento
          ? {
              ok: ultimoRecebimento.acao === "Gasto do Google Ads recebido",
              detalhes: ultimoRecebimento.detalhes,
              data: ultimoRecebimento.createdAt.toISOString(),
            }
          : null
      }
      hoje={hoje}
      podeGerenciar={podeGerenciar}
      comparacao={comparacao}
      primeiroDiaGoogle={primeiroDiaGoogle}
    />
  );
}
