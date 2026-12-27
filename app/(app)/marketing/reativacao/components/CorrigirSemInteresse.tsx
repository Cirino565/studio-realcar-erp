"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, ChevronDown, ChevronUp } from "lucide-react";

import { corrigirParaSemResposta } from "@/actions/reativacao-perdidos.actions";
import type { CandidatoSemResposta } from "@/lib/corrigir-sem-interesse";

/**
 * Quem foi marcado "Sem interesse" mas nunca respondeu: com um toque passa
 * para "Sem resposta" e recebe a ultima chamada automatica.
 */
export default function CorrigirSemInteresse({ candidatos }: { candidatos: CandidatoSemResposta[] }) {
  const router = useRouter();
  const [pendente, iniciar] = useTransition();
  const [aberto, setAberto] = useState(false);
  const [fora, setFora] = useState<Set<number>>(new Set());
  const [aviso, setAviso] = useState("");
  const [erro, setErro] = useState("");
  if (candidatos.length === 0 && !aviso) return null;
  const escolhidos = candidatos.filter((item) => !fora.has(item.id));

  function alternar(id: number) {
    setFora((atual) => {
      const novo = new Set(atual);
      if (novo.has(id)) novo.delete(id);
      else novo.add(id);
      return novo;
    });
  }

  function corrigir() {
    setErro("");
    iniciar(async () => {
      try {
        const resultado = await corrigirParaSemResposta(escolhidos.map((item) => item.id));
        setAviso(
          `${resultado.corrigidos} lead(s) mudaram para "Sem resposta". A última chamada sai sozinha nos próximos dias, até 10 por dia.`,
        );
        setAberto(false);
        router.refresh();
      } catch (falha) {
        setErro(falha instanceof Error ? falha.message : "Não foi possível corrigir.");
      }
    });
  }

  if (aviso && candidatos.length === 0) {
    return (
      <section className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">
        {aviso}
      </section>
    );
  }

  return (
    <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-950 dark:border-amber-400/20 dark:bg-amber-400/10 dark:text-amber-100">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-600" />
        <div className="min-w-0 flex-1">
          <p className="font-bold">
            {candidatos.length} {candidatos.length === 1 ? "lead marcado" : "leads marcados"} como &quot;Sem interesse&quot; nunca
            responderam
          </p>
          <p className="mt-1 text-xs leading-5">
            Nos últimos 30 dias, não escreveram nada depois da primeira mensagem: parece que só sumiram. Como
            &quot;Sem interesse&quot; eles não recebem a última chamada. Confira a lista, desmarque quem disse que não quer
            (por ligação, por exemplo) e corrija.
          </p>
          {aviso ? <p className="mt-2 text-xs font-semibold text-emerald-700">{aviso}</p> : null}
          {erro ? <p className="mt-2 text-xs font-semibold text-rose-700">{erro}</p> : null}
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setAberto((atual) => !atual)}
              className="inline-flex h-9 items-center gap-1 rounded-xl border border-amber-300 bg-white px-3 text-xs font-semibold text-amber-900"
            >
              {aberto ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
              {aberto ? "Esconder lista" : "Ver lista"}
            </button>
            <button
              type="button"
              onClick={corrigir}
              disabled={pendente || escolhidos.length === 0}
              className="h-9 rounded-xl bg-amber-600 px-3 text-xs font-semibold text-white disabled:opacity-60"
            >
              {pendente ? "Corrigindo..." : `Mudar ${escolhidos.length} para "Sem resposta"`}
            </button>
          </div>
          {aberto ? (
            <ul className="mt-3 max-h-80 space-y-1 overflow-y-auto rounded-xl border border-amber-200 bg-white p-2 text-sm text-slate-800">
              {candidatos.map((item) => (
                <li key={item.id}>
                  <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-amber-50">
                    <input type="checkbox" checked={!fora.has(item.id)} onChange={() => alternar(item.id)} className="size-4" />
                    <span className="min-w-0 flex-1 truncate">
                      <strong>{item.nome}</strong>
                      {item.interesse ? <span className="text-slate-500"> · {item.interesse}</span> : null}
                    </span>
                    {item.perdidoEm ? (
                      <span className="shrink-0 text-xs text-slate-500">
                        {new Date(item.perdidoEm).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" })}
                      </span>
                    ) : null}
                  </label>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>
    </section>
  );
}
