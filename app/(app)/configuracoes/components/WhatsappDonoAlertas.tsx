"use client";

import { BellRing } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { salvarWhatsappDono } from "@/actions/alerta-anuncios.actions";

export type WhatsappDonoView = {
  /** Numero escrito aqui (vazio = usa o do usuario administrador). */
  numero: string;
  /** Para onde vai hoje, quando o campo esta vazio. */
  doUsuario: { nome: string; telefone: string } | null;
};

/** Configuracoes > Mensagens: numero que recebe o resumo dos anuncios toda segunda. */
export default function WhatsappDonoAlertas({ dados }: { dados: WhatsappDonoView }) {
  const router = useRouter();
  const [pendente, iniciar] = useTransition();
  const [numero, setNumero] = useState(dados.numero);
  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  function salvar() {
    setAviso(null);
    setErro(null);
    iniciar(async () => {
      try {
        await salvarWhatsappDono(numero);
        setAviso("Salvo.");
        router.refresh();
      } catch (falha) {
        setErro(falha instanceof Error ? falha.message : "Não foi possível salvar.");
      }
    });
  }

  return (
    <section className="mt-5 rounded-[2rem] border border-white/[0.10] bg-white/[0.06] p-5 shadow-xl shadow-black/10 sm:p-6">
      <h2 className="flex items-center gap-2 text-base font-semibold text-white">
        <BellRing className="size-4 text-violet-300" />
        WhatsApp do dono para alertas
      </h2>
      <p className="mt-1 text-xs leading-5 text-slate-400">
        Toda segunda às 9h chega neste número o resumo da semana de cada campanha ativa: quanto gastou, quantas
        clientes vieram, quanto custou cada uma e se está OK ou precisa pausar.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <input
          value={numero}
          onChange={(evento) => setNumero(evento.target.value)}
          inputMode="tel"
          placeholder="(11) 99999-9999"
          maxLength={30}
          className="premium-input w-56 font-normal"
        />
        <button
          type="button"
          onClick={salvar}
          disabled={pendente}
          className="h-10 rounded-2xl bg-violet-600 px-4 text-sm font-semibold text-white disabled:opacity-60"
        >
          Salvar
        </button>
        {aviso ? <span className="text-xs font-semibold text-emerald-300">{aviso}</span> : null}
        {erro ? <span className="text-xs font-semibold text-rose-300">{erro}</span> : null}
      </div>
      {!numero.trim() ? (
        <p className="mt-2 text-xs text-slate-400">
          {dados.doUsuario
            ? `Em branco: vai para o telefone de ${dados.doUsuario.nome} (${dados.doUsuario.telefone}), do cadastro de usuários.`
            : "Em branco e sem telefone de administrador cadastrado: o resumo vira só um aviso no celular de vocês."}
        </p>
      ) : null}
    </section>
  );
}
