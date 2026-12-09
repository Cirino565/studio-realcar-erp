"use client";

import { AlertTriangle, Link2, RefreshCw } from "lucide-react";
import { useState, useTransition } from "react";

import { buscarGastoMetaAgora, ligarCampanhaMeta } from "@/actions/gasto-meta.actions";
import type { AvisoMeta } from "@/lib/gasto-meta-ads";

function moeda(valor: number) {
  return valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export default function AvisoMetaAds({ aviso }: { aviso: AvisoMeta | null }) {
  const [pendente, iniciar] = useTransition();
  const [mensagem, setMensagem] = useState<string | null>(null);
  const [escolhas, setEscolhas] = useState<Record<string, string>>({});

  if (!aviso) return null;
  const { problema, semLigacao, campanhas } = aviso;

  function buscarAgora() {
    setMensagem(null);
    iniciar(async () => {
      try {
        const resultado = await buscarGastoMetaAgora();
        setMensagem(resultado.mensagem);
      } catch (erro) {
        setMensagem(erro instanceof Error ? erro.message : "Não foi possível buscar agora.");
      }
    });
  }

  function ligar(metaCampanhaId: string) {
    const campanhaId = Number(escolhas[metaCampanhaId]);
    if (!campanhaId) {
      setMensagem("Escolha a campanha do CRM antes de tocar em Ligar.");
      return;
    }
    setMensagem(null);
    iniciar(async () => {
      try {
        const resultado = await ligarCampanhaMeta({ metaCampanhaId, campanhaId });
        setMensagem(`Ligada. ${resultado.criados} dia(s) de gasto lançado(s) na campanha.`);
      } catch (erro) {
        setMensagem(erro instanceof Error ? erro.message : "Não foi possível ligar.");
      }
    });
  }

  return (
    <section className="rounded-3xl border border-amber-200 bg-amber-50 p-4 sm:p-5">
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-700" />
        <div className="min-w-0 flex-1 space-y-3">
          {problema ? (
            <div>
              <h2 className="text-base font-bold text-amber-950">{problema.titulo}</h2>
              <p className="mt-1 break-words text-xs leading-5 text-amber-900">{problema.detalhe}</p>
              <p className="mt-1 text-xs leading-5 text-amber-900">
                O resto do sistema continua funcionando normalmente. Depois de trocar a chave no Railway e clicar em Deploy,
                toque em &quot;Buscar agora&quot;.
              </p>
              <button
                type="button"
                onClick={buscarAgora}
                disabled={pendente}
                className="mt-2 inline-flex min-h-10 items-center gap-2 rounded-xl bg-amber-600 px-4 text-sm font-bold text-white hover:bg-amber-700 disabled:opacity-60"
              >
                <RefreshCw className={`size-4 ${pendente ? "animate-spin" : ""}`} />
                {pendente ? "Buscando..." : "Buscar agora"}
              </button>
            </div>
          ) : null}

          {semLigacao.length > 0 ? (
            <div>
              <h2 className="text-base font-bold text-amber-950">
                {semLigacao.length === 1
                  ? "1 campanha da Meta sem campanha no CRM"
                  : `${semLigacao.length} campanhas da Meta sem campanha no CRM`}
              </h2>
              <p className="mt-1 text-xs leading-5 text-amber-900">
                O gasto delas ainda não foi lançado. Escolha a campanha certa do CRM e toque em Ligar.
              </p>
              <ul className="mt-2 divide-y divide-amber-100 rounded-2xl border border-amber-100 bg-white">
                {semLigacao.map((item) => (
                  <li key={item.metaCampanhaId} className="grid gap-2 px-3 py-3 sm:grid-cols-[1fr_auto] sm:items-center">
                    <div className="min-w-0">
                      <p className="break-words text-sm font-semibold text-slate-900">{item.nome}</p>
                      <p className="text-xs text-slate-500">Gasto desde 01/12: {moeda(item.total)}</p>
                    </div>
                    <div className="flex min-w-0 gap-2">
                      <select
                        value={escolhas[item.metaCampanhaId] ?? ""}
                        onChange={(evento) =>
                          setEscolhas((atual) => ({ ...atual, [item.metaCampanhaId]: evento.target.value }))
                        }
                        className="h-10 min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-2 text-sm text-slate-800 sm:w-56"
                      >
                        <option value="">Campanha do CRM...</option>
                        {campanhas.map((campanha) => (
                          <option key={campanha.id} value={campanha.id}>
                            {campanha.nome}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => ligar(item.metaCampanhaId)}
                        disabled={pendente}
                        className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-violet-600 px-3 text-sm font-bold text-white hover:bg-violet-700 disabled:opacity-60"
                      >
                        <Link2 className="size-4" />
                        Ligar
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {mensagem ? <p className="text-xs font-semibold text-amber-900">{mensagem}</p> : null}
        </div>
      </div>
    </section>
  );
}
