import { prisma } from "@/lib/prisma";
import { PREFIXO_SAUDADE } from "@/lib/saudade-automatica";
import { chaveTelefone } from "@/lib/telefone-chave";

/**
 * "Resultado do Saudade de voce" (Painel do Dono).
 *
 * Para cada mensagem automatica que saiu, olha os 15 dias seguintes:
 *  - respondeu: a cliente mandou qualquer coisa no WhatsApp (texto ou botao);
 *  - marcou e concluiu: horario MARCADO nesses 15 dias e ja atendido;
 *  - valor: o que esses atendimentos renderam (vendas; sem venda, o valor do horario).
 * Separa 1a e 2a mensagem (2a = outra Saudade para a mesma cliente nos 75
 * dias anteriores). Poucas consultas, so ao abrir o Painel.
 */

const UM_DIA_MS = 24 * 60 * 60 * 1000;
const JANELA_RESULTADO_DIAS = 15;
const JANELA_CICLO_DIAS = 75;

export type ResultadoTentativa = {
  mensagens: number;
  pessoas: number;
  responderam: number;
  marcaramEConcluiram: number;
  valor: number;
  // Mensagens com menos de 15 dias: o resultado ainda pode mudar.
  aindaEmAberto: number;
};

export type ResultadoSaudade = {
  primeiroEnvio: string | null;
  primeira: ResultadoTentativa;
  segunda: ResultadoTentativa;
};

type Envio = { clienteId: number; em: Date; chave: string };
type Resposta = { chave: string; em: Date };
type Atendimento = { clienteId: number; marcadoEm: Date; valor: number };

const vazio = (): ResultadoTentativa => ({
  mensagens: 0,
  pessoas: 0,
  responderam: 0,
  marcaramEConcluiram: 0,
  valor: 0,
  aindaEmAberto: 0,
});

export function calcularResultadoSaudade(
  envios: Envio[],
  respostas: Resposta[],
  atendimentos: Atendimento[],
  agora: Date = new Date(),
): ResultadoSaudade {
  const ordenados = [...envios].sort((a, b) => a.em.getTime() - b.em.getTime());
  const resultado: ResultadoSaudade = {
    primeiroEnvio: ordenados[0]?.em.toISOString() ?? null,
    primeira: vazio(),
    segunda: vazio(),
  };
  const pessoas = { primeira: new Set<number>(), segunda: new Set<number>() };
  const responderam = { primeira: new Set<number>(), segunda: new Set<number>() };
  const marcaram = { primeira: new Set<number>(), segunda: new Set<number>() };
  const atendimentosContados = new Set<Atendimento>();
  const ultimoEnvio = new Map<number, Date>();

  for (const envio of ordenados) {
    const anterior = ultimoEnvio.get(envio.clienteId);
    ultimoEnvio.set(envio.clienteId, envio.em);
    const qual =
      anterior && envio.em.getTime() - anterior.getTime() <= JANELA_CICLO_DIAS * UM_DIA_MS ? "segunda" : "primeira";
    const grupo = resultado[qual];
    const ate = envio.em.getTime() + JANELA_RESULTADO_DIAS * UM_DIA_MS;
    grupo.mensagens += 1;
    pessoas[qual].add(envio.clienteId);
    if (ate > agora.getTime()) grupo.aindaEmAberto += 1;

    const respondeu = Boolean(envio.chave) && respostas.some(
      (resposta) => resposta.chave === envio.chave && resposta.em > envio.em && resposta.em.getTime() <= ate,
    );
    if (respondeu) responderam[qual].add(envio.clienteId);

    for (const atendimento of atendimentos) {
      if (atendimento.clienteId !== envio.clienteId || atendimentosContados.has(atendimento)) continue;
      if (atendimento.marcadoEm > envio.em && atendimento.marcadoEm.getTime() <= ate) {
        atendimentosContados.add(atendimento);
        marcaram[qual].add(envio.clienteId);
        grupo.valor += atendimento.valor;
      }
    }
  }

  for (const qual of ["primeira", "segunda"] as const) {
    resultado[qual].pessoas = pessoas[qual].size;
    resultado[qual].responderam = responderam[qual].size;
    resultado[qual].marcaramEConcluiram = marcaram[qual].size;
    resultado[qual].valor = Math.round(resultado[qual].valor * 100) / 100;
  }
  return resultado;
}

export async function obterResultadoSaudade(agora: Date = new Date()): Promise<ResultadoSaudade | null> {
  try {
    const registros = await prisma.comunicacaoRegistro.findMany({
      where: { categoria: "Reativação", mensagem: { startsWith: PREFIXO_SAUDADE }, clienteId: { not: null } },
      select: { clienteId: true, createdAt: true, telefone: true },
      orderBy: { createdAt: "asc" },
    });
    if (registros.length === 0) return null;

    const desde = registros[0].createdAt;
    const clienteIds = Array.from(new Set(registros.map((item) => item.clienteId as number)));
    const [eventos, agendamentos] = await Promise.all([
      prisma.whatsappEvento.findMany({
        where: { createdAt: { gt: desde }, tipo: { contains: "received" }, telefone: { not: null } },
        select: { telefone: true, createdAt: true },
      }),
      prisma.agendamento.findMany({
        where: { clienteId: { in: clienteIds }, createdAt: { gt: desde }, status: "Atendido" },
        select: {
          clienteId: true,
          createdAt: true,
          valor: true,
          vendas: { select: { valorTotal: true, statusPagamento: true } },
        },
      }),
    ]);

    return calcularResultadoSaudade(
      registros.map((item) => ({ clienteId: item.clienteId as number, em: item.createdAt, chave: chaveTelefone(item.telefone) })),
      eventos.map((item) => ({ chave: chaveTelefone(item.telefone), em: item.createdAt })),
      agendamentos.map((item) => {
        const vendas = item.vendas.filter((venda) => venda.statusPagamento !== "Cancelado");
        return {
          clienteId: item.clienteId,
          marcadoEm: item.createdAt,
          valor: vendas.length ? vendas.reduce((soma, venda) => soma + venda.valorTotal, 0) : item.valor,
        };
      }),
      agora,
    );
  } catch (erro) {
    console.error("[resultado-saudade]", erro);
    return null;
  }
}
