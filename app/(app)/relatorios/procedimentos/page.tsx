import Link from "next/link";
import AbasPainelDono from "@/components/layout/AbasPainelDono";
import { ArrowLeft } from "lucide-react";

import { requirePagePermission } from "@/lib/auth";
import { formatarMoeda } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { obterRankingProcedimentos } from "@/lib/ranking-procedimentos";
import {
  dataValida,
  hojeSaoPaulo,
  listaPorProcedimento,
  primeiroDiaDoMes,
  resumoPorProcedimento,
  type FiltroRelatorio,
  type LinhaOrigem,
  type TipoLista,
} from "@/lib/relatorio-procedimentos";

export const dynamic = "force-dynamic";

type Params = Promise<Record<string, string | string[] | undefined>>;

function um(valor: string | string[] | undefined) {
  return Array.isArray(valor) ? valor[0] : valor;
}

function dataBr(iso: string) {
  return new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Sao_Paulo",
  });
}

function diaBr(dia: string) {
  const [a, m, d] = dia.split("-");
  return `${d}/${m}/${a}`;
}

function somar(linhas: LinhaOrigem[]) {
  return linhas.reduce(
    (acc, l) => ({ quantidade: acc.quantidade + l.quantidade, valor: acc.valor + l.valor }),
    { quantidade: 0, valor: 0 },
  );
}

const TITULO_LISTA: Record<TipoLista, string> = {
  feitos: "Quem fez (pagos)",
  agendados: "Agendados em aberto",
  pendentes: "Feitos e ainda não pagos",
  semcobranca: "Atendimentos sem cobrança",
};

