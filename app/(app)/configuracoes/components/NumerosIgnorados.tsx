"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { adicionarNumeroIgnorado, removerNumeroIgnorado } from "@/actions/contato-whatsapp.actions";

export type NumeroIgnoradoView = { id: number; nome: string; telefone: string };

/** Numeros do WhatsApp que nao viram "Novo contato (confirmar)". */
export default function NumerosIgnorados({ itens }: { itens: NumeroIgnoradoView[] }) {
  const router = useRouter();
  const [pendente, iniciar] = useTransition();
  const [telefone, setTelefone] = useState("");
  const [nome, setNome] = useState("");
  const [erro, setErro] = useState<string | null>(null);

  function adicionar() {
    setErro(null);
    iniciar(async () => {
      const resultado = await adicionarNumeroIgnorado({ telefone, nome });
      if (!resultado.ok) {
        setErro(resultado.mensagem ?? "Não foi possível adicionar.");
        return;
      }
      setTelefone("");
      setNome("");
      router.refresh();
    });
  }

  return (
    <div className="rounded-3xl border border-white/[0.08] bg-[#111827]/70 p-4">
      <p className="text-sm font-semibold text-white">Números ignorados no WhatsApp</p>
      <p className="mt-1 text-xs text-slate-500">
        Quem está aqui pode chamar no WhatsApp que não aparece em &quot;Novos contatos (confirmar)&quot;. Tirando da lista, se chamar de novo volta para confirmar.
      </p>
      <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
        <input
          value={telefone}
          onChange={(evento) => setTelefone(evento.target.value)}
          placeholder="(11) 91234-5678"
          inputMode="tel"
          className="premium-input"
        />
        <input
          value={nome}
          onChange={(evento) => setNome(evento.target.value)}
          placeholder="Quem é (opcional)"
          className="premium-input"
        />
        <button
          type="button"
          onClick={adicionar}
          disabled={pendente || !telefone.trim()}
          className="h-11 rounded-2xl bg-violet-600 px-4 text-sm font-semibold text-white disabled:opacity-60"
        >
          Adicionar
        </button>
      </div>
      {erro ? <p className="mt-2 text-xs text-rose-300">{erro}</p> : null}
      {itens.length === 0 ? (
        <p className="mt-3 text-xs text-slate-500">Nenhum número ignorado.</p>
      ) : (
        <ul className="mt-3 divide-y divide-white/[0.06] rounded-2xl border border-white/[0.08]">
          {itens.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="min-w-0">
                <span className="block truncate text-sm text-white">{item.nome}</span>
                <span className="text-xs text-slate-500">{item.telefone}</span>
              </span>
              <button
                type="button"
                disabled={pendente}
                onClick={() =>
                  iniciar(async () => {
                    await removerNumeroIgnorado(item.id);
                    router.refresh();
                  })
                }
                className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-rose-400/20 bg-rose-400/10 px-2.5 py-1.5 text-xs font-semibold text-rose-200 disabled:opacity-60"
              >
                <Trash2 className="size-3.5" />
                Tirar
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
