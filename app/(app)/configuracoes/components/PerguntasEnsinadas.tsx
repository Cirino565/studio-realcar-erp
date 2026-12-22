"use client";

import { GraduationCap, Loader2, Pencil, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { salvarPerguntasEnsinadas } from "@/actions/atendimento-ia.actions";

export type PerguntaEnsinada = { p: string; r: string };

const MAXIMO = 200;

/**
 * Configuracoes > Mensagens: a equipe ensina a atendente virtual.
 * Cada pergunta e resposta vale na hora (sem atualizacao) e tem prioridade
 * sobre a base que ja existia.
 */
export default function PerguntasEnsinadas({ iniciais }: { iniciais: PerguntaEnsinada[] }) {
  const router = useRouter();
  const [pendente, iniciar] = useTransition();
  const [lista, setLista] = useState<PerguntaEnsinada[]>(iniciais);
  const [pergunta, setPergunta] = useState("");
  const [resposta, setResposta] = useState("");
  const [editando, setEditando] = useState<number | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  function gravar(nova: PerguntaEnsinada[], mensagem: string, depois?: () => void) {
    setErro(null);
    setAviso(null);
    iniciar(async () => {
      try {
        await salvarPerguntasEnsinadas(nova);
        setLista(nova);
        depois?.();
        setAviso(mensagem);
        router.refresh();
      } catch (falha) {
        setErro(falha instanceof Error ? falha.message : "Não foi possível salvar.");
      }
    });
  }

  function salvarFormulario() {
    const item = { p: pergunta.trim(), r: resposta.trim() };
    if (!item.p || !item.r) {
      setErro("Escreva a pergunta e a resposta.");
      return;
    }
    const nova =
      editando === null ? [item, ...lista] : lista.map((atual, indice) => (indice === editando ? item : atual));
    gravar(nova, editando === null ? "Ela já aprendeu." : "Resposta atualizada.", () => {
      setPergunta("");
      setResposta("");
      setEditando(null);
    });
  }

  function editar(indice: number) {
    setEditando(indice);
    setPergunta(lista[indice].p);
    setResposta(lista[indice].r);
    setAviso(null);
    setErro(null);
  }

  function apagar(indice: number) {
    if (!window.confirm(`Apagar "${lista[indice].p}"?`)) return;
    gravar(
      lista.filter((_, posicao) => posicao !== indice),
      "Apagada.",
      () => {
        if (editando === indice) {
          setEditando(null);
          setPergunta("");
          setResposta("");
        }
      },
    );
  }

  return (
    <div className="mt-6 rounded-2xl border border-violet-300/20 bg-violet-400/[0.05] p-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
        <GraduationCap className="size-4 text-violet-300" />
        Ensinar a atendente
      </h3>
      <p className="mt-1 text-xs leading-5 text-slate-400">
        Escreva a pergunta como a cliente faria e a resposta certa. Ela passa a usar na hora, e o que vocês ensinam
        aqui vale mais que o que ela já sabia. Não coloque preços: eles vêm da tabela de serviços.
      </p>

      <label className="mt-3 block text-xs font-semibold text-slate-300">
        Pergunta da cliente
        <input
          value={pergunta}
          onChange={(evento) => setPergunta(evento.target.value)}
          maxLength={300}
          placeholder="Ex.: Pode fazer depilação a laser menstruada?"
          className="premium-input mt-1 w-full font-normal"
        />
      </label>
      <label className="mt-3 block text-xs font-semibold text-slate-300">
        Resposta certa
        <textarea
          value={resposta}
          onChange={(evento) => setResposta(evento.target.value)}
          maxLength={1500}
          rows={3}
          placeholder="Ex.: Pode sim! Só evite os dias de mais sensibilidade..."
          className="premium-input mt-1 w-full py-2 font-normal leading-6"
        />
      </label>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={salvarFormulario}
          disabled={pendente || (editando === null && lista.length >= MAXIMO)}
          className="flex h-10 items-center gap-2 rounded-2xl bg-violet-600 px-4 text-sm font-semibold text-white disabled:opacity-60"
        >
          {pendente ? <Loader2 className="size-4 animate-spin" /> : null}
          {editando === null ? "Ensinar" : "Salvar alteração"}
        </button>
        {editando !== null ? (
          <button
            type="button"
            onClick={() => {
              setEditando(null);
              setPergunta("");
              setResposta("");
            }}
            className="h-10 rounded-2xl border border-white/15 px-4 text-sm font-semibold text-slate-200"
          >
            Cancelar
          </button>
        ) : null}
        {aviso ? <span className="text-xs font-semibold text-emerald-300">{aviso}</span> : null}
        {erro ? <span className="text-xs font-semibold text-rose-300">{erro}</span> : null}
      </div>

      {lista.length ? (
        <div className="mt-4 space-y-2">
          <p className="text-xs font-semibold text-slate-400">
            Já ensinadas ({lista.length}
            {lista.length >= MAXIMO ? `, máximo de ${MAXIMO}` : ""})
          </p>
          {lista.map((item, indice) => (
            <div
              key={`${indice}-${item.p}`}
              className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-3 text-sm"
            >
              <div className="flex items-start justify-between gap-2">
                <p className="font-semibold text-white">{item.p}</p>
                <div className="flex shrink-0 gap-1">
                  <button
                    type="button"
                    onClick={() => editar(indice)}
                    disabled={pendente}
                    aria-label="Editar"
                    className="rounded-xl p-2 text-slate-300 hover:bg-white/10"
                  >
                    <Pencil className="size-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => apagar(indice)}
                    disabled={pendente}
                    aria-label="Apagar"
                    className="rounded-xl p-2 text-rose-300 hover:bg-white/10"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
              </div>
              <p className="mt-1 whitespace-pre-line text-xs leading-5 text-slate-400">{item.r}</p>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
