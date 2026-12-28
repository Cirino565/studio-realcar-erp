"use client";

import { CalendarClock } from "lucide-react";
import { useState, useTransition } from "react";

import { salvarOfereceHoje } from "@/actions/atendimento-ia.actions";

/** Liga/desliga: a atendente virtual oferece horario para o mesmo dia. */
export default function OferecerHoje({ inicial }: { inicial: boolean }) {
  const [oferece, setOferece] = useState(inicial);
  const [pendente, iniciar] = useTransition();
  const [erro, setErro] = useState("");

  function alternar() {
    const novo = !oferece;
    setErro("");
    setOferece(novo);
    iniciar(async () => {
      try {
        await salvarOfereceHoje(novo);
      } catch (falha) {
        setOferece(!novo);
        setErro(falha instanceof Error ? falha.message : "Não foi possível salvar.");
      }
    });
  }

  return (
    <section className="mb-5 rounded-[2rem] border border-white/[0.10] bg-white/[0.06] p-5 shadow-xl shadow-black/10 sm:p-6">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-base font-semibold text-white">
            <CalendarClock className="size-4 text-violet-300" />
            Oferecer horário para hoje
          </h2>
          <p className="mt-1 text-xs leading-5 text-slate-400">
            {oferece
              ? "Ligado: a atendente pode oferecer horários livres do próprio dia."
              : "Desligado: a atendente só oferece a partir de amanhã, mesmo se a cliente pedir hoje. Lembre de ligar de novo quando estiverem no Studio."}
          </p>
          {erro ? <p className="mt-1 text-xs font-semibold text-rose-300">{erro}</p> : null}
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={oferece}
          aria-label="Oferecer horário para hoje"
          onClick={alternar}
          disabled={pendente}
          className={`relative h-8 w-14 shrink-0 rounded-full transition disabled:opacity-60 ${oferece ? "bg-emerald-500" : "bg-slate-500"}`}
        >
          <span className={`absolute top-1 size-6 rounded-full bg-white shadow transition-all ${oferece ? "left-7" : "left-1"}`} />
        </button>
      </div>
    </section>
  );
}
