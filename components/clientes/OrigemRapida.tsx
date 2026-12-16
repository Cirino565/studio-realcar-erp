"use client";

import { useState, useTransition } from "react";

import { definirOrigemCliente } from "@/actions/cliente-origem.actions";

const OPCOES = ["Google", "Instagram", "Indicação", "Espontâneo", "Retorno", "Outro"];

/** Aviso discreto quando a cliente esta sem origem, com escolha rapida. Nao obriga. */
export default function OrigemRapida({ clienteId, origem }: { clienteId: number; origem?: string | null }) {
  const [salva, setSalva] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  if ((origem && origem.trim()) || !clienteId) return null;
  if (salva) {
    return <p className="mt-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">Origem salva: {salva}</p>;
  }
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
      Origem não informada
      <select
        aria-label="De onde a cliente veio"
        defaultValue=""
        disabled={pendente}
        onChange={(evento) => {
          const valor = evento.target.value;
          if (!valor) return;
          iniciar(async () => {
            const resultado = await definirOrigemCliente(clienteId, valor).catch(() => ({ ok: false }));
            setSalva(resultado.ok ? valor : `${valor} (já tinha origem)`);
          });
        }}
        className="h-7 rounded-lg border border-amber-300 bg-white px-1.5 text-[11px] font-semibold text-slate-800 dark:border-amber-400/30 dark:bg-slate-900 dark:text-slate-100"
      >
        <option value="">De onde veio?</option>
        {OPCOES.map((opcao) => (
          <option key={opcao} value={opcao}>{opcao}</option>
        ))}
      </select>
    </div>
  );
}
