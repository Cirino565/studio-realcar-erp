"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CalendarDays,
  ChevronRight,
  Download,
  PackageSearch,
  PieChart,
  Search,
  Sparkles,
  Users,
} from "lucide-react";

import Link from "next/link";

import { Button } from "@/components/ui/button";
import { formatarData, formatarMoeda } from "@/lib/format";
import RetornoClientes from "./RetornoClientes";
import type {
  AbaRelatorio,
  AgendamentoRelatorio,
  ClienteRelatorio,
  LancamentoRelatorio,
  PeriodoRelatorio,
  ProdutoRelatorio,
  RelatoriosData,
} from "../types";

type Props = {
  data: RelatoriosData;
};


type BarItem = {
  label: string;
  value: number;
  description?: string;
};

const periodoOptions: { value: PeriodoRelatorio; label: string }[] = [
  { value: "mes", label: "Este mês" },
  { value: "trimestre", label: "Trimestre" },
  { value: "ano", label: "Ano" },
  { value: "todos", label: "Todo período" },
];

const abas: { value: AbaRelatorio; label: string }[] = [
  { value: "financeiro", label: "Financeiro" },
  { value: "agenda", label: "Agenda" },
  { value: "clientes", label: "Clientes" },
  { value: "retorno", label: "Retorno" },
  { value: "estoque", label: "Estoque" },
];

function normalizarTexto(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function isWithinPeriod(value: string, periodo: PeriodoRelatorio) {
  if (periodo === "todos") return true;

  const date = new Date(value);
  const now = new Date();

  if (periodo === "mes") {
    return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth();
  }

  if (periodo === "trimestre") {
    const trimestreAtual = Math.floor(now.getMonth() / 3);
    const trimestreData = Math.floor(date.getMonth() / 3);

    return date.getFullYear() === now.getFullYear() && trimestreData === trimestreAtual;
  }

  return date.getFullYear() === now.getFullYear();
}


function agruparPorCategoria(lancamentos: LancamentoRelatorio[], tipo: "ENTRADA" | "SAIDA") {
  const map = new Map<string, number>();

  lancamentos
    .filter((item) => item.tipo === tipo)
    .forEach((item) => {
      const categoria = item.categoria || "Sem categoria";
      map.set(categoria, (map.get(categoria) || 0) + item.valor);
    });

  return Array.from(map.entries())
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 6);
}

function agruparAgendamentosPorProcedimento(agendamentos: AgendamentoRelatorio[]) {
  const map = new Map<string, number>();

  agendamentos.forEach((item) => {
    map.set(item.procedimento, (map.get(item.procedimento) || 0) + 1);
  });

  return Array.from(map.entries())
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 6);
}

function agruparStatusAgenda(agendamentos: AgendamentoRelatorio[]) {
  const map = new Map<string, number>();

  agendamentos.forEach((item) => {
    map.set(item.status, (map.get(item.status) || 0) + 1);
  });

  return Array.from(map.entries())
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value);
}


function gerarCsv(data: RelatoriosData, periodo: PeriodoRelatorio) {
  const linhas = [
    ["Relatório", "Studio Realçar"],
    ["Período", periodo],
    ["Gerado em", new Date().toLocaleString("pt-BR")],
    [],
    ["Financeiro"],
    ["Data", "Tipo", "Categoria", "Descrição", "Valor"],
    ...data.lancamentos
      .filter((item) => isWithinPeriod(item.data, periodo))
      .map((item) => [
        formatarData(item.data),
        item.tipo,
        item.categoria || "",
        item.descricao,
        String(item.valor).replace(".", ","),
      ]),
    [],
    ["Agenda"],
    ["Data", "Cliente", "Procedimento", "Status"],
    ...data.agendamentos
      .filter((item) => isWithinPeriod(item.data, periodo))
      .map((item) => [formatarData(item.data), item.clienteNome, item.procedimento, item.status]),
    [],
    ["Estoque crítico"],
    ["Produto", "Quantidade", "Mínimo", "Fornecedor"],
    ...data.produtos
      .filter(
        (produto) =>
          produto.status.toLowerCase() === "ativo" &&
          produto.estoqueMinimo > 0 &&
          produto.quantidade <= produto.estoqueMinimo,
      )
      .map((produto) => [
        produto.nome,
        String(produto.quantidade),
        String(produto.estoqueMinimo),
        produto.fornecedorNome || "",
      ]),
  ];

  return linhas
    .map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(";"))
    .join("\n");
}

