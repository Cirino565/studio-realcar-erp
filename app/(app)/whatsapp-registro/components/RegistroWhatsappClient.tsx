"use client";

import { useState } from "react";
import { Bell, CheckCircle2, MessageCircle, Smartphone } from "lucide-react";

import { enviarTesteAniversarioAgora, testarAvisoTodosAparelhos } from "@/actions/whatsapp-registro.actions";

type Props = {
  ligados: Array<{ nome: string; modo: "ligado" | "teste" | "desligado" }>;
  aparelhos: Array<{ id: number; nome: string; aparelho: string | null; atualizado: string }>;
  eventos: Array<{ id: number; tipo: string; telefone: string; acao: string; quando: string }>;
};

function dataHora(valor: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Sao_Paulo",
  }).format(new Date(valor));
}

const CORES_MODO = {
  ligado: "border-emerald-200 bg-emerald-50 text-emerald-800",
  teste: "border-amber-200 bg-amber-50 text-amber-800",
  desligado: "border-slate-200 bg-slate-50 text-slate-500",
};

export default function RegistroWhatsappClient({ ligados, aparelhos, eventos }: Props) {
  const [testando, setTestando] = useState(false);
  const [resultado, setResultado] = useState<string | null>(null);

  const [enviandoAniv, setEnviandoAniv] = useState(false);
  const [resultadoAniv, setResultadoAniv] = useState<string | null>(null);

  async function testarAniversario() {
    setEnviandoAniv(true);
    setResultadoAniv(null);
    try {
      const resposta = await enviarTesteAniversarioAgora();
      setResultadoAniv(resposta.mensagem);
    } catch {
      setResultadoAniv("Não foi possível mandar o teste agora.");
    } finally {
      setEnviandoAniv(false);
    }
  }

  async function testar() {
    setTestando(true);
    setResultado(null);
    try {
      const { enviados } = await testarAvisoTodosAparelhos();
      setResultado(
        enviados > 0
          ? `Aviso enviado para ${enviados} ${enviados === 1 ? "aparelho" : "aparelhos"}. Confira se chegou em cada celular.`
          : "Nenhum aparelho com avisos ativados. Ative pelo sininho no topo do CRM, em cada celular.",
      );
    } catch {
      setResultado("Não foi possível mandar o teste agora.");
    } finally {
      setTestando(false);
    }
  }

  return (
    <div className="app-mobile-safe space-y-4 pb-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:rounded-3xl sm:p-6">
        <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">WhatsApp · registro</h1>
        <p className="mt-1 text-sm text-slate-600">
          O que está ligado, quais celulares recebem os avisos do CRM e o que chegou do WhatsApp.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {ligados.map((item) => (
            <span key={item.nome} className={`rounded-full border px-3 py-1 text-xs font-bold ${CORES_MODO[item.modo]}`}>
              {item.nome}: {item.modo}
            </span>
          ))}
        </div>
        <button
          type="button"
          onClick={testarAniversario}
          disabled={enviandoAniv}
          className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60"
        >
          <MessageCircle className="size-4" />
          {enviandoAniv ? "Enviando..." : "Mandar teste do aniversário agora"}
        </button>
        {resultadoAniv ? (
          <p className="mt-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800">
            {resultadoAniv}
          </p>
        ) : null}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:rounded-3xl sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Bell className="size-5 text-violet-600" />
              Celulares que recebem os avisos
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Para um celular entrar aqui: abra o CRM nele e toque no sininho no topo da tela.
            </p>
          </div>
          <button
            type="button"
            onClick={testar}
            disabled={testando}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-violet-600 px-3 py-2 text-xs font-bold text-white hover:bg-violet-700 disabled:opacity-60"
          >
            <Bell className="size-4" />
            {testando ? "Enviando..." : "Testar aviso no celular"}
          </button>
        </div>
        {resultado ? (
          <p className="mt-3 rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 text-sm font-semibold text-violet-800">
            {resultado}
          </p>
        ) : null}
        {aparelhos.length === 0 ? (
          <p className="mt-3 text-sm font-semibold text-rose-700">Nenhum celular recebe os avisos ainda.</p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-100">
            {aparelhos.map((item) => (
              <li key={item.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <Smartphone className="size-4 shrink-0 text-slate-400" />
                <span className="min-w-0 flex-1">
                  <span className="font-semibold text-slate-900">{item.nome}</span>
                  {item.aparelho ? <span className="block truncate text-xs text-slate-500">{item.aparelho}</span> : null}
                </span>
                <span className="shrink-0 text-[11px] text-slate-400">desde {dataHora(item.atualizado)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:rounded-3xl sm:p-6">
        <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
          <MessageCircle className="size-5 text-emerald-600" />
          Últimos registros do WhatsApp
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          Toques nos botões, testes e mensagens que não saíram (os 30 mais recentes).
        </p>
        {eventos.length === 0 ? (
          <p className="mt-3 flex items-center gap-2 text-sm text-slate-500">
            <CheckCircle2 className="size-4" /> Nada registrado ainda.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-100">
            {eventos.map((evento) => (
              <li key={evento.id} className="px-3 py-2 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="font-semibold text-slate-900">{evento.tipo}</span>
                  <span className="text-[11px] text-slate-400">
                    {dataHora(evento.quando)}
                    {evento.telefone ? ` · ${evento.telefone}` : ""}
                  </span>
                </div>
                {evento.acao ? <p className="mt-0.5 break-words text-xs text-slate-600">{evento.acao}</p> : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
