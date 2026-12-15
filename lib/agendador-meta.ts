import { aplicarGastoMeta, buscaMetaConfigurada, sincronizarGastoMeta } from "@/lib/gasto-meta-ads";

// Busca o gasto da Meta uma vez por dia (depois das 6h). Confere de hora em
// hora se ja buscou; sem a chave no Railway nem consulta o banco.
const INTERVALO_MS = 60 * 60 * 1000;

declare global {
  var __agendadorMeta: boolean | undefined;
}

export function iniciarAgendadorMeta() {
  if (globalThis.__agendadorMeta) return;
  globalThis.__agendadorMeta = true;

  let rodando = false;
  let aplicouNaSubida = false;
  async function rodada() {
    if (rodando || !buscaMetaConfigurada()) return;
    rodando = true;
    try {
      // Ao subir: refaz os lancamentos ja guardados (ex.: imposto da Meta
      // mudou), sem duplicar e sem consultar a Meta.
      if (!aplicouNaSubida) {
        aplicouNaSubida = true;
        const ajuste = await aplicarGastoMeta().catch(() => null);
        if (ajuste && (ajuste.criados || ajuste.atualizados || ajuste.removidos)) {
          console.log(
            `[meta-ads] lançamentos revistos: ${ajuste.criados} novo(s), ${ajuste.atualizados} atualizado(s), ${ajuste.removidos} removido(s)`,
          );
        }
      }
      const resultado = await sincronizarGastoMeta();
      if (resultado.rodou) {
        if (resultado.ok) {
          console.log(
            `[meta-ads] gasto buscado: ${resultado.dias} dia(s); lançamentos ${resultado.lancamentos.criados} novo(s), ${resultado.lancamentos.atualizados} atualizado(s)`,
          );
        } else {
          console.error(`[meta-ads] falha: ${resultado.erro}`);
        }
      }
    } catch (erro) {
      console.error("[meta-ads] erro na rodada", erro);
    } finally {
      rodando = false;
    }
  }

  setTimeout(rodada, 2 * 60 * 1000);
  setInterval(rodada, INTERVALO_MS);
}