function baixarRelatorio(data: RelatoriosData, periodo: PeriodoRelatorio) {
  const csv = gerarCsv(data, periodo);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");

  anchor.href = url;
  anchor.download = `relatorio-studio-realcar-${periodo}.csv`;
  anchor.click();
  URL.revokeObjectURL(url);
}


function BarList({ title, items, currency = false }: { title: string; items: BarItem[]; currency?: boolean }) {
  const max = Math.max(...items.map((item) => item.value), 1);

  return (
    <section className="rounded-3xl border border-white/[0.12] bg-white/[0.08] p-5 shadow-2xl shadow-black/10 backdrop-blur-xl sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-white">{title}</h2>
        <PieChart className="h-5 w-5 text-slate-400" />
      </div>

      <div className="mt-6 space-y-4">
        {items.length > 0 ? (
          items.map((item) => {
            const width = Math.max((item.value / max) * 100, 6);

            return (
              <div key={item.label}>
                <div className="mb-2 flex items-center justify-between gap-3 text-sm">
                  <span className="truncate text-slate-300">{item.label}</span>
                  <span className="shrink-0 font-medium text-white">
                    {currency ? formatarMoeda(item.value) : item.value}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-950/60">
                  <div className="h-2 rounded-full bg-gradient-to-r from-cyan-300/70 to-violet-300/70" style={{ width: `${width}%` }} />
                </div>
                {item.description ? <p className="mt-1 text-xs text-slate-500">{item.description}</p> : null}
              </div>
            );
          })
        ) : (
          <p className="rounded-2xl border border-dashed border-white/[0.12] p-5 text-sm text-slate-400">
            Ainda não há dados suficientes para este indicador.
          </p>
        )}
      </div>
    </section>
  );
}


function ProdutosCriticos({ produtos }: { produtos: ProdutoRelatorio[] }) {
  const criticos = produtos
    .filter(
      (produto) =>
        produto.status.toLowerCase() === "ativo" &&
        produto.estoqueMinimo > 0 &&
        produto.quantidade <= produto.estoqueMinimo,
    )
    .sort((a, b) => a.quantidade - b.quantidade)
    .slice(0, 8);

  return (
    <section className="rounded-3xl border border-white/[0.12] bg-white/[0.08] p-5 shadow-2xl shadow-black/10 backdrop-blur-xl sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-white">Estoque em atenção</h2>
          <p className="mt-1 text-sm text-slate-400">Produtos no mínimo ou abaixo do mínimo configurado.</p>
        </div>
        <AlertTriangle className="h-5 w-5 text-amber-300" />
      </div>

      <div className="mt-5 space-y-3">
        {criticos.length > 0 ? (
          criticos.map((produto) => (
            <div key={produto.id} className="flex items-center justify-between gap-4 rounded-2xl border border-white/[0.10] bg-slate-950/35 p-4">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-white">{produto.nome}</p>
                <p className="mt-1 text-xs text-slate-400">{produto.categoria || "Sem categoria"} · mínimo {produto.estoqueMinimo} {produto.unidade}</p>
              </div>
              <span className="rounded-full border border-amber-300/20 bg-amber-300/10 px-3 py-1 text-xs font-semibold text-amber-100">
                {produto.quantidade} {produto.unidade}
              </span>
            </div>
          ))
        ) : (
          <p className="rounded-2xl border border-dashed border-white/[0.12] p-5 text-sm text-slate-400">
            Nenhum produto crítico no momento.
          </p>
        )}
      </div>
    </section>
  );
}

