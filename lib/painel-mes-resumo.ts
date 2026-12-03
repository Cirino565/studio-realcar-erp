// Parte "de conta" do quadro "Como esta o mes" (sem banco de dados): pode ser
// usada na tela sem levar nada pesado junto.
import type { Numero } from "@/lib/painel-dono";

export type ComoEstaOMes = {
  mesLabel: string;
  diasRestantes: number;
  entrou: Numero;
  contasPagas: Numero;
  contasAPagar: Numero;
  atrasadas: number;
  proximaConta: { titulo: string; valor: number; vence: string; atrasada: boolean } | null;
  agenda: Numero;
  aReceber: Numero;
  mediaAtendimento: number | null;
};

const arred = (valor: number) => Math.round(valor * 100) / 100;

/** A conta que o quadro mostra (separada para dar para testar). */
export function resumirMes(mes: ComoEstaOMes) {
  const contasTotal = arred(mes.contasPagas.valor + mes.contasAPagar.valor);
  const entrou = mes.entrou.valor;
  const garantido = arred(mes.agenda.valor + mes.aReceber.valor);
  const falta = arred(Math.max(contasTotal - entrou, 0));
  const sobraAgora = arred(entrou - contasTotal);
  const sobraComAgenda = arred(entrou + garantido - contasTotal);
  const faltaDepoisDaAgenda = arred(Math.max(falta - garantido, 0));
  const clientes =
    faltaDepoisDaAgenda > 0 && mes.mediaAtendimento ? Math.ceil(faltaDepoisDaAgenda / mes.mediaAtendimento) : 0;

  const situacao: "coberto" | "agenda-cobre" | "falta" =
    falta <= 0 ? "coberto" : faltaDepoisDaAgenda <= 0 ? "agenda-cobre" : "falta";

  // Barra: quanto das contas ja esta coberto pelo que entrou e pela agenda.
  const base = contasTotal > 0 ? contasTotal : 1;
  const parteEntrou = Math.min(entrou / base, 1);
  const parteAgenda = Math.min(garantido / base, 1 - parteEntrou);

  return {
    contasTotal,
    garantido,
    falta,
    sobraAgora,
    sobraComAgenda,
    faltaDepoisDaAgenda,
    clientes,
    situacao,
    barra: { entrou: parteEntrou, agenda: Math.max(parteAgenda, 0) },
  };
}
