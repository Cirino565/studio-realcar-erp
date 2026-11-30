import { enviarConfirmacoesPendentes } from "@/lib/confirmacao-automatica";
import { modoConfirmacaoAutomatica } from "@/lib/whatsapp-api";

// Relogio do servidor: a cada 15 minutos ve se ha confirmacao para mandar.
// Leve: quando o WhatsApp automatico esta desligado, nem consulta o banco.
const INTERVALO_MS = 15 * 60 * 1000;

declare global {
  var __agendadorWhatsapp: boolean | undefined;
}

export function iniciarAgendadorWhatsapp() {
  if (globalThis.__agendadorWhatsapp) return;
  globalThis.__agendadorWhatsapp = true;

  let rodando = false;
  async function rodada() {
    if (rodando || modoConfirmacaoAutomatica() === "desligado") return;
    rodando = true;
    try {
      const resultado = await enviarConfirmacoesPendentes();
      if (resultado.enviados > 0) {
        console.log(`[whatsapp] confirmações enviadas: ${resultado.enviados} (${resultado.motivo})`);
      }
    } catch (erro) {
      console.error("[whatsapp] erro na rodada de confirmações", erro);
    } finally {
      rodando = false;
    }
  }

  setTimeout(rodada, 60 * 1000);
  setInterval(rodada, INTERVALO_MS);
}