function RankingClientes({ clientes, agendamentos }: { clientes: ClienteRelatorio[]; agendamentos: AgendamentoRelatorio[] }) {
  const ranking = clientes
    .map((cliente) => {
      const totalAgendamentos = agendamentos.filter((item) => item.clienteId === cliente.id).length;

      return {
        ...cliente,
        totalAgendamentos,
      };
    })
    .sort((a, b) => b.valorGasto + b.totalAgendamentos * 100 - (a.valorGasto + a.totalAgendamentos * 100))
    .slice(0, 8);

  return (
    <section className="rounded-3xl border border-white/[0.12] bg-white/[0.08] p-5 shadow-2xl shadow-black/10 backdrop-blur-xl sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-white">Ranking de clientes</h2>
          <p className="mt-1 text-sm text-slate-400">Prioriza recorrência e valor registrado.</p>
        </div>
        <Users className="h-5 w-5 text-slate-400" />
      </div>

      <div className="mt-5 space-y-3">
        {ranking.length > 0 ? (
          ranking.map((cliente, index) => (
            <div key={cliente.id} className="flex items-center justify-between gap-4 rounded-2xl border border-white/[0.10] bg-slate-950/35 p-4">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/[0.10] text-xs font-semibold text-white">
                  {index + 1}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-white">{cliente.nome}</p>
                  <p className="mt-1 text-xs text-slate-400">{cliente.totalAgendamentos} agendamento(s)</p>
                </div>
              </div>
              <span className="shrink-0 text-sm font-semibold text-cyan-100">{formatarMoeda(cliente.valorGasto)}</span>
            </div>
          ))
        ) : (
          <p className="rounded-2xl border border-dashed border-white/[0.12] p-5 text-sm text-slate-400">
            Sem clientes cadastrados para o ranking.
          </p>
        )}
      </div>
    </section>
  );
}

