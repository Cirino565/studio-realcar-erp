import { enviarAniversariosPendentes } from "@/lib/aniversario-automatico";
import { enviarConfirmacoesPendentes } from "@/lib/confirmacao-automatica";
import { modoAniversarioAutomatico, modoConfirmacaoAutomatica } from "@/lib/whatsapp-api";

// Relogio do servidor: a cada 15 minutos ve se ha confirmacao ou aniversario
// para mandar. Leve: o que estiver desligado nem consulta o banco.
const INTERVALO_MS = 15 * 60 * 1000;

declare global {
  var __agendadorWhatsapp: boolean | undefined;
}

export function iniciarAgendadorWhatsapp() {
  if (globalThis.__agendadorWhatsapp) return;
  globalThis.__agendadorWhatsapp = true;

  let rodando = false;
  async function rodada() {
    const confirmacaoLigada = modoConfirmacaoAutomatica() !== "desligado";
    const aniversarioLigado = modoAniversarioAutomatico() !== "desligado";
    if (rodando || (!confirmacaoLigada && !aniversarioLigado)) return;
    rodando = true;
    try {
      if (confirmacaoLigada) {
        try {
          const resultado = await enviarConfirmacoesPendentes();
          if (resultado.enviados > 0) {
            console.log(`[whatsapp] confirmações enviadas: ${resultado.enviados} (${resultado.motivo})`);
          }
        } catch (erro) {
          console.error("[whatsapp] erro na rodada de confirmações", erro);
        }
      }
      if (aniversarioLigado) {
        try {
          const resultado = await enviarAniversariosPendentes();
          if (resultado.enviados > 0) {
            console.log(`[whatsapp] aniversários enviados: ${resultado.enviados} (${resultado.motivo})`);
          }
        } catch (erro) {
          console.error("[whatsapp] erro na rodada de aniversários", erro);
        }
      }
    } finally {
      rodando = false;
    }
  }

  setTimeout(rodada, 60 * 1000);
  setInterval(rodada, INTERVALO_MS);
}
