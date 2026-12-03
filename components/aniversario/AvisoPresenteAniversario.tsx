"use client";

import { Gift } from "lucide-react";

export type PresenteAniversarioAviso = {
  clienteId: number;
  presente: string;
  validoAte: string;
};

// Aviso "entregar o presente de aniversario". Aparece nos detalhes do
// agendamento ate a cliente ser atendida (ou o presente vencer), para quem
// atende nao esquecer de entregar.
export default function AvisoPresenteAniversario({ presente }: { presente?: PresenteAniversarioAviso | null }) {
  if (!presente) return null;

  return (
    <div className="rounded-2xl border border-rose-200 bg-rose-50 p-3 dark:border-rose-400/30 dark:bg-rose-500/10">
      <div className="flex items-start gap-3">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-rose-200 text-rose-800 dark:bg-rose-400/20 dark:text-rose-200">
          <Gift className="size-[18px]" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-bold uppercase tracking-wide text-rose-700 dark:text-rose-200">
            Presente de aniversário
          </p>
          <p className="mt-0.5 break-words text-sm font-bold text-rose-950 dark:text-rose-50">
            Entregar {presente.presente}
          </p>
          <p className="mt-1 text-xs text-rose-800 dark:text-rose-200">
            Vale até {presente.validoAte}. O aviso some depois que ela for atendida.
          </p>
        </div>
      </div>
    </div>
  );
}
