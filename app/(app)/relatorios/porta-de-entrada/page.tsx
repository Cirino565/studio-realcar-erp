import Link from "next/link";
import AbasPainelDono from "@/components/layout/AbasPainelDono";
import { ArrowLeft } from "lucide-react";

import { requirePagePermission } from "@/lib/auth";
import { formatarMoeda } from "@/lib/format";
import { dataValida, hojeSaoPaulo } from "@/lib/relatorio-procedimentos";
import {
  buscarComprasPagas,
  calcularPortaEntrada,
  NOMES_GRUPO,
  primeiroDiaComVenda,
  type LinhaGrupo,
} from "@/lib/porta-de-entrada";

export const dynamic = "force-dynamic";

type Params = Promise<Record<string, string | string[] | undefined>>;

function um(valor: string | string[] | undefined) {
  return Array.isArray(valor) ? valor[0] : valor;
}

function diaBr(dia: string) {
  const [a, m, d] = dia.split("-");
  return `${d}/${m}/${a}`;
}

function pessoas(n: number) {
  return `${n} ${n === 1 ? "cliente" : "clientes"}`;
}

function frasePorcao(parte: number, total: number) {
  if (total <= 0) return "";
  return `${parte} de ${total}`;
}

export default async function PortaDeEntradaPage({ searchParams }: { searchParams: Params }) {
  await requirePagePermission("relatorios.visualizar");
  const params = await searchParams;

  const hoje = hojeSaoPaulo();
  const [comeco, compras] = await Promise.all([primeiroDiaComVenda(), buscarComprasPagas()]);
  const padraoInicio = comeco ?? hoje;
  let inicio = dataValida(um(params.inicio)) ? (um(params.inicio) as string) : padraoInicio;
  let fim = dataValida(um(params.fim)) ? (um(params.fim) as string) : hoje;
  if (fim < inicio) [inicio, fim] = [fim, inicio];

  const r = calcularPortaEntrada(compras, inicio, fim, hoje);
  const l = r.limpeza;
  const mostrar = r.pessoas.slice(0, 40);

  const campo =
    "mt-1 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-white/15 dark:bg-slate-900 dark:text-white";
  const cartao = "rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-white/[0.06] sm:p-5";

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
        <h1 className="mt-3 text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-3xl">Porta de entrada</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600 dark:text-slate-400">
          O primeiro procedimento pago de cada cliente é a porta por onde ela entrou. Aqui você vê se quem entrou pela
          limpeza de pele comprou outra coisa depois. Só conta o que foi pago de verdade (sinal de horário futuro e
          sessão de pacote já pago não contam).
        </p>

        <form className="mt-4 grid grid-cols-2 gap-3 sm:flex sm:items-end" method="get">
          <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">
            Entraram de
            <input type="date" name="inicio" defaultValue={inicio} className={campo} />
          </label>
          <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">
            até
            <input type="date" name="fim" defaultValue={fim} className={campo} />
          </label>
          <button
            type="submit"
            className="col-span-2 h-10 rounded-xl bg-violet-600 px-5 text-sm font-semibold text-white hover:bg-violet-700 sm:col-span-1"
          >
            Ver
          </button>
          {inicio !== padraoInicio || fim !== hoje ? (
            <Link href="/relatorios/porta-de-entrada" className="col-span-2 text-center text-xs font-semibold text-violet-700 sm:col-span-1 dark:text-violet-300">
              Desde o começo
            </Link>
          ) : null}
        </form>
        {comeco ? (
          <p className="mt-2 text-[11px] text-slate-500">Os dados de vendas começam em {diaBr(comeco)}.</p>
        ) : null}
      </section>

      <section className={cartao}>
        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500">Entraram pela limpeza de pele</p>
        <p className="mt-1 text-3xl font-bold text-slate-900 dark:text-white">{pessoas(l.entraram)}</p>
        <p className="mt-1 text-xs text-slate-500">
          de {pessoas(r.totalClientesQueEntraram)} que fizeram a primeira compra entre {diaBr(inicio)} e {diaBr(fim)}
        </p>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl bg-emerald-50 p-3 dark:bg-emerald-400/10">
            <p className="text-2xl font-bold text-emerald-700 dark:text-emerald-300">{pessoas(l.compraramOutro)}</p>
            <p className="text-sm text-slate-700 dark:text-slate-300">
              compraram outro procedimento depois{l.entraram > 0 ? ` (${frasePorcao(l.compraramOutro, l.entraram)})` : ""}
            </p>
            <p className="mt-1 text-sm font-semibold text-emerald-700 dark:text-emerald-300">
              {formatarMoeda(l.valorOutros)} nessas compras
            </p>
          </div>
          <div className="rounded-xl bg-sky-50 p-3 dark:bg-sky-400/10">
            <p className="text-2xl font-bold text-sky-700 dark:text-sky-300">{pessoas(l.voltaramLimpeza)}</p>
            <p className="text-sm text-slate-700 dark:text-slate-300">
              voltaram para outra limpeza{l.entraram > 0 ? ` (${frasePorcao(l.voltaramLimpeza, l.entraram)})` : ""}
            </p>
          </div>
        </div>
        {r.recentes > 0 ? (
          <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-400/10 dark:text-amber-200">
            Atenção: {pessoas(r.recentes)} {r.recentes === 1 ? "entrou" : "entraram"} pela limpeza há menos de 60 dias. Ainda é cedo para saber se vão
            comprar outra coisa ou voltar.
          </p>
        ) : null}
      </section>

      <section className={cartao}>
        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500">Pela origem do primeiro contato</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {r.porGrupo.map((linha: LinhaGrupo) => (
            <div key={linha.grupo} className="rounded-xl border border-slate-200 p-3 dark:border-white/10">
              <p className="text-sm font-bold text-slate-900 dark:text-white">{NOMES_GRUPO[linha.grupo]}</p>
              <p className="mt-1 text-sm text-slate-700 dark:text-slate-300">
                <strong>{linha.entraram}</strong> entraram pela limpeza
              </p>
              <p className="text-sm text-slate-700 dark:text-slate-300">
                <strong>{linha.compraramOutro}</strong> compraram outro
                {linha.valorOutros > 0 ? <> · <strong>{formatarMoeda(linha.valorOutros)}</strong></> : null}
              </p>
              <p className="text-sm text-slate-700 dark:text-slate-300">
                <strong>{linha.voltaramLimpeza}</strong> voltaram para limpeza
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className={cartao}>
        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500">
          Entraram pela limpeza e compraram outra coisa
        </p>
        {mostrar.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">Ninguém ainda, no período escolhido.</p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-100 dark:divide-white/10">
            {mostrar.map((pessoa, indice) => (
              <li key={`${pessoa.nome}-${indice}`} className="flex items-start justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{pessoa.nome}</p>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {pessoa.procedimentos.join(", ")}
                    {pessoa.mesmoDia ? " · no mesmo dia da limpeza" : ""}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {NOMES_GRUPO[pessoa.grupo]} · entrou em {diaBr(pessoa.entrada)}
                  </p>
                </div>
                <p className="shrink-0 text-sm font-bold text-emerald-700 dark:text-emerald-300">{formatarMoeda(pessoa.valor)}</p>
              </li>
            ))}
          </ul>
        )}
        {r.pessoas.length > mostrar.length ? (
          <p className="mt-2 text-xs text-slate-500">Mostrando as {mostrar.length} que mais compraram, de {r.pessoas.length}.</p>
        ) : null}
      </section>

      {r.portas.length > 0 ? (
        <section className={cartao}>
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500">Por onde as clientes entraram</p>
          <p className="mt-1 text-xs text-slate-500">
            Para cada primeiro procedimento: de onde vieram e quanto essas clientes já pagaram até hoje (serviços e
            produtos). Quem fez dois procedimentos no primeiro dia aparece nos dois.
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {r.portas.map((porta) => (
              <div key={porta.procedimento} className="rounded-xl border border-slate-200 p-3 dark:border-white/10">
                <div className="flex items-start justify-between gap-2">
                  <p className="min-w-0 text-sm font-bold text-slate-900 dark:text-white">{porta.procedimento}</p>
                  <p className="shrink-0 text-sm font-bold text-slate-900 dark:text-white">{pessoas(porta.clientes)}</p>
                </div>
                <p className="mt-1.5 text-xs leading-5 text-slate-600 dark:text-slate-400">
                  Google <strong>{porta.porGrupo.google}</strong> · Instagram <strong>{porta.porGrupo.instagram}</strong> ·
                  Indicação <strong>{porta.porGrupo.indicacao}</strong> · Sem anúncio <strong>{porta.porGrupo.organico}</strong>
                </p>
                <div className="mt-2 flex items-end justify-between gap-2 border-t border-slate-100 pt-2 dark:border-white/10">
                  <div>
                    <p className="text-[11px] text-slate-500">Gastaram até hoje</p>
                    <p className="text-sm font-bold text-emerald-700 dark:text-emerald-300">{formatarMoeda(porta.gastoTotal)}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] text-slate-500">Média por cliente</p>
                    <p className="text-sm font-bold text-slate-900 dark:text-white">{formatarMoeda(porta.mediaPorCliente)}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
