"use client";

import ClienteProfileActions from "./ClienteProfileActions";
import AvisoPacoteAberto from "@/components/pacotes/AvisoPacoteAberto";
import type { Cliente } from "@/lib/types";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Camera,
  FileText,
  MapPin,
  Phone,
  Sparkles,
  Stethoscope,
} from "lucide-react";

import type { ClienteClinicoData } from "../types";
import { formatarData, formatarMoeda } from "@/lib/format";

type Props = {
  data: ClienteClinicoData;
  cliente: Cliente;
  podeJuntar?: boolean;
  // De onde a cliente veio de verdade (origem real, nunca so a campanha).
  atribuicao?: {
    origem: string | null;
    origemDosContatos: string[];
    campanha: string | null;
    cliquePago: boolean;
    /** Conta na campanha so porque foi indicada por cliente de anuncio. */
    porIndicacao?: boolean;
  };
  // "Indicada por" / "Indicou" (montado na pagina).
  indicacao?: React.ReactNode;
  // Faltas e desmarcacoes da cliente (para saber quem costuma faltar).
  presenca?: {
    atendidos: number;
    itens: Array<{
      id: number;
      data: string;
      procedimento: string;
      faltou: boolean;
      horasDeAviso: number | null;
    }>;
  };
};


function montarEnderecoEstruturado(cliente: Cliente) {
  const linhaLogradouro = [cliente.logradouro, cliente.numero]
    .filter(Boolean)
    .join(", ");
  const linhaLocalidade = [cliente.bairro, cliente.cidade, cliente.estado]
    .filter(Boolean)
    .join(" - ");

  return [linhaLogradouro, cliente.complemento, linhaLocalidade, cliente.cep]
    .filter(Boolean)
    .join(" | ");
}

function getInitials(nome: string) {
  return nome
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((parte) => parte[0]?.toUpperCase())
    .join("");
}

