"use client";

import { Bot, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { salvarAtendenteVirtual, voltarAResponderTodas } from "@/actions/atendimento-ia.actions";

export type AtendenteVirtualView = {
  ativo: boolean;
  instrucoes: string;
  /** Horarios que ela oferece ("09:00, 11:00, ..."). */
  horarios: string;
  /** desligado | teste | ligado (variavel ATENDIMENTO_IA do Railway). */
  modoServidor: string;
  respostasHoje: number;
  conversasHoje: number;
  respostasMes: number;
  tetoMes: number;
};

/** Configuracoes > Mensagens: botao liga/desliga e instrucoes da IA do WhatsApp. */
export default function AtendenteVirtual({ dados }: { dados: AtendenteVirtualView }) {
  const router = useRouter();
  const [pendente, iniciar] = useTransition();
  const [ativo, setAtivo] = useState(dados.ativo);
  const [instrucoes, setInstrucoes] = useState(dados.instrucoes);
  const [horarios, setHorarios] = useState(dados.horarios);
  const [salvo, setSalvo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  function liberar() {
    setErro(null);
    setSalvo(false);
    iniciar(async () => {
      try {
        const resultado = await voltarAResponderTodas();
        setAviso(
          resultado.quantas === 0
            ? "Nenhuma conversa estava pausada."
            : `${resultado.quantas} conversa${resultado.quantas === 1 ? "" : "s"} voltou a ser respondida.`,
        );
      } catch (e) {
        setErro(e instanceof Error && e.message ? e.message : "Não foi possível liberar.");
      }
    });
  }

  function salvar(novoAtivo = ativo) {
    setErro(null);
    setSalvo(false);
    iniciar(async () => {
      try {
        await salvarAtendenteVirtual({ ativo: novoAtivo, instrucoes, horarios });
        setAtivo(novoAtivo);
        setSalvo(true);
        router.refresh();
      } catch (e) {
        setErro(e instanceof Error && e.message ? e.message : "Não foi possível salvar.");
      }
    });
  }

  const situacao =
    dados.modoServidor === "desligado"
      ? "Desligada no Railway (ATENDIMENTO_IA). O botão abaixo só vale quando ela estiver ligada lá."
      : !ativo
        ? "Desligada aqui: não responde ninguém."
        : dados.modoServidor === "teste"
          ? "Em teste: responde só o celular de teste."
          : "Ligada: responde as clientes no WhatsApp.";

  return (
    <section className="mt-5 rounded-[2rem] border border-white/[0.10] bg-white/[0.06] p-5 shadow-xl shadow-black/10 sm:p-6">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-violet-400/10 text-violet-200">
            <Bot className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-lg font-semibold text-white">Atendente virtual (IA)</h2>
            <p className="text-sm text-slate-400">{situacao}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => salvar(!ativo)}
          disabled={pendente}
          className={`h-10 shrink-0 rounded-2xl px-4 text-sm font-semibold text-white disabled:opacity-60 ${
            ativo ? "bg-rose-600 hover:bg-rose-700" : "bg-emerald-600 hover:bg-emerald-700"
          }`}
        >
          {pendente ? <Loader2 className="h-4 w-4 animate-spin" /> : ativo ? "Desligar" : "Ligar"}
        </button>
      </div>

      <p className="text-xs leading-5 text-slate-400">
        Hoje: {dados.respostasHoje} resposta{dados.respostasHoje === 1 ? "" : "s"} em {dados.conversasHoje} conversa
        {dados.conversasHoje === 1 ? "" : "s"}. Este mês: {dados.respostasMes} de {dados.tetoMes} (no teto ela para
        sozinha até o mês virar; perto dele vocês recebem um aviso). Quando alguém de vocês responde pelo aplicativo, ela fica quieta 12 horas
        naquela conversa. Ela não marca nem cobra: quando a cliente quer agendar, vocês recebem um aviso no celular.
      </p>

      <label className="mt-4 block text-sm font-semibold text-white">
        Instruções para ela (opcional)
        <textarea
          value={instrucoes}
          onChange={(evento) => setInstrucoes(evento.target.value)}
          rows={4}
          maxLength={2000}
          placeholder="Ex.: Em dezembro a limpeza de pele está com brinde de máscara. Depilação só para mulheres. Estacionamento na rua."
          className="premium-input mt-2 min-h-[6rem] w-full py-2 font-normal"
        />
      </label>
      <label className="mt-4 block text-sm font-semibold text-white">
        Horários que ela oferece
        <input
          value={horarios}
          onChange={(evento) => setHorarios(evento.target.value)}
          placeholder="09:00, 11:00, 14:00, 16:00, 18:00"
          className="premium-input mt-2 w-full font-normal"
        />
        <span className="mt-1 block text-xs font-normal text-slate-400">
          Ela só oferece estes horários, e só quando estão livres na agenda (respeitando duração, almoço e fechamento). Se
          nenhum estiver livre, oferece um encaixe. Em branco = qualquer horário livre.
        </span>
      </label>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => salvar()}
          disabled={pendente}
          className="h-10 rounded-2xl bg-violet-600 px-4 text-sm font-semibold text-white disabled:opacity-60"
        >
          Salvar
        </button>
        <button
          type="button"
          onClick={liberar}
          disabled={pendente}
          className="h-10 rounded-2xl border border-white/15 px-4 text-sm font-semibold text-slate-200 disabled:opacity-60"
        >
          Voltar a responder todas
        </button>
        {salvo ? <span className="text-xs font-semibold text-emerald-300">Salvo.</span> : null}
        {aviso ? <span className="text-xs font-semibold text-emerald-300">{aviso}</span> : null}
        {erro ? <span className="text-xs font-semibold text-rose-300">{erro}</span> : null}
      </div>
    </section>
  );
}
