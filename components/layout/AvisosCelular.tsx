"use client";

import { useEffect, useRef, useState } from "react";
import { Bell, BellRing } from "lucide-react";

import {
  obterChavePublicaPush,
  removerInscricaoPush,
  salvarInscricaoPush,
  testarAvisoPush,
} from "@/actions/push.actions";

type Estado = "carregando" | "sem-suporte" | "iphone-fora-do-app" | "bloqueado" | "desativado" | "ativado";

function chaveParaBytes(base64: string) {
  const preenchido = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const texto = window.atob(preenchido);
  const bytes = new Uint8Array(texto.length);
  for (let i = 0; i < texto.length; i += 1) bytes[i] = texto.charCodeAt(i);
  return bytes;
}

function ehIphone() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

function abertoComoApp() {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function nomeAparelho() {
  const ua = navigator.userAgent;
  if (/iphone/i.test(ua)) return "iPhone";
  if (/ipad/i.test(ua)) return "iPad";
  if (/android/i.test(ua)) return "Android";
  if (/windows/i.test(ua)) return "Computador (Windows)";
  if (/mac/i.test(ua)) return "Mac";
  return "Aparelho";
}

async function salvar(inscricao: PushSubscription) {
  const json = inscricao.toJSON();
  await salvarInscricaoPush({
    endpoint: inscricao.endpoint,
    p256dh: json.keys?.p256dh ?? "",
    auth: json.keys?.auth ?? "",
    aparelho: nomeAparelho(),
  });
}

/**
 * Sininho do topo: ativa os avisos no celular deste aparelho (agendamento
 * novo marcado por outra pessoa). Leve: so registra o service worker quando
 * a pessoa ativa.
 */
export default function AvisosCelular() {
  const [aberto, setAberto] = useState(false);
  const [estado, setEstado] = useState<Estado>("carregando");
  const [ocupado, setOcupado] = useState(false);
  const [mensagem, setMensagem] = useState("");
  const painel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelado = false;
    async function verificar() {
      const suporta = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
      if (!suporta) {
        if (!cancelado) setEstado(ehIphone() && !abertoComoApp() ? "iphone-fora-do-app" : "sem-suporte");
        return;
      }
      if (Notification.permission === "denied") {
        if (!cancelado) setEstado("bloqueado");
        return;
      }
      const registro = await navigator.serviceWorker.getRegistration("/sw.js").catch(() => undefined);
      const inscricao = await registro?.pushManager.getSubscription().catch(() => null);
      if (inscricao && Notification.permission === "granted") {
        // Garante que o servidor conhece este aparelho (e quem esta usando).
        void salvar(inscricao).catch(() => undefined);
        if (!cancelado) setEstado("ativado");
      } else if (!cancelado) {
        setEstado("desativado");
      }
    }
    void verificar();
    return () => {
      cancelado = true;
    };
  }, []);

  useEffect(() => {
    if (!aberto) return;
    function fora(evento: MouseEvent) {
      if (painel.current && !painel.current.contains(evento.target as Node)) setAberto(false);
    }
    document.addEventListener("mousedown", fora);
    return () => document.removeEventListener("mousedown", fora);
  }, [aberto]);

  async function ativar() {
    setOcupado(true);
    setMensagem("");
    try {
      const permissao = await Notification.requestPermission();
      if (permissao !== "granted") {
        setEstado(permissao === "denied" ? "bloqueado" : "desativado");
        return;
      }
      const registro = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const chave = await obterChavePublicaPush();
      const inscricao =
        (await registro.pushManager.getSubscription()) ||
        (await registro.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: chaveParaBytes(chave),
        }));
      await salvar(inscricao);
      setEstado("ativado");
      const teste = await testarAvisoPush(inscricao.endpoint);
      setMensagem(teste.ok ? "Pronto! Mandamos um aviso de teste." : "Ativado. O teste não chegou; tente \"Mandar teste\".");
    } catch {
      setMensagem("Não foi possível ativar neste aparelho. Tente de novo.");
    } finally {
      setOcupado(false);
    }
  }

  async function testar() {
    setOcupado(true);
    try {
      const registro = await navigator.serviceWorker.getRegistration("/sw.js");
      const inscricao = await registro?.pushManager.getSubscription();
      if (!inscricao) {
        setEstado("desativado");
        return;
      }
      const resposta = await testarAvisoPush(inscricao.endpoint);
      setMensagem(resposta.ok ? "Aviso de teste enviado." : "O teste não chegou. Desative e ative de novo.");
    } finally {
      setOcupado(false);
    }
  }

  async function desativar() {
    setOcupado(true);
    try {
      const registro = await navigator.serviceWorker.getRegistration("/sw.js");
      const inscricao = await registro?.pushManager.getSubscription();
      if (inscricao) {
        await removerInscricaoPush(inscricao.endpoint);
        await inscricao.unsubscribe().catch(() => undefined);
      }
      setEstado("desativado");
      setMensagem("Avisos desligados neste aparelho.");
    } finally {
      setOcupado(false);
    }
  }

  const botao = "min-h-10 w-full rounded-xl px-3 text-sm font-bold transition disabled:opacity-50";

  return (
    <div ref={painel} className="relative">
      <button
        type="button"
        aria-label="Avisos no celular"
        aria-expanded={aberto}
        onClick={() => setAberto((atual) => !atual)}
        className="app-header-action relative flex size-9 items-center justify-center rounded-xl border transition"
      >
        {estado === "ativado" ? <BellRing className="size-4" /> : <Bell className="size-4" />}
        {estado === "ativado" ? (
          <span className="absolute right-1.5 top-1.5 size-2 rounded-full bg-emerald-500" />
        ) : null}
      </button>

      {aberto ? (
        <div className="absolute right-0 top-11 z-50 w-[min(20rem,calc(100vw-1.5rem))] rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-xl">
          <p className="text-sm font-bold text-slate-900">Avisos no celular</p>
          <p className="mt-1 text-xs leading-5 text-slate-500">
            Quando outra pessoa marcar um agendamento, este aparelho recebe um aviso (com destaque para
            cliente nova).
          </p>

          <div className="mt-3 space-y-2">
            {estado === "carregando" ? <p className="text-xs text-slate-500">Verificando…</p> : null}

            {estado === "ativado" ? (
              <>
                <p className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700">
                  ✓ Avisos ativados neste aparelho
                </p>
                <button type="button" onClick={testar} disabled={ocupado} className={`${botao} border border-violet-200 bg-violet-50 text-violet-700`}>
                  Mandar teste
                </button>
                <button type="button" onClick={desativar} disabled={ocupado} className={`${botao} text-slate-500 hover:bg-slate-50`}>
                  Desligar avisos aqui
                </button>
              </>
            ) : null}

            {estado === "desativado" ? (
              <button type="button" onClick={ativar} disabled={ocupado} className={`${botao} bg-violet-600 text-white hover:bg-violet-700`}>
                {ocupado ? "Ativando…" : "Ativar avisos neste aparelho"}
              </button>
            ) : null}

            {estado === "bloqueado" ? (
              <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800">
                Os avisos foram bloqueados neste aparelho. Libere nas configurações do celular
                (Notificações → Studio Realçar) e abra o sistema de novo.
              </p>
            ) : null}

            {estado === "iphone-fora-do-app" ? (
              <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800">
                No iPhone, os avisos só funcionam abrindo pelo ícone da tela inicial. Se o ícone foi
                criado antes desta atualização, apague-o e adicione de novo: no Safari, toque em
                Compartilhar → &quot;Adicionar à Tela de Início&quot;.
              </p>
            ) : null}

            {estado === "sem-suporte" ? (
              <p className="rounded-xl bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-600">
                Este navegador não aceita avisos. No celular, use o ícone do sistema na tela inicial.
              </p>
            ) : null}

            {mensagem ? <p className="text-xs font-semibold text-slate-600">{mensagem}</p> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
