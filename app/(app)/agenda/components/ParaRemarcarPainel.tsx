"use client";

import { useState } from "react";
import { CalendarClock, CalendarPlus, ChevronDown, Hand, Loader2, MessageCircle, Undo2, UserX } from "lucide-react";

import { definirChamadaRemarcacao, encerrarRemarcacao } from "@/actions/remarcacao.actions";
import type { RemarcacaoPendente } from "@/lib/remarcacao";
import { buildWhatsAppUrl } from "@/lib/whatsapp";

type Props = {
  pendentes: RemarcacaoPendente[];
  onAgendar: (pendente: RemarcacaoPendente) => void;
};

function moeda(valor: number) {
  return valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function dataCurta(valor: string | null) {
  if (!valor) return "";
  return new Date(valor).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    timeZone: "America/Sao_Paulo",
  });
}

function diaISO(valor: string) {
  return new Date(valor).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
}

function amanhaISO() {
  const amanha = new Date(Date.now() + 24 * 60 * 60 * 1000);
  return amanha.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
}

function primeiroNome(nome: string) {
  return nome.trim().split(/\s+/)[0] || nome;
}

export default function ParaRemarcarPainel({ pendentes, onAgendar }: Props) {
  const [aberto, setAberto] = useState(false);
  const [desistindo, setDesistindo] = useState<number | null>(null);
  const [salvando, setSalvando] = useState<number | null>(null);
  const [erro, setErro] = useState("");
  // "Chamar em": qual cliente esta escolhendo a data, e a data.
  const [programando, setProgramando] = useState<number | null>(null);
  const [dataChamar, setDataChamar] = useState("");
  const [verOutros, setVerOutros] = useState(false);

  if (pendentes.length === 0) return null;

  const ativos = pendentes.filter((item) => item.grupo === "ATIVO");
  const programados = pendentes
    .filter((item) => item.grupo === "PROGRAMADO")
    .sort((a, b) => (a.chamarEm || "").localeCompare(b.chamarEm || ""));
  const elaChama = pendentes.filter((item) => item.grupo === "ELA_CHAMA");
  const outros = [...programados, ...elaChama];
  const comSinal = ativos.filter((item) => item.sinalGuardado).length;
  const resumoOutros = [
    programados.length > 0 ? `${programados.length} para chamar depois` : "",
    elaChama.length > 0 ? `${elaChama.length} ela vai chamar` : "",
  ]
    .filter(Boolean)
    .join(" · ");

  async function definir(pendente: RemarcacaoPendente, escolha: "CHAMAR_EM" | "ELA_CHAMA" | "VOLTAR", data?: string) {
    setErro("");
    setSalvando(pendente.id);
    try {
      await definirChamadaRemarcacao({ agendamentoId: pendente.id, escolha, data });
      window.location.reload();
    } catch (e) {
      setSalvando(null);
      setErro(e instanceof Error && e.message ? e.message : "Não foi possível salvar.");
    }
  }

  async function desistiu(pendente: RemarcacaoPendente, sinal?: "RETER" | "DEVOLVER") {
    setErro("");
    setSalvando(pendente.id);
    try {
      await encerrarRemarcacao({ agendamentoId: pendente.id, sinal });
      window.location.reload();
    } catch (e) {
      setSalvando(null);
      setErro(e instanceof Error && e.message ? e.message : "Não foi possível salvar.");
    }
  }

  return (
    <section className="mb-2 rounded-2xl border border-amber-200 bg-amber-50/80 shadow-sm dark:border-amber-400/20 dark:bg-amber-500/10 sm:mb-3">
      <button
        type="button"
        onClick={() => setAberto((atual) => !atual)}
        aria-expanded={aberto}
        className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left sm:px-4 sm:py-3"
      >
        <span className="min-w-0">
          <span className="block truncate text-sm font-bold text-amber-900 dark:text-amber-100">
            Para remarcar: {ativos.length} cliente{ativos.length === 1 ? "" : "s"}
            {comSinal > 0 ? (
              <span className="font-semibold text-amber-800/80 sm:hidden"> · {comSinal} com sinal</span>
            ) : null}
          </span>
          {/* No celular fica so a linha de cima (a agenda precisa de espaco). */}
          <span className="hidden text-xs text-amber-800/80 dark:text-amber-200/80 sm:block">
            Desmarcaram ou faltaram e ainda não têm nova data
            {comSinal > 0 ? ` · ${comSinal} com sinal guardado` : ""}
            {resumoOutros ? ` · ${resumoOutros}` : ""}
          </span>
        </span>
        <ChevronDown
          size={18}
          className={`shrink-0 text-amber-700 transition ${aberto ? "rotate-180" : ""}`}
        />
      </button>

      {aberto ? (
        <ul className="space-y-2 border-t border-amber-200 px-3 py-3 dark:border-amber-400/20">
          {ativos.length === 0 ? (
            <li className="rounded-xl bg-white px-3 py-2 text-xs font-semibold text-slate-600 dark:bg-slate-900 dark:text-slate-300">
              Ninguém para chamar agora.
            </li>
          ) : null}
          {ativos.map((pendente) => {
            const whatsapp = pendente.telefone
              ? buildWhatsAppUrl(
                  pendente.telefone,
                  `Oi, ${primeiroNome(pendente.clienteNome)}! Tudo bem? Vamos remarcar o seu horário de ${pendente.procedimento}? Me diga o melhor dia para você.`,
                )
              : null;

            return (
              <li
                key={pendente.id}
                className="flex flex-col gap-2 rounded-xl border border-amber-200 bg-white px-3 py-2 text-sm dark:border-white/10 dark:bg-slate-900 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 flex-wrap items-start justify-between gap-2 sm:flex-1">
                  <div className="min-w-0">
                    {/* Nome leva ao dia em que estava marcada. */}
                    <a
                      href={`/agenda?data=${diaISO(pendente.data)}&agendamentoId=${pendente.id}`}
                      title="Ver o dia em que estava marcada"
                      className="break-words font-bold text-slate-900 underline-offset-2 hover:text-violet-700 hover:underline dark:text-white"
                    >
                      {pendente.clienteNome}
                    </a>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      {pendente.procedimento}
                      {pendente.naturezaAtendimento === "RETORNO" ? " (retorno)" : ""} · era {dataCurta(pendente.data)}
                      {pendente.status === "Faltou" ? " · faltou" : ` · desmarcou ${dataCurta(pendente.desmarcadoEm)}`}
                    </p>
                    {pendente.motivo ? (
                      <p className="mt-0.5 text-xs italic text-slate-500 dark:text-slate-400">{pendente.motivo}</p>
                    ) : null}
                    {pendente.situacao ? (
                      <p className="mt-0.5 text-xs font-semibold text-violet-700 dark:text-violet-300">{pendente.situacao}</p>
                    ) : null}
                  </div>
                  {pendente.sinalGuardado ? (
                    <span className="shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                      Sinal guardado {moeda(pendente.valorSinal)}
                    </span>
                  ) : null}
                </div>

                {desistindo === pendente.id ? (
                  <div className="rounded-lg bg-slate-50 p-2 text-xs text-slate-700 dark:bg-white/[0.06] dark:text-slate-200">
                    {pendente.sinalGuardado ? (
                      <>
                        <p className="font-semibold">Ela desistiu. E o sinal de {moeda(pendente.valorSinal)}?</p>
                        <div className="mt-2 flex flex-wrap gap-2">
                          <button type="button" onClick={() => desistiu(pendente, "RETER")} disabled={salvando !== null} className="h-9 rounded-lg bg-rose-600 px-3 font-semibold text-white hover:bg-rose-700 disabled:opacity-50">
                            Ficar com o sinal
                          </button>
                          <button type="button" onClick={() => desistiu(pendente, "DEVOLVER")} disabled={salvando !== null} className="h-9 rounded-lg border border-slate-300 bg-white px-3 font-semibold disabled:opacity-50">
                            Devolver o sinal
                          </button>
                          <button type="button" onClick={() => setDesistindo(null)} disabled={salvando !== null} className="h-9 px-2 font-semibold text-slate-500">
                            Voltar
                          </button>
                        </div>
                      </>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold">Tirar da lista?</span>
                        <button type="button" onClick={() => desistiu(pendente)} disabled={salvando !== null} className="h-9 rounded-lg bg-rose-600 px-3 font-semibold text-white hover:bg-rose-700 disabled:opacity-50">
                          Sim, desistiu
                        </button>
                        <button type="button" onClick={() => setDesistindo(null)} disabled={salvando !== null} className="h-9 px-2 font-semibold text-slate-500">
                          Voltar
                        </button>
                      </div>
                    )}
                    {salvando === pendente.id ? <Loader2 size={14} className="mt-2 animate-spin" /> : null}
                  </div>
                ) : programando === pendente.id ? (
                  <div className="rounded-lg bg-slate-50 p-2 text-xs text-slate-700 dark:bg-white/[0.06] dark:text-slate-200">
                    <p className="font-semibold">Chamar em qual dia?</p>
                    <p className="mt-0.5 text-slate-500">Até lá ela some da lista e ninguém manda nada.</p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <input
                        type="date"
                        min={amanhaISO()}
                        value={dataChamar}
                        onChange={(event) => setDataChamar(event.target.value)}
                        className="h-9 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900"
                      />
                      <button
                        type="button"
                        onClick={() => definir(pendente, "CHAMAR_EM", dataChamar)}
                        disabled={salvando !== null || !dataChamar}
                        className="h-9 rounded-lg bg-violet-600 px-3 font-semibold text-white hover:bg-violet-700 disabled:opacity-50"
                      >
                        Salvar
                      </button>
                      <button type="button" onClick={() => setProgramando(null)} disabled={salvando !== null} className="h-9 px-2 font-semibold text-slate-500">
                        Voltar
                      </button>
                      {salvando === pendente.id ? <Loader2 size={14} className="animate-spin" /> : null}
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0 sm:flex-col">
                  <div className="col-span-2 grid grid-cols-3 gap-2 sm:flex">
                    <button
                      type="button"
                      onClick={() => onAgendar(pendente)}
                      className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-violet-600 px-2 text-xs font-bold text-white hover:bg-violet-700 sm:px-3"
                    >
                      <CalendarPlus size={14} /> Remarcar
                    </button>
                    {whatsapp ? (
                      <a
                        href={whatsapp}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2 text-xs font-bold text-emerald-700 sm:px-3"
                      >
                        <MessageCircle size={14} /> WhatsApp
                      </a>
                    ) : (
                      <span />
                    )}
                    <button
                      type="button"
                      onClick={() => setDesistindo(pendente.id)}
                      className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-600 dark:border-white/10 dark:bg-transparent dark:text-slate-300 sm:px-3"
                    >
                      <UserX size={14} /> Desistiu
                    </button>
                  </div>
                  <div className="col-span-2 grid grid-cols-2 gap-2 sm:flex sm:justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setProgramando(pendente.id);
                        setDataChamar("");
                      }}
                      className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2 text-[11px] font-semibold text-amber-800 sm:px-3"
                    >
                      <CalendarClock size={13} /> Chamar em…
                    </button>
                    <button
                      type="button"
                      onClick={() => definir(pendente, "ELA_CHAMA")}
                      disabled={salvando !== null}
                      className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2 text-[11px] font-semibold text-amber-800 disabled:opacity-50 sm:px-3"
                    >
                      {salvando === pendente.id ? <Loader2 size={13} className="animate-spin" /> : <Hand size={13} />} Ela vai chamar
                    </button>
                  </div>
                  </div>
                )}
              </li>
            );
          })}
          {outros.length > 0 ? (
            <li className="rounded-xl border border-amber-200 bg-white/70 text-sm dark:border-white/10 dark:bg-slate-900/60">
              <button
                type="button"
                onClick={() => setVerOutros((atual) => !atual)}
                aria-expanded={verOutros}
                className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs font-semibold text-slate-600 dark:text-slate-300"
              >
                <span>Fora da lista por enquanto: {resumoOutros}</span>
                <ChevronDown size={15} className={`shrink-0 transition ${verOutros ? "rotate-180" : ""}`} />
              </button>
              {verOutros ? (
                <ul className="space-y-1.5 border-t border-amber-100 px-3 py-2 dark:border-white/10">
                  {outros.map((pendente) => (
                    <li key={pendente.id} className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-800 dark:text-slate-100">{pendente.clienteNome}</p>
                        <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                          {pendente.procedimento} · {pendente.situacao}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => definir(pendente, "VOLTAR")}
                        disabled={salvando !== null}
                        className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-600 disabled:opacity-50 dark:border-white/10 dark:bg-transparent dark:text-slate-300"
                      >
                        {salvando === pendente.id ? <Loader2 size={13} className="animate-spin" /> : <Undo2 size={13} />} Voltar para a lista
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ) : null}
          {erro ? <li className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">{erro}</li> : null}
        </ul>
      ) : null}
    </section>
  );
}