function TabelaLancamentos({ lancamentos }: { lancamentos: LancamentoRelatorio[] }) {
  return (
    <section className="rounded-3xl border border-white/[0.12] bg-white/[0.08] p-5 shadow-2xl shadow-black/10 backdrop-blur-xl sm:p-6">
      <div className="mb-5 flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-white">Lançamentos recentes</h2>
        <ChevronRight className="h-5 w-5 text-slate-400" />
      </div>

      <div className="hidden overflow-hidden rounded-2xl border border-white/[0.10] md:block">
        <table className="w-full text-left text-sm">
          <thead className="bg-white/[0.06] text-xs uppercase tracking-[0.2em] text-slate-400">
            <tr>
              <th className="px-4 py-3">Data</th>
              <th className="px-4 py-3">Descrição</th>
              <th className="px-4 py-3">Categoria</th>
              <th className="px-4 py-3 text-right">Valor</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.08]">
            {lancamentos.slice(0, 8).map((item) => (
              <tr key={item.id} className="bg-slate-950/25">
                <td className="px-4 py-4 text-slate-400">{formatarData(item.data)}</td>
                <td className="px-4 py-4 font-medium text-white">{item.descricao}</td>
                <td className="px-4 py-4 text-slate-400">{item.categoria || "-"}</td>
                <td className={`px-4 py-4 text-right font-semibold ${item.tipo === "ENTRADA" ? "text-emerald-200" : "text-rose-200"}`}>
                  {item.tipo === "ENTRADA" ? "+" : "-"} {formatarMoeda(item.valor)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="space-y-3 md:hidden">
        {lancamentos.slice(0, 8).map((item) => (
          <div key={item.id} className="rounded-2xl border border-white/[0.10] bg-slate-950/35 p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-medium text-white">{item.descricao}</p>
                <p className="mt-1 text-xs text-slate-400">{formatarData(item.data)} · {item.categoria || "Sem categoria"}</p>
              </div>
              <span className={`shrink-0 text-sm font-semibold ${item.tipo === "ENTRADA" ? "text-emerald-200" : "text-rose-200"}`}>
                {formatarMoeda(item.valor)}
              </span>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export default function RelatoriosClient({ data }: Props) {
  const [periodo, setPeriodo] = useState<PeriodoRelatorio>("mes");
  const [aba, setAba] = useState<AbaRelatorio>("financeiro");
  const [busca, setBusca] = useState("");

  const termoBusca = normalizarTexto(busca.trim());

  const lancamentosFiltrados = useMemo(
    () => data.lancamentos.filter((item) => isWithinPeriod(item.data, periodo)),
    [data.lancamentos, periodo]
  );

  const agendamentosFiltrados = useMemo(
    () => data.agendamentos.filter((item) => isWithinPeriod(item.data, periodo)),
    [data.agendamentos, periodo]
  );



  const produtosAtivos = data.produtos.filter(
    (produto) => produto.status.toLowerCase() === "ativo",
  );
  const produtosCriticos = produtosAtivos.filter(
    (produto) =>
      produto.estoqueMinimo > 0 &&
      produto.quantidade <= produto.estoqueMinimo,
  );
  const valorEstoque = produtosAtivos.reduce(
    (acc, produto) => acc + produto.quantidade * produto.valorCompra,
    0,
  );

  const categoriasReceita = useMemo(() => agruparPorCategoria(lancamentosFiltrados, "ENTRADA"), [lancamentosFiltrados]);
  const categoriasDespesa = useMemo(() => agruparPorCategoria(lancamentosFiltrados, "SAIDA"), [lancamentosFiltrados]);
  const procedimentos = useMemo(() => agruparAgendamentosPorProcedimento(agendamentosFiltrados), [agendamentosFiltrados]);
  const statusAgenda = useMemo(() => agruparStatusAgenda(agendamentosFiltrados), [agendamentosFiltrados]);

  const lancamentosBuscados = useMemo(() => {
    if (!termoBusca) return lancamentosFiltrados;

    return lancamentosFiltrados.filter((item) =>
      normalizarTexto(`${item.descricao} ${item.categoria || ""} ${item.tipo}`).includes(termoBusca)
    );
  }, [lancamentosFiltrados, termoBusca]);

  const agendamentosBuscados = useMemo(() => {
    if (!termoBusca) return agendamentosFiltrados;

    return agendamentosFiltrados.filter((item) =>
      normalizarTexto(`${item.clienteNome} ${item.procedimento} ${item.status}`).includes(termoBusca)
    );
  }, [agendamentosFiltrados, termoBusca]);

  return (
    <div className="space-y-6 pb-8">
      <section className="relative overflow-hidden rounded-[2rem] border border-white/[0.12] bg-gradient-to-br from-slate-800/80 via-slate-900/70 to-violet-950/30 p-5 shadow-2xl shadow-black/20 backdrop-blur-xl sm:p-7">
        <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-cyan-400/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-28 left-1/3 h-72 w-72 rounded-full bg-violet-400/10 blur-3xl" />

        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-white/[0.12] bg-white/[0.08] px-3 py-1 text-xs font-medium text-slate-300">
              <Sparkles className="h-3.5 w-3.5 text-cyan-200" />
              Inteligência gerencial
            </div>
            <h1 className="mt-4 text-3xl font-semibold tracking-tight text-white sm:text-4xl">Relatórios Premium</h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-300 [.theme-light_&]:!text-slate-900">
              Análise consolidada de financeiro, agenda, clientes, estoque e marketing para decisões mais rápidas.
            </p>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative">
              <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={busca}
                onChange={(event) => setBusca(event.target.value)}
                placeholder="Buscar no relatório"
                className="h-12 w-full rounded-2xl border border-white/[0.12] bg-slate-950/35 pl-11 pr-4 text-sm text-white outline-none transition placeholder:text-slate-500 focus:border-cyan-300/50 sm:w-72"
              />
            </div>
            <Link
              href="/relatorios/procedimentos"
              className="inline-flex h-12 items-center justify-center rounded-2xl border border-white/[0.12] bg-white/[0.08] px-5 text-sm font-semibold text-white transition hover:bg-white/[0.14]"
            >
              Relatório por procedimento
            </Link>
            <Link
              href="/relatorios/porta-de-entrada"
              className="inline-flex h-12 items-center justify-center rounded-2xl border border-white/[0.12] bg-white/[0.08] px-5 text-sm font-semibold text-white transition hover:bg-white/[0.14]"
            >
              Porta de entrada
            </Link>
            <Button onClick={() => baixarRelatorio(data, periodo)} className="h-12 rounded-2xl">
              <Download className="mr-2 h-4 w-4" />
              Exportar CSV
            </Button>
          </div>
        </div>
      </section>

      <section className="flex flex-col gap-3 rounded-3xl border border-white/[0.12] bg-white/[0.07] p-3 backdrop-blur-xl xl:flex-row xl:items-center xl:justify-between">
        <div className="flex gap-2 overflow-x-auto pb-1 xl:pb-0">
          {abas.map((item) => (
            <button
              key={item.value}
              type="button"
              onClick={() => setAba(item.value)}
              className={`shrink-0 rounded-2xl px-4 py-2.5 text-sm font-medium transition ${
                aba === item.value
                  ? "bg-white text-slate-950 shadow-lg shadow-black/10"
                  : "text-slate-300 hover:bg-white/[0.08] hover:text-white"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className={aba === "retorno" ? "hidden" : "grid grid-cols-2 gap-2 sm:flex"}>
          {periodoOptions.map((item) => (
            <button
              key={item.value}
              type="button"
              onClick={() => setPeriodo(item.value)}
              className={`rounded-2xl px-4 py-2.5 text-sm font-medium transition ${
                periodo === item.value
                  ? "bg-cyan-300 text-slate-950"
                  : "border border-white/[0.10] bg-slate-950/25 text-slate-300 hover:bg-white/[0.08]"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </section>

      <p className="rounded-2xl border border-white/[0.10] bg-white/[0.05] px-4 py-3 text-xs leading-5 text-slate-300">
        Quanto entrou, saiu e sobrou fica no <a href="/painel-dono" className="font-semibold text-cyan-200 underline">Resumo do mês</a>;
        a evolução mês a mês, na aba <a href="/gestao?aba=meses" className="font-semibold text-cyan-200 underline">Mês a mês</a>.
        Aqui ficam as listas para conferir e exportar.
      </p>

      {aba === "financeiro" ? (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          <BarList title="Despesas por categoria" items={categoriasDespesa} currency />
          <BarList title="Receitas por categoria" items={categoriasReceita} currency />
          <TabelaLancamentos lancamentos={lancamentosBuscados} />
        </div>
      ) : null}

      {aba === "agenda" ? (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          <BarList title="Procedimentos mais agendados" items={procedimentos} />
          <BarList title="Status da agenda" items={statusAgenda} />
          <section className="rounded-3xl border border-white/[0.12] bg-white/[0.08] p-5 shadow-2xl shadow-black/10 backdrop-blur-xl sm:p-6 xl:col-span-2">
            <div className="mb-5 flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold text-white">Agendamentos do período</h2>
              <CalendarDays className="h-5 w-5 text-slate-400" />
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {agendamentosBuscados.slice(0, 12).map((item) => (
                <div key={item.id} className="rounded-2xl border border-white/[0.10] bg-slate-950/35 p-4">
                  <p className="text-sm font-medium text-white">{item.clienteNome}</p>
                  <p className="mt-1 text-xs text-slate-400">{formatarData(item.data)} · {item.procedimento}</p>
                  <span className="mt-3 inline-flex rounded-full border border-white/[0.12] bg-white/[0.07] px-3 py-1 text-xs text-slate-300">{item.status}</span>
                </div>
              ))}
            </div>
          </section>
        </div>
      ) : null}

      {aba === "clientes" ? (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          <RankingClientes clientes={data.clientes} agendamentos={data.agendamentos} />
          <BarList
            title="Procedimentos da base"
            items={Object.entries(
              data.clientes.reduce<Record<string, number>>((acc, cliente) => {
                const procedimento = cliente.procedimento || "Sem procedimento";
                acc[procedimento] = (acc[procedimento] || 0) + 1;
                return acc;
              }, {})
            )
              .map(([label, value]) => ({ label, value }))
              .sort((a, b) => b.value - a.value)
              .slice(0, 6)}
          />
        </div>
      ) : null}

      {aba === "retorno" ? <RetornoClientes dados={data.retorno} /> : null}

      {aba === "estoque" ? (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          <ProdutosCriticos produtos={produtosAtivos} />
          <BarList
            title="Valor por categoria"
            items={Object.entries(
              produtosAtivos.reduce<Record<string, number>>((acc, produto) => {
                const categoria = produto.categoria || "Sem categoria";
                acc[categoria] = (acc[categoria] || 0) + produto.quantidade * produto.valorCompra;
                return acc;
              }, {})
            )
              .map(([label, value]) => ({ label, value }))
              .sort((a, b) => b.value - a.value)
              .slice(0, 6)}
            currency
          />
          <section className="rounded-3xl border border-white/[0.12] bg-white/[0.08] p-5 shadow-2xl shadow-black/10 backdrop-blur-xl sm:p-6 xl:col-span-2">
            <div className="mb-5 flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold text-white">Resumo do estoque</h2>
              <PackageSearch className="h-5 w-5 text-slate-400" />
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div className="rounded-2xl border border-white/[0.10] bg-slate-950/35 p-4">
                <p className="text-sm text-slate-400">Produtos cadastrados</p>
                <p className="mt-3 text-2xl font-semibold text-white">{produtosAtivos.length}</p>
              </div>
              <div className="rounded-2xl border border-white/[0.10] bg-slate-950/35 p-4">
                <p className="text-sm text-slate-400">Valor de compra</p>
                <p className="mt-3 text-2xl font-semibold text-white">{formatarMoeda(valorEstoque)}</p>
              </div>
              <div className="rounded-2xl border border-white/[0.10] bg-slate-950/35 p-4">
                <p className="text-sm text-slate-400">Alertas</p>
                <p className="mt-3 text-2xl font-semibold text-amber-100">{produtosCriticos.length}</p>
              </div>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}
