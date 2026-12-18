"use client";

import { useEffect, useRef, useState } from "react";

import { buscarClientesAgenda, type ClienteDaAgenda } from "@/actions/clientes-agenda.actions";

function semAcento(valor: string) {
  return valor.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
}

/**
 * Busca a cliente no servidor enquanto a pessoa digita (espera ela parar
 * 0,2 s). A Agenda nao carrega mais a lista inteira de clientes ao abrir.
 */
export function useBuscaClientes(busca: string, minimoDigitos = 2) {
  const [resultados, setResultados] = useState<ClienteDaAgenda[]>([]);
  const [carregando, setCarregando] = useState(false);
  const versao = useRef(0);

  const texto = semAcento(busca);
  const digitos = busca.replace(/\D/g, "");
  const valida = texto.length >= 2 || digitos.length >= Math.max(2, minimoDigitos);

  useEffect(() => {
    const atual = ++versao.current;
    if (!valida) {
      setResultados([]);
      setCarregando(false);
      return;
    }
    setCarregando(true);
    const timer = window.setTimeout(async () => {
      try {
        const lista = await buscarClientesAgenda(busca, minimoDigitos);
        if (atual === versao.current) setResultados(lista);
      } catch {
        if (atual === versao.current) setResultados([]);
      } finally {
        if (atual === versao.current) setCarregando(false);
      }
    }, 200);
    return () => window.clearTimeout(timer);
  }, [busca, valida, minimoDigitos]);

  return { resultados, carregando, valida };
}
