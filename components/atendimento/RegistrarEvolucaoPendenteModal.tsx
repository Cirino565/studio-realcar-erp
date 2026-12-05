/* eslint-disable react-hooks/set-state-in-effect */
"use client";

import { useEffect, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { Activity, AlertCircle, CheckCircle2, ImageIcon, X } from "lucide-react";

import { registrarEvolucaoPendente } from "@/actions/agendamento.actions";
import { apagarRascunhos, chaveRascunho, guardarRascunho, lerRascunho } from "@/lib/rascunho-evolucao";

export type EvolucaoPendenteItem = {
  id: number;
  clienteId: number;
  cliente: string;
  procedimento: string;
  profissional: string | null;
  data: string;
  // Só existe no caso de pendência (atendimento já finalizado). Ao
  // adiantar a evolução antes de finalizar, não existe "pendente desde".
  pendenteDesde?: string;
};

type Props = {
  open: boolean;
  item: EvolucaoPendenteItem | null;
  temProxima?: boolean;
  // "pendente" (padrão): atendimento já finalizado, faltando a evolução.
  // "antecipada": escrever antes mesmo de finalizar, com a memória fresca.
  modo?: "pendente" | "antecipada";
  onClose: () => void;
  onSaved: (agendamentoId: number) => void;
};

function formatarDataHora(value: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Sao_Paulo",
  }).format(new Date(value));
}

