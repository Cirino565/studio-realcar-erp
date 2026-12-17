"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

type Props = {
  open: boolean;
  clienteId: number;
  clienteNome: string;
  procedimento: string;
  onClose: () => void;
};

/**
 * Abre a anamnese do atendimento em tela cheia (pagina propria, com Voltar no
 * topo). Antes abria dentro de uma janela com iframe, e no iPhone o toque
 * travava (assinatura, Limpar e Voltar paravam de responder).
 */
export default function AnamneseAtendimentoModal({ open, clienteId, procedimento, onClose }: Props) {
  const router = useRouter();

  useEffect(() => {
    if (!open) return;
    const params = new URLSearchParams({ procedimento });
    onClose();
    router.push(`/anamnese-atendimento/${clienteId}?${params.toString()}`);
  }, [open, clienteId, procedimento, onClose, router]);

  return null;
}
