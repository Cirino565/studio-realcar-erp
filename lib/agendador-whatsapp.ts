import { enviarAniversariosPendentes } from "@/lib/aniversario-automatico";
import { enviarAvaliacoesPendentes } from "@/lib/avaliacao-automatica";
import { enviarConfirmacoesPendentes } from "@/lib/confirmacao-automatica";
import { enviarLembretesDeConfirmacao } from "@/lib/confirmacao-lembrete";
import { enviarLembretesPacotePendentes } from "@/lib/pacote-lembrete";
import { enviarPreReservasPendentes } from "@/lib/pre-reserva-automatica";
import { enviarLembretesRemarcar } from "@/lib/remarcar-automatico";
import { enviarResumoDasConfirmacoes } from "@/lib/resumo-confirmacoes";
import { enviarResumoSemanalAnuncios } from "@/lib/resumo-anuncios";
import { enviarSaudadesPendentes } from "@/lib/saudade-automatica";
import { enviarUltimasChamadasLead } from "@/lib/ultima-chamada-lead";
import {
  modoAniversarioAutomatico,
  modoAvaliacao,
  modoConfirmacaoAutomatica,
  modoLembreteConfirmacao,
  modoLembreteRemarcar,
  modoLembretePacote,
  modoPreReserva,
  modoSaudade,
  modoUltimaChamadaLead,
} from "@/lib/whatsapp-api";

// Relogio do servidor: a cada 15 minutos ve se ha confirmacao, aniversario ou
// lembrete de pacote e pedido de avaliacao para mandar (nessa ordem: o aniversario do dia ganha do
// lembrete, por causa da trava de 15 dias). Depois das 17h, uma vez por dia,
// manda o aviso de quem ainda nao confirmou amanha. Leve: o que estiver desligado nem consulta o banco.
const INTERVALO_MS = 15 * 60 * 1000;

declare global {
  var __agendadorWhatsapp: boolean | undefined;
}

export function iniciarAgendadorWhatsapp() {
  if (globalThis.__agendadorWhatsapp) return;
  globalThis.__agendadorWhatsapp = true;

  let rodando = false;
  let resumoAnunciosRodando = false;
  async function rodada() {
    // Segunda 9h: resumo dos anuncios no WhatsApp do dono (independe dos
    // interruptores das mensagens para clientes; so consulta o banco na segunda).
    if (!resumoAnunciosRodando) {
      resumoAnunciosRodando = true;
      enviarResumoSemanalAnuncios()
        .then((resultado) => {
          if (resultado.motivo !== "não é segunda" && resultado.motivo !== "fora do horário" && resultado.motivo !== "já enviado hoje") {
            console.log(`[anuncios] resumo da semana: ${resultado.enviado ? "enviado" : "não saiu"} (${resultado.motivo})`);
          }
        })
        .catch((erro) => console.error("[anuncios] erro no resumo da semana", erro))
        .finally(() => {
          resumoAnunciosRodando = false;
        });
    }

    const confirmacaoLigada = modoConfirmacaoAutomatica() !== "desligado";
    const aniversarioLigado = modoAniversarioAutomatico() !== "desligado";
    const pacoteLigado = modoLembretePacote() !== "desligado";
    const avaliacaoLigada = modoAvaliacao() !== "desligado";
    const saudadeLigada = modoSaudade() !== "desligado";
    const preReservaLigada = modoPreReserva() !== "desligado";
    const remarcarLigado = modoLembreteRemarcar() !== "desligado";
    const ultimaChamadaLigada = modoUltimaChamadaLead() !== "desligado";
    if (
      rodando ||
      (!confirmacaoLigada &&
        !aniversarioLigado &&
        !pacoteLigado &&
        !avaliacaoLigada &&
        !saudadeLigada &&
        !preReservaLigada &&
        !remarcarLigado &&
        !ultimaChamadaLigada)
    )
      return;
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
      // Pre-reservas: confirmacao 7 dias antes.
      if (preReservaLigada) {
        try {
          const resultado = await enviarPreReservasPendentes();
          if (resultado.enviados > 0) {
            console.log(`[whatsapp] pré-reservas para confirmar: ${resultado.enviados} (${resultado.motivo})`);
          }
        } catch (erro) {
          console.error("[whatsapp] erro na rodada de pré-reservas", erro);
        }
      }
      // 2a chamada (a tarde) para quem nao respondeu; antes do aviso das 17h.
      if (confirmacaoLigada && modoLembreteConfirmacao() !== "desligado") {
        try {
          const resultado = await enviarLembretesDeConfirmacao();
          if (resultado.enviados > 0) {
            console.log(`[whatsapp] 2ª chamada de confirmação: ${resultado.enviados} (${resultado.motivo})`);
          }
        } catch (erro) {
          console.error("[whatsapp] erro na 2ª chamada de confirmação", erro);
        }
      }
      if (confirmacaoLigada) {
        try {
          await enviarResumoDasConfirmacoes();
        } catch (erro) {
          console.error("[whatsapp] erro no aviso das confirmações", erro);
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
      if (pacoteLigado) {
        try {
          const resultado = await enviarLembretesPacotePendentes();
          if (resultado.enviados > 0) {
            console.log(`[whatsapp] lembretes de pacote enviados: ${resultado.enviados} (${resultado.motivo})`);
          }
        } catch (erro) {
          console.error("[whatsapp] erro na rodada de lembretes de pacote", erro);
        }
      }
      if (avaliacaoLigada) {
        try {
          const resultado = await enviarAvaliacoesPendentes();
          if (resultado.enviados > 0) {
            console.log(`[whatsapp] pedidos de avaliação enviados: ${resultado.enviados} (${resultado.motivo})`);
          }
        } catch (erro) {
          console.error("[whatsapp] erro na rodada de pedidos de avaliação", erro);
        }
      }
      // "Vamos remarcar?" antes do Saudade (a cliente que ficou de remarcar
      // vem primeiro; a trava de 15 dias evita as duas no mesmo periodo).
      if (remarcarLigado) {
        try {
          const resultado = await enviarLembretesRemarcar();
          if (resultado.enviados > 0) {
            console.log(`[whatsapp] lembretes de remarcar enviados: ${resultado.enviados} (${resultado.motivo})`);
          }
        } catch (erro) {
          console.error("[whatsapp] erro na rodada de lembretes de remarcar", erro);
        }
      }
      // Ultima chamada para o lead que foi para Perdido sem responder.
      if (ultimaChamadaLigada) {
        try {
          const resultado = await enviarUltimasChamadasLead();
          if (resultado.enviados > 0) {
            console.log(`[whatsapp] últimas chamadas de lead: ${resultado.enviados} (${resultado.motivo})`);
          }
        } catch (erro) {
          console.error("[whatsapp] erro na rodada de últimas chamadas", erro);
        }
      }
      // Por ultimo: o Saudade respeita a trava de 15 dias, entao quem recebeu
      // aniversario ou lembrete do pacote nesta rodada ja fica de fora.
      if (saudadeLigada) {
        try {
          const resultado = await enviarSaudadesPendentes();
          if (resultado.enviados > 0) {
            console.log(`[whatsapp] Saudade de você enviados: ${resultado.enviados} (${resultado.motivo})`);
          }
        } catch (erro) {
          console.error("[whatsapp] erro na rodada do Saudade de você", erro);
        }
      }
    } finally {
      rodando = false;
    }
  }

  setTimeout(rodada, 60 * 1000);
  setInterval(rodada, INTERVALO_MS);
}