export default function RegistrarEvolucaoPendenteModal({
  open,
  item: itemRecebido,
  temProxima = false,
  modo = "pendente",
  onClose: fecharRecebido,
  onSaved,
}: Props) {
  // Dois procedimentos no mesmo atendimento: depois de salvar o 1o, pergunta
  // se ja quer fazer a evolucao do outro (sem fechar a janela).
  const [outroDoAtendimento, setOutroDoAtendimento] = useState<EvolucaoPendenteItem | null>(null);
  const [perguntaOutro, setPerguntaOutro] = useState<{ salvo: string; outro: EvolucaoPendenteItem } | null>(null);
  const [salvos, setSalvos] = useState<number[]>([]);
  const item = outroDoAtendimento ?? itemRecebido;
  const [descricao, setDescricao] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    setMounted(true);
  }, []);

  const [recuperado, setRecuperado] = useState(false);

  useEffect(() => {
    // Volta o texto que ficou guardado neste celular, se houver.
    const rascunho = open && item ? lerRascunho(chaveRascunho(item.id)) : "";
    setDescricao(rascunho);
    setRecuperado(Boolean(rascunho));
    setErro(null);
  }, [open, item?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    // Janela reaberta ou outro atendimento: comeca do zero.
    setOutroDoAtendimento(null);
    setPerguntaOutro(null);
    setSalvos([]);
  }, [open, itemRecebido?.id]);

  /** Fim da sequencia: avisa a tela de cada evolucao salva. */
  function concluirSequencia(ids: number[]) {
    setOutroDoAtendimento(null);
    setPerguntaOutro(null);
    setSalvos([]);
    for (const id of ids) onSaved(id);
  }

  function onClose() {
    if (salvos.length > 0) concluirSequencia(salvos);
    else fecharRecebido();
  }

  useEffect(() => {
    if (!open) return;

    const bodyOverflow = document.body.style.overflow;
    const htmlOverflow = document.documentElement.style.overflow;

    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = bodyOverflow;
      document.documentElement.style.overflow = htmlOverflow;
    };
  }, [open]);

  if (!mounted || !open || !item) return null;

  function salvar() {
    if (!item) return;

    const itemAtual = item;
    const texto = descricao.trim();

    if (!texto) {
      setErro("Informe a evolução clínica antes de salvar.");
      return;
    }

    setErro(null);

    startTransition(async () => {
      try {
        const resultado = await registrarEvolucaoPendente({
          agendamentoId: itemAtual.id,
          descricao: texto,
        });
        apagarRascunhos(itemAtual.id);
        const outro = resultado.proximaDoAtendimento;
        const todos = [...salvos, itemAtual.id];
        if (outro) {
          setSalvos(todos);
          setPerguntaOutro({ salvo: itemAtual.procedimento, outro });
        } else {
          concluirSequencia(todos);
        }
      } catch (error) {
        setErro(
          error instanceof Error
            ? error.message
            : "Não foi possível registrar a evolução.",
        );
      }
    });
  }

  return createPortal(
    <div className="fixed inset-0 z-[9999] h-[100dvh] overflow-hidden">
      <button
        type="button"
        aria-label="Fechar evolução pendente"
        onClick={onClose}
        className="absolute inset-0 bg-slate-950/45 backdrop-blur-sm"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="titulo-evolucao-pendente"
        className="absolute inset-0 z-10 flex h-[100dvh] min-h-0 w-full flex-col overflow-hidden bg-slate-50 shadow-2xl sm:inset-auto sm:left-1/2 sm:top-1/2 sm:h-auto sm:max-h-[calc(100dvh-2rem)] sm:w-[calc(100%-2rem)] sm:max-w-[620px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-3xl sm:border sm:border-slate-200"
      >
        <header className="shrink-0 border-b border-slate-200 bg-white px-4 py-3 sm:px-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <div
                className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${
                  modo === "antecipada"
                    ? "bg-violet-100 text-violet-700"
                    : "bg-amber-100 text-amber-700"
                }`}
              >
                <Activity size={18} />
              </div>
              <div className="min-w-0">
                <p
                  className={`text-[10px] font-bold uppercase tracking-[0.14em] ${
                    modo === "antecipada" ? "text-violet-700" : "text-amber-700"
                  }`}
                >
                  {modo === "antecipada" ? "Adiantar evolução" : "Evolução pendente"}
                </p>
                <h2
                  id="titulo-evolucao-pendente"
                  className="truncate text-base font-bold text-slate-950"
                >
                  {item.cliente}
                </h2>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              disabled={isPending}
              className="rounded-xl border border-slate-200 bg-white p-2 text-slate-500 hover:bg-slate-50 disabled:opacity-50"
              aria-label="Fechar"
            >
              <X size={17} />
            </button>
          </div>
        </header>

        {perguntaOutro ? (
          <main className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-5">
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
              <p className="flex items-center gap-2 font-bold">
                <CheckCircle2 size={17} /> Evolução de {perguntaOutro.salvo} salva.
              </p>
              <p className="mt-3 text-slate-800">
                {perguntaOutro.outro.cliente} também fez{" "}
                <strong>{perguntaOutro.outro.procedimento}</strong> neste atendimento. Quer fazer a evolução agora?
              </p>
            </div>
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => {
                  setOutroDoAtendimento(perguntaOutro.outro);
                  setPerguntaOutro(null);
                }}
                className="inline-flex h-11 items-center justify-center rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white hover:bg-emerald-700"
              >
                Fazer agora
              </button>
              <button
                type="button"
                onClick={() => concluirSequencia(salvos)}
                className="inline-flex h-11 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-slate-700 hover:bg-slate-50"
              >
                Mais tarde
              </button>
            </div>
            <p className="mt-3 text-xs text-slate-500">Se deixar para depois, ela continua em Evoluções pendentes.</p>
          </main>
        ) : (
        <>
        <main className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
          <div className="space-y-4">
            {erro ? (
              <div className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
                <AlertCircle size={17} className="mt-0.5 shrink-0" />
                <p>{erro}</p>
              </div>
            ) : null}

            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                    Procedimento
                  </dt>
                  <dd className="mt-1 font-bold text-slate-900">{item.procedimento}</dd>
                </div>
                <div>
                  <dt className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                    Profissional
                  </dt>
                  <dd className="mt-1 font-bold text-slate-900">
                    {item.profissional || "Equipe Studio Realçar"}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                    Atendimento
                  </dt>
                  <dd className="mt-1 font-semibold text-slate-700">
                    {formatarDataHora(item.data)}
                  </dd>
                </div>
                {item.pendenteDesde ? (
                  <div>
                    <dt className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                      Pendente desde
                    </dt>
                    <dd className="mt-1 font-semibold text-amber-700">
                      {formatarDataHora(item.pendenteDesde)}
                    </dd>
                  </div>
                ) : null}
              </dl>
            </section>

            {modo === "antecipada" ? (
              <p className="rounded-2xl border border-violet-200 bg-violet-50 px-3 py-2.5 text-xs leading-5 text-violet-800">
                Escreva agora, com os detalhes ainda frescos. Quando este
                atendimento for finalizado, o sistema já vai reconhecer que a
                evolução foi registrada e não vai pedir de novo.
              </p>
            ) : null}

            <label className="block rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <span className="mb-2 block text-xs font-bold text-slate-900">
                Evolução clínica
              </span>
              {recuperado ? (
                <span className="mb-2 block rounded-lg bg-violet-50 px-2 py-1 text-[11px] font-semibold text-violet-800">
                  Recuperamos o texto que você já tinha escrito aqui. Confira e salve.
                </span>
              ) : null}
              <textarea
                autoFocus
                value={descricao}
                onChange={(event) => {
                  setDescricao(event.target.value);
                  guardarRascunho(chaveRascunho(item.id), event.target.value);
                  setErro(null);
                }}
                placeholder="Descreva a resposta da cliente, o procedimento realizado, produtos utilizados, intercorrências e orientações fornecidas."
                className="premium-input min-h-44 w-full resize-y py-3"
              />
            </label>
          </div>
        </main>

        <footer className="shrink-0 space-y-2 border-t border-slate-200 bg-white p-3 pb-[calc(.75rem+env(safe-area-inset-bottom))] sm:px-5">
          {/* As fotos sao anexadas junto com a evolucao, no fim do dia.
              Abre em outra aba para nao perder o texto ja digitado aqui. */}
          <Link
            href={`/clientes/${item.clienteId}?aba=fotos`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-violet-200 bg-violet-50 px-4 text-sm font-bold text-violet-800 hover:bg-violet-100"
          >
            <ImageIcon size={17} />
            Adicionar fotos desta cliente
          </Link>

          <button
            type="button"
            onClick={salvar}
            disabled={isPending}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            <CheckCircle2 size={17} />
            {isPending
              ? "Salvando evolução..."
              : temProxima
                ? "Salvar e abrir próxima"
                : "Salvar evolução"}
          </button>
        </footer>
        </>
        )}
      </div>
    </div>,
    document.body,
  );
}