export default async function RelatorioProcedimentosPage({ searchParams }: { searchParams: Params }) {
  await requirePagePermission("relatorios.visualizar");
  const params = await searchParams;

  const hoje = hojeSaoPaulo();
  let inicio = dataValida(um(params.inicio)) ? (um(params.inicio) as string) : primeiroDiaDoMes(hoje);
  let fim = dataValida(um(params.fim)) ? (um(params.fim) as string) : hoje;
  if (fim < inicio) [inicio, fim] = [fim, inicio];

  const procedimentos = await prisma.procedimentoServico.findMany({
    orderBy: [{ status: "asc" }, { nome: "asc" }],
    select: { id: true, nome: true, status: true },
  });

  const idPedido = Number(um(params.procedimento));
  const escolhido = Number.isInteger(idPedido) ? procedimentos.find((p) => p.id === idPedido) : undefined;

  const filtro: FiltroRelatorio = {
    procedimentoId: escolhido?.id ?? null,
    procedimentoNome: escolhido?.nome ?? null,
    inicio,
    fim,
  };

  const [resumo, rankingDados] = await Promise.all([
    resumoPorProcedimento(filtro),
    // Ranking e avisos so quando esta em "Todos".
    escolhido ? Promise.resolve(null) : obterRankingProcedimentos(inicio, fim),
  ]);
  const totalFeitos = somar(resumo.feitos);
  const totalAgendados = somar(resumo.agendados);
  const totalPendentes = somar(resumo.pendentes);
  const google = resumo.feitos.find((l) => l.grupo === "Google Ads") ?? { quantidade: 0, valor: 0 };
  const outras = {
    quantidade: totalFeitos.quantidade - google.quantidade,
    valor: totalFeitos.valor - google.valor,
  };

  const tipoPedido = um(params.lista);
  const tipo: TipoLista | null =
    tipoPedido === "feitos" ||
    tipoPedido === "agendados" ||
    tipoPedido === "pendentes" ||
    tipoPedido === "semcobranca"
      ? tipoPedido
      : null;
  const lista = tipo ? await listaPorProcedimento(filtro, tipo, Number(um(params.pagina)) || 1) : null;

  const nomeProc = escolhido ? escolhido.nome : "procedimentos";
  const base = new URLSearchParams({ inicio, fim });
  if (escolhido) base.set("procedimento", String(escolhido.id));
  const linkLista = (t: TipoLista, pagina = 1) => {
    const q = new URLSearchParams(base);
    q.set("lista", t);
    q.set("pagina", String(pagina));
    return `/relatorios/procedimentos?${q.toString()}`;
  };

  const campo =
    "mt-1 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-white/15 dark:bg-slate-900 dark:text-white";

  return (
    <div className="app-mobile-safe space-y-4 pb-6 sm:space-y-6 sm:pb-0">
      <AbasPainelDono ativa="relatorios" />
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-white/[0.06] sm:rounded-3xl sm:p-7">
        <Link
          href="/relatorios"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-violet-700 dark:text-slate-400"
        >
          <ArrowLeft size={14} /> Voltar para Relatórios
        </Link>
        <h1 className="mt-3 text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
          Relatório por procedimento
        </h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600 dark:text-slate-400">
          Escolha o procedimento e o período. Os números vêm direto do banco, então abre rápido mesmo com
          muitos registros.
        </p>

        <form method="get" className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-4">
          <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 sm:col-span-2">
            Procedimento
            <select name="procedimento" defaultValue={escolhido ? String(escolhido.id) : ""} className={campo}>
              <option value="">Todos</option>
              {procedimentos.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome}
                  {p.status !== "Ativo" ? " (inativo)" : ""}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            De
            <input type="date" name="inicio" defaultValue={inicio} className={campo} />
          </label>
          <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            Até
            <input type="date" name="fim" defaultValue={fim} className={campo} />
          </label>
          <div className="sm:col-span-4">
            <button
              type="submit"
              className="inline-flex h-10 items-center rounded-xl bg-violet-600 px-5 text-sm font-semibold text-white shadow-sm hover:bg-violet-700"
            >
              Ver relatório
            </button>
          </div>
        </form>
      </section>

      <section className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm leading-6 text-emerald-950 dark:border-emerald-400/20 dark:bg-emerald-400/10 dark:text-emerald-100 sm:p-5">
        <p className="text-base font-semibold">
          Do dia {diaBr(inicio)} ao dia {diaBr(fim)}, fizemos {totalFeitos.quantidade}{" "}
          {escolhido ? escolhido.nome : "procedimento(s)"} ({formatarMoeda(totalFeitos.valor)}), sendo{" "}
          {google.quantidade} pelo Google ({formatarMoeda(google.valor)}) e {outras.quantidade} por outras
          origens ({formatarMoeda(outras.valor)}).
        </p>
        <p className="mt-1 text-xs opacity-80">
          Conta só o que foi vendido e já está pago, com valor. As vendas canceladas ficam de fora.
          {resumo.semCobranca > 0 ? (
            <>
              {" "}
              Não entram aqui {resumo.semCobranca} atendimento(s) sem cobrança (R$ 0,00, como sessão de pacote
              já pago ou retorno).{" "}
              <Link href={linkLista("semcobranca")} className="font-semibold underline">
                Ver quais
              </Link>
            </>
          ) : null}
        </p>
      </section>

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Cartao
          titulo="Feitos e pagos"
          quantidade={totalFeitos.quantidade}
          valor={totalFeitos.valor}
          link={linkLista("feitos")}
          textoLink="Ver quem fez"
        />
        <Cartao
          titulo="Agendados em aberto"
          quantidade={totalAgendados.quantidade}
          valor={totalAgendados.valor}
          link={linkLista("agendados")}
          textoLink="Ver quem está agendado"
          dica="Marcados na agenda e ainda não atendidos."
        />
        <Cartao
          titulo="Feitos e ainda não pagos"
          quantidade={totalPendentes.quantidade}
          valor={totalPendentes.valor}
          link={linkLista("pendentes")}
          textoLink="Ver quem falta pagar"
          dica="Já vendidos, com pagamento pendente."
        />
      </section>

      {rankingDados && rankingDados.avisos.length > 0 ? (
        <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-400/20 dark:bg-amber-400/10 sm:rounded-3xl sm:p-6">
          <h2 className="text-base font-bold text-amber-950 dark:text-amber-100">O que o sistema sugere olhar</h2>
          <p className="mt-1 text-xs text-amber-900/80 dark:text-amber-200/80">
            Sugestões para pensar, com base nas vendas pagas do período e no tempo e custo cadastrados. Não entram aluguel, salários nem impostos.
          </p>
          <ul className="mt-3 space-y-2">
            {rankingDados.avisos.map((aviso) => (
              <li key={aviso.titulo} className="rounded-xl bg-white/70 p-3 dark:bg-white/[0.05]">
                <p className="text-sm font-bold text-slate-900 dark:text-white">{aviso.titulo}</p>
                <p className="mt-0.5 text-sm leading-6 text-slate-700 dark:text-slate-300">{aviso.texto}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {rankingDados && rankingDados.ranking.length > 0 ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-white/[0.06] sm:rounded-3xl sm:p-6">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">Ranking dos procedimentos</h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Do que mais rendeu para o que menos rendeu no período. Sobra = preço médio pago menos a taxa da maquininha (gravada em cada venda) e o custo de produto. Anúncio = custo real das campanhas daquele procedimento no período (já com impostos), dividido pelos atendimentos. Por hora = tempo cadastrado em Configurações. Pacote não tem conta por hora. As cores usam a sobra com anúncio. Toque no nome para ver cada venda.
          </p>
          <div className="mt-2 flex flex-wrap gap-2 text-[11px] font-semibold">
            <span className="rounded-full bg-rose-100 px-2 py-0.5 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">Vermelho: prejuízo (contando produto, taxa e anúncio)</span>
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">Amarelo: abaixo da média ou da tabela</span>
            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">Verde: na média ou acima</span>
            {rankingDados.media !== null ? (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600 dark:bg-white/10 dark:text-slate-300">
                Média do período: {formatarMoeda(rankingDados.media)} por hora
              </span>
            ) : null}
          </div>
          {rankingDados.campanhasSemLigacao.length > 0 ? (
            <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-400/20 dark:bg-amber-400/10 dark:text-amber-100">
              <p className="font-semibold">
                {formatarMoeda(rankingDados.anuncioSemProcedimento)} de anúncio no período não entraram em nenhum procedimento:
              </p>
              <ul className="mt-1 space-y-0.5">
                {rankingDados.campanhasSemLigacao.map((campanha) => (
                  <li key={`${campanha.id}-${campanha.nome}`}>
                    <strong>{campanha.nome}</strong> · {formatarMoeda(campanha.custo)} · {campanha.motivo}
                  </li>
                ))}
              </ul>
              <p className="mt-1">
                Para ligar: Marketing → Campanhas → Editar → &quot;Procedimento da campanha&quot;.{" "}
                <Link href="/marketing" className="font-semibold underline">Abrir Marketing</Link>
              </p>
            </div>
          ) : null}
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[64rem] text-left text-sm">
              <thead>
                <tr className="text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  <th className="py-2 pr-3">Procedimento</th>
                  <th className="py-2 pr-3 text-right">Feitos</th>
                  <th className="py-2 pr-3 text-right">Valor</th>
                  <th className="py-2 pr-3 text-right">Preço médio</th>
                  <th className="py-2 pr-3 text-right">Custo produto</th>
                  <th className="py-2 pr-3 text-right">Taxa</th>
                  <th className="py-2 pr-3 text-right">Anúncio por atendimento</th>
                  <th className="py-2 pr-3 text-right">Tempo</th>
                  <th className="py-2 pr-3 text-right">Sobra por hora</th>
                  <th className="py-2 pr-3 text-right">Sobra por hora com anúncio</th>
                  <th className="py-2 text-right">Levou a outro procedimento</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/10">
                {rankingDados.ranking.map((item) => {
                  const media = rankingDados.media;
                  const hora = item.sobraPorHoraComAnuncio;
                  const prejuizo = !item.pacote && item.sobraPorAtendimento - item.anuncioPorAtendimento < 0;
                  const corHora =
                    hora === null
                      ? "text-slate-400"
                      : prejuizo
                        ? "rounded-lg bg-rose-100 px-2 py-0.5 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
                        : media !== null && hora < media * 0.9
                          ? "rounded-lg bg-amber-100 px-2 py-0.5 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300"
                          : "rounded-lg bg-emerald-100 px-2 py-0.5 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300";
                  const diferencaTabela = item.precoTabela > 0 ? item.precoMedio - item.precoTabela : 0;
                  const abaixoTabela = item.precoTabela > 0 && item.precoMedio < item.precoTabela * 0.9;
                  const linkVendas = `/relatorios/procedimentos?${new URLSearchParams({
                    procedimento: String(item.id),
                    inicio,
                    fim,
                    lista: "feitos",
                    pagina: "1",
                  }).toString()}`;
                  return (
                  <tr
                    key={item.id}
                    className={`text-slate-800 dark:text-slate-100 ${prejuizo ? "bg-rose-50/70 dark:bg-rose-500/[0.06]" : ""}`}
                  >
                    <td className="py-2 pr-3 font-medium">
                      <Link href={linkVendas} className="underline decoration-slate-300 underline-offset-2 hover:text-violet-700">
                        {item.nome}
                      </Link>
                      {prejuizo ? (
                        <span className="block text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                          Promoção ou lançamento errado? Toque para ver as vendas.
                        </span>
                      ) : null}
                    </td>
                    <td className="py-2 pr-3 text-right">{item.quantidade}</td>
                    <td className="py-2 pr-3 text-right">{formatarMoeda(item.valor)}</td>
                    <td className="py-2 pr-3 text-right">
                      <span className={abaixoTabela ? "font-semibold text-amber-700 dark:text-amber-300" : ""}>
                        {formatarMoeda(item.precoMedio)}
                      </span>
                      {item.precoTabela > 0 && Math.abs(diferencaTabela) >= 1 ? (
                        <span
                          className={`block text-[11px] ${
                            diferencaTabela < 0 ? "text-amber-700 dark:text-amber-300" : "text-emerald-700 dark:text-emerald-300"
                          }`}
                        >
                          tabela {formatarMoeda(item.precoTabela)} ({diferencaTabela < 0 ? "−" : "+"}
                          {formatarMoeda(Math.abs(diferencaTabela))})
                        </span>
                      ) : null}
                    </td>
                    <td className={`py-2 pr-3 text-right ${prejuizo ? "font-semibold text-rose-700 dark:text-rose-300" : ""}`}>
                      {formatarMoeda(item.custoMedio)}
                    </td>
                    <td className="py-2 pr-3 text-right text-slate-600 dark:text-slate-300">{formatarMoeda(item.taxaMedia)}</td>
                    <td className="py-2 pr-3 text-right text-slate-600 dark:text-slate-300">{formatarMoeda(item.anuncioPorAtendimento)}</td>
                    <td className="py-2 pr-3 text-right">{item.pacote ? "—" : `${item.duracaoMin} min`}</td>
                    <td className="py-2 pr-3 text-right text-slate-600 dark:text-slate-300">
                      {item.sobraPorHora === null ? "—" : formatarMoeda(item.sobraPorHora)}
                    </td>
                    <td className="py-2 pr-3 text-right font-semibold">
                      <span className={`inline-block ${corHora}`}>
                        {hora === null ? "—" : formatarMoeda(hora)}
                      </span>
                    </td>
                    <td className="py-2 text-right text-xs">
                      {item.levou.pessoas > 0 ? (
                        <>
                          <span className="font-semibold">{item.levou.levaram} de {item.levou.pessoas} pessoas</span>
                          <span className="block text-slate-500">{formatarMoeda(item.levou.valor)}</span>
                        </>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-white/[0.06] sm:rounded-3xl sm:p-6">
        <h2 className="text-base font-bold text-slate-900 dark:text-white">De onde vieram</h2>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Cada pessoa entra em um só grupo. Google Ads = veio de campanha do Google ou guardou o código de
          clique do anúncio.
        </p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[34rem] text-left text-sm">
            <thead>
              <tr className="text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">
                <th className="py-2 pr-3">Origem</th>
                <th className="py-2 pr-3 text-right">Feitos (pagos)</th>
                <th className="py-2 pr-3 text-right">Valor</th>
                <th className="py-2 pr-3 text-right">Agendados</th>
                <th className="py-2 text-right">Não pagos</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/10">
              {resumo.feitos.map((linha, i) => (
                <tr key={linha.grupo} className="text-slate-800 dark:text-slate-100">
                  <td className="py-2 pr-3 font-medium">{linha.grupo}</td>
                  <td className="py-2 pr-3 text-right">{linha.quantidade}</td>
                  <td className="py-2 pr-3 text-right">{formatarMoeda(linha.valor)}</td>
                  <td className="py-2 pr-3 text-right">{resumo.agendados[i].quantidade}</td>
                  <td className="py-2 text-right">{resumo.pendentes[i].quantidade}</td>
                </tr>
              ))}
              <tr className="font-bold text-slate-900 dark:text-white">
                <td className="py-2 pr-3">Total</td>
                <td className="py-2 pr-3 text-right">{totalFeitos.quantidade}</td>
                <td className="py-2 pr-3 text-right">{formatarMoeda(totalFeitos.valor)}</td>
                <td className="py-2 pr-3 text-right">{totalAgendados.quantidade}</td>
                <td className="py-2 text-right">{totalPendentes.quantidade}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {lista && tipo ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-white/[0.06] sm:rounded-3xl sm:p-6">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            {TITULO_LISTA[tipo]} - {nomeProc}
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {lista.total} registro(s). Mostrando 30 por página.
          </p>

          {lista.linhas.length === 0 ? (
            <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">Nada neste período.</p>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[40rem] text-left text-sm">
                <thead>
                  <tr className="text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    <th className="py-2 pr-3">Data</th>
                    <th className="py-2 pr-3">Cliente</th>
                    <th className="py-2 pr-3">Procedimento</th>
                    <th className="py-2 pr-3">Origem</th>
                    <th className="py-2 text-right">Valor</th>
                    {tipo !== "agendados" ? <th className="py-2 pl-3 text-right">Custo</th> : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/10">
                  {lista.linhas.map((l) => {
                    const qtd = l.quantidade && l.quantidade > 0 ? l.quantidade : 1;
                    const unitario = l.valor / qtd;
                    const prejuizo = l.custo !== undefined && l.custo > 0 && l.valor < l.custo;
                    const abaixoTabela = Boolean(l.precoTabela) && unitario < (l.precoTabela as number) * 0.9;
                    return (
                    <tr
                      key={l.chave}
                      className={`text-slate-800 dark:text-slate-100 ${prejuizo ? "bg-rose-50/70 dark:bg-rose-500/[0.06]" : ""}`}
                    >
                      <td className="py-2 pr-3 whitespace-nowrap">{dataBr(l.data)}</td>
                      <td className="py-2 pr-3 font-medium">{l.cliente ?? "—"}</td>
                      <td className="py-2 pr-3">
                        {l.procedimento}
                        {l.observacao ? (
                          <span className="block text-[11px] text-slate-500 dark:text-slate-400">Obs.: {l.observacao}</span>
                        ) : null}
                        {prejuizo ? (
                          <span className="block text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                            Valor abaixo do custo: promoção ou lançamento errado?
                          </span>
                        ) : abaixoTabela ? (
                          <span className="block text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                            Abaixo da tabela ({formatarMoeda(l.precoTabela as number)}): desconto?
                          </span>
                        ) : null}
                      </td>
                      <td className="py-2 pr-3">{l.grupo}</td>
                      <td
                        className={`py-2 text-right ${
                          prejuizo ? "font-semibold text-rose-700 dark:text-rose-300" : abaixoTabela ? "font-semibold text-amber-700 dark:text-amber-300" : ""
                        }`}
                      >
                        {formatarMoeda(l.valor)}
                        {qtd > 1 ? <span className="block text-[11px] text-slate-500">{qtd} × {formatarMoeda(unitario)}</span> : null}
                      </td>
                      {tipo !== "agendados" ? (
                        <td className="py-2 pl-3 text-right text-slate-600 dark:text-slate-300">
                          {l.custo !== undefined ? formatarMoeda(l.custo) : "—"}
                        </td>
                      ) : null}
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {lista.paginas > 1 ? (
            <div className="mt-4 flex items-center justify-between text-sm">
              {lista.pagina > 1 ? (
                <Link href={linkLista(tipo, lista.pagina - 1)} className="font-semibold text-violet-700 dark:text-violet-300">
                  ← Anterior
                </Link>
              ) : (
                <span />
              )}
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Página {lista.pagina} de {lista.paginas}
              </span>
              {lista.pagina < lista.paginas ? (
                <Link href={linkLista(tipo, lista.pagina + 1)} className="font-semibold text-violet-700 dark:text-violet-300">
                  Próxima →
                </Link>
              ) : (
                <span />
              )}
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

function Cartao({
  titulo,
  quantidade,
  valor,
  link,
  textoLink,
  dica,
}: {
  titulo: string;
  quantidade: number;
  valor: number;
  link: string;
  textoLink: string;
  dica?: string;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-white/[0.06]">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{titulo}</p>
      <p className="mt-1 text-3xl font-bold text-slate-900 dark:text-white">{quantidade}</p>
      <p className="text-sm text-slate-600 dark:text-slate-300">{formatarMoeda(valor)}</p>
      {dica ? <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{dica}</p> : null}
      <Link href={link} className="mt-2 inline-block text-xs font-semibold text-violet-700 dark:text-violet-300">
        {textoLink} →
      </Link>
    </div>
  );
}