export default function ClienteProfileHeader({
  data,
  cliente,
  atribuicao,
  indicacao,
  presenca,
  podeJuntar = false,
}: Props) {
  const totalProcedimentos = data.procedimentos.length;

  // Inclui o que já foi pago em pacotes (mesmo antes da sessão acontecer) -
  // sem isso, um adiantamento de pacote ficava fora do "Investimento",
  // mostrando R$ 0,00 mesmo com dinheiro já recebido de verdade.
  // Sinal ja pago de horario futuro tambem e dinheiro recebido: entra aqui.
  const sinaisPagos = data.sinaisPagos ?? 0;
  const valorInvestido =
    data.procedimentos.reduce(
      (total, procedimento) => total + procedimento.valor,
      0,
    ) +
    data.pacotes.reduce((total, pacote) => total + (pacote.pagoNoAtendimento ? 0 : pacote.valorPago), 0) +
    sinaisPagos;

  // Atendimentos por dia (procedimentos + produtos comprados no mesmo dia),
  // do mais recente para o mais antigo.
  const diaDe = (iso: string) =>
    new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const porDia = new Map<string, { data: string; nomes: string[]; produtos: number }>();
  for (const procedimento of data.procedimentos) {
    const dia = diaDe(procedimento.dataProcedimento);
    const grupo = porDia.get(dia) ?? { data: procedimento.dataProcedimento, nomes: [], produtos: 0 };
    if (!grupo.nomes.includes(procedimento.nome)) grupo.nomes.push(procedimento.nome);
    porDia.set(dia, grupo);
  }
  for (const compra of data.compras ?? []) {
    const dia = diaDe(compra.data);
    const grupo = porDia.get(dia) ?? { data: compra.data, nomes: [], produtos: 0 };
    grupo.produtos += compra.itens.reduce((soma, item) => soma + item.quantidade, 0);
    porDia.set(dia, grupo);
  }
  const atendimentos = [...porDia.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([, grupo]) => grupo);
  const ultimoAtendimento = atendimentos[0];
  const ultimaEvolucao = data.evolucoes[0];
  const totalFotos = data.fotos.length;
  const enderecoEstruturado = montarEnderecoEstruturado(cliente);
  const enderecoOriginal = cliente.enderecoOriginal?.trim() || "";

  const router = useRouter();

  return (
    <section className="relative overflow-hidden rounded-3xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-white/[0.06] sm:p-6">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(139,92,246,0.14),transparent_35%),radial-gradient(circle_at_bottom_left,rgba(13,148,136,0.10),transparent_32%)]" />

      <div className="relative space-y-5">
        <button
          type="button"
          onClick={() => router.back()}
          className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-600 transition hover:border-violet-200 hover:bg-violet-50 hover:text-violet-700 dark:border-white/10 dark:bg-white/[0.06] dark:text-slate-300"
        >
          <ArrowLeft className="size-4" />
          Voltar
        </button>

        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-center gap-4">
            <div className="flex size-16 shrink-0 items-center justify-center rounded-3xl bg-gradient-to-br from-violet-600 to-fuchsia-500 text-xl font-bold text-white shadow-lg shadow-violet-500/20">
              {getInitials(data.nome)}
            </div>

            <div className="min-w-0">
              <div
                className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold ${
                  cliente.status === "Ativa"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-500/15 dark:text-emerald-300"
                    : "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-400/20 dark:bg-rose-500/15 dark:text-rose-300"
                }`}
              >
                <Sparkles className="size-3.5" />
                Cliente {cliente.status.toLowerCase()}
              </div>

              <h1 className="mt-2 truncate text-2xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
                {data.nome}
              </h1>

              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Histórico clínico, evolução e relacionamento.
              </p>
            </div>
          </div>

          <ClienteProfileActions cliente={cliente} podeJuntar={podeJuntar} />
        </div>

        {atribuicao ? (
          <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm dark:border-white/10 dark:bg-white/[0.04]">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              De onde veio
            </p>
            <p className="mt-1 font-medium text-slate-800 dark:text-slate-100">
              {atribuicao.origem ||
                atribuicao.origemDosContatos[0] ||
                "Origem não informada"}
              {atribuicao.origemDosContatos.filter((item) => item !== atribuicao.origem).length > 0
                ? ` (contatos: ${atribuicao.origemDosContatos.filter((item) => item !== atribuicao.origem).join(", ")})`
                : ""}
            </p>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {atribuicao.cliquePago && atribuicao.porIndicacao
                ? `Indicada por cliente de anúncio${atribuicao.campanha ? ` · conta na campanha: ${atribuicao.campanha}` : ""}.`
                : atribuicao.cliquePago
                ? `Clique pago confirmado${atribuicao.campanha ? ` · campanha: ${atribuicao.campanha}` : ""}.`
                : atribuicao.campanha
                  ? `Caiu na página da campanha "${atribuicao.campanha}", mas sem clique pago: não conta nos números da campanha.`
                  : "Sem clique pago."}
            </p>
            {indicacao}
          </div>
        ) : null}

        {presenca && presenca.itens.length > 0 ? (() => {
          const faltas = presenca.itens.filter((item) => item.faltou).length;
          const desmarcou = presenca.itens.length - faltas;
          const atencao = faltas >= 2 || presenca.itens.length >= 3;
          return (
            <details
              className={`rounded-2xl border px-4 py-3 text-sm ${
                atencao
                  ? "border-amber-200 bg-amber-50 dark:border-amber-400/20 dark:bg-amber-500/10"
                  : "border-slate-200 bg-slate-50 dark:border-white/10 dark:bg-white/[0.04]"
              }`}
            >
              <summary className="cursor-pointer list-none">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Faltas e desmarcações
                </p>
                <p className="mt-1 font-medium text-slate-800 dark:text-slate-100">
                  Faltou {faltas}x · Desmarcou {desmarcou}x
                  <span className="font-normal text-slate-500 dark:text-slate-400">
                    {" "}· {presenca.atendidos} atendimento(s) realizado(s)
                  </span>
                </p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {atencao ? "Costuma faltar ou desmarcar: vale pedir sinal. " : ""}
                  <span className="underline decoration-dotted underline-offset-2">Ver datas</span>
                </p>
              </summary>
              <ul className="mt-2 space-y-1 border-t border-slate-200 pt-2 text-xs text-slate-600 dark:border-white/10 dark:text-slate-300">
                {presenca.itens.map((item) => (
                  <li key={item.id} className="flex flex-wrap justify-between gap-x-3">
                    <span>
                      {formatarData(item.data)} · {item.procedimento}
                    </span>
                    <span className={item.faltou ? "font-semibold text-rose-600 dark:text-rose-300" : "text-slate-500 dark:text-slate-400"}>
                      {item.faltou
                        ? "Faltou"
                        : item.horasDeAviso !== null
                          ? `Desmarcou ${item.horasDeAviso >= 48 ? `${Math.round(item.horasDeAviso / 24)} dias` : `${item.horasDeAviso}h`} antes`
                          : "Desmarcou"}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          );
        })() : null}

        <AvisoPacoteAberto
          pacotes={data.pacotes.filter((pacote) => pacote.status === "Aberto")}
          href="#pacotes"
        />

        {enderecoEstruturado || enderecoOriginal ? (
          <div className="rounded-2xl border border-sky-200 bg-sky-50 p-4 dark:border-sky-400/20 dark:bg-sky-500/10">
            <div className="flex items-start gap-3">
              <MapPin className="mt-0.5 size-5 shrink-0 text-sky-700 dark:text-sky-300" />
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wide text-sky-700 dark:text-sky-300">
                  Endereço
                </p>
                {enderecoEstruturado ? (
                  <p className="mt-1 break-words text-sm font-medium text-slate-800 dark:text-slate-100">
                    {enderecoEstruturado}
                  </p>
                ) : null}
                {enderecoOriginal ? (
                  <p className="mt-1 break-words text-xs leading-5 text-slate-600 dark:text-slate-300">
                    {enderecoEstruturado ? "Original importado: " : ""}
                    {enderecoOriginal}
                  </p>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}

        {cliente.contatoConfiancaNome || cliente.contatoConfiancaTelefone ? (
          <div className="rounded-2xl border border-teal-200 bg-teal-50 p-4 dark:border-teal-400/20 dark:bg-teal-500/10">
            <div className="flex items-start gap-3">
              <Phone className="mt-0.5 size-5 shrink-0 text-teal-700 dark:text-teal-300" />

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold uppercase tracking-wide text-teal-800 dark:text-teal-200">
                    Contato de confiança
                  </p>

                  {cliente.contatoConfiancaAutorizado ? (
                    <span className="rounded-full border border-emerald-200 bg-emerald-100 px-2.5 py-1 text-[10px] font-bold text-emerald-800 dark:border-emerald-400/20 dark:bg-emerald-500/15 dark:text-emerald-200">
                      Contato autorizado
                    </span>
                  ) : (
                    <span className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[10px] font-semibold text-slate-600 dark:border-white/10 dark:bg-white/[0.05] dark:text-slate-300">
                      Autorização não registrada
                    </span>
                  )}
                </div>

                <p className="mt-2 break-words text-sm font-bold text-slate-900 dark:text-white">
                  {cliente.contatoConfiancaNome || "Nome não informado"}
                  {cliente.contatoConfiancaVinculo
                    ? ` · ${cliente.contatoConfiancaVinculo}`
                    : ""}
                </p>

                {cliente.contatoConfiancaTelefone ? (
                  <p className="mt-1 text-sm font-medium text-teal-800 dark:text-teal-200">
                    {cliente.contatoConfiancaTelefone}
                  </p>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-white/10 dark:bg-white/[0.04]">
            <div className="flex items-center gap-2 text-slate-500">
              <Stethoscope className="size-4" />
              <span className="text-xs font-semibold uppercase tracking-wide">
                Procedimentos
              </span>
            </div>

            <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
              {totalProcedimentos}
            </p>

            {/* O que fez e quando (os 3 ultimos), com atalho para a lista. */}
            {data.procedimentos.length > 0 ? (
              <a href="#procedimentos" className="mt-1 block space-y-0.5 text-xs text-slate-600 hover:text-violet-700 dark:text-slate-300">
                {data.procedimentos.slice(0, 3).map((procedimento) => (
                  <span key={procedimento.id} className="block truncate">
                    {procedimento.nome} · {formatarData(procedimento.dataProcedimento)}
                  </span>
                ))}
                {data.procedimentos.length > 3 ? (
                  <span className="block font-semibold text-violet-700 dark:text-violet-300">
                    Ver todos ({data.procedimentos.length})
                  </span>
                ) : null}
              </a>
            ) : null}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-white/10 dark:bg-white/[0.04]">
            <div className="flex items-center gap-2 text-slate-500">
              <Sparkles className="size-4" />
              <span className="text-xs font-semibold uppercase tracking-wide">
                Investimento
              </span>
            </div>

            <p className="mt-2 text-2xl font-bold text-emerald-700">
              {formatarMoeda(valorInvestido)}
            </p>
            {sinaisPagos > 0 ? (
              <p className="mt-1 text-xs text-slate-500">
                Inclui {formatarMoeda(sinaisPagos)} de sinal já pago
              </p>
            ) : null}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-white/10 dark:bg-white/[0.04]">
            <div className="flex items-center gap-2 text-slate-500">
              <Stethoscope className="size-4" />
              <span className="text-xs font-semibold uppercase tracking-wide">
                Último atendimento
              </span>
            </div>

            {ultimoAtendimento ? (
              <a href="#procedimentos" className="block hover:text-violet-700">
                <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-white">
                  {ultimoAtendimento.nomes.join(" + ") || "Compra de produtos"}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {formatarData(ultimoAtendimento.data)}
                  {ultimoAtendimento.produtos > 0
                    ? ` · ${ultimoAtendimento.produtos} produto${ultimoAtendimento.produtos === 1 ? "" : "s"}`
                    : ""}
                </p>
              </a>
            ) : (
              <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-white">Nenhum</p>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-white/10 dark:bg-white/[0.04]">
            <div className="flex items-center gap-2 text-slate-500">
              <Camera className="size-4" />
              <span className="text-xs font-semibold uppercase tracking-wide">
                Fotos
              </span>
            </div>

            <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
              {totalFotos}
            </p>

            <p className="mt-1 text-xs text-slate-500">
              Evolução visual registrada
            </p>
          </div>
        </div>

        {(ultimaEvolucao || data.anamnese) && (
          <div className="rounded-2xl border border-violet-200 bg-violet-50 p-4 dark:border-violet-400/20 dark:bg-violet-500/15">
            <div className="flex items-start gap-3">
              <FileText className="mt-0.5 size-5 text-violet-700" />

              <div>
                <p className="font-semibold text-violet-900 dark:text-violet-100">
                  Última atualização clínica
                </p>

                <p className="mt-1 text-sm text-violet-700 dark:text-violet-300">
                  {ultimaEvolucao
                    ? ultimaEvolucao.titulo
                    : "Anamnese registrada"}
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}