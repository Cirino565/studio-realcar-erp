import { prisma } from "@/lib/prisma";
import { agoraSaoPaulo, inicioDia, primeiroNome } from "@/lib/aniversario-automatico";
import { diaSemAtendimento } from "@/lib/janela-confirmacao";
import { registrarReativacaoNoBanco } from "@/lib/reativacao-registro";
import { listarRetornos, SEM_PROCEDIMENTO } from "@/lib/retornos";
import { fraseDaSaudade } from "@/lib/saudade-frase";
import { enviarSaudadeWhatsapp, horaEnvioConfirmacao, modoSaudade } from "@/lib/whatsapp-api";

// "Saudade de voce" sozinho, a partir da lista da pagina Retornos: todo dia de
// atendimento, a partir das 10h, manda para as primeiras da lista (as mais
// atrasadas) ate o limite do dia. A lista ja tira quem tem horario marcado,
// quem pediu para nao receber, quem recebeu outra mensagem ha menos de 15 dias
// e quem ja recebeu 2 sem marcar (descansa 3 meses). Cada envio conta como a
// mensagem de retorno (a cliente vai para "Em espera").
//
//   WHATSAPP_SAUDADE_POR_DIA   quantas por dia, no maximo (padrao 10)

export const PREFIXO_SAUDADE = "Saudade de você (WhatsApp oficial";

export function saudadesPorDia() {
  const valor = Number(process.env.WHATSAPP_SAUDADE_POR_DIA);
  return Number.isFinite(valor) && valor >= 1 ? Math.min(50, Math.round(valor)) : 10;
}

export async function enviarSaudadesPendentes(agora: Date = new Date()) {
  const modo = modoSaudade();
  if (modo === "desligado") return { enviados: 0, motivo: "desligado" };

  const { hojeISO, hora } = agoraSaoPaulo(agora);
  const inicioHoje = inicioDia(hojeISO);

  if (modo === "teste") {
    const jaTestou = await prisma.whatsappEvento.count({
      where: { tipo: "teste-saudade", acao: { startsWith: "enviado" }, createdAt: { gte: inicioHoje } },
    });
    if (jaTestou > 0) return { enviados: 0, motivo: "teste já enviado hoje" };
    const { itens } = await listarRetornos(agora);
    const procedimento = itens[0]?.procedimentos[0]?.nome ?? null;
    const destino = process.env.WHATSAPP_TELEFONE_TESTE!;
    const resultado = await enviarSaudadeWhatsapp({
      clienteId: 0,
      telefone: destino,
      primeiroNome: "Teste",
      frase: fraseDaSaudade(procedimento === SEM_PROCEDIMENTO ? null : procedimento),
    });
    await prisma.whatsappEvento.create({
      data: {
        tipo: "teste-saudade",
        telefone: destino,
        acao: resultado.ok ? `enviado (${resultado.template})` : `erro: ${resultado.erro}`,
        bruto: "{}",
      },
    });
    return { enviados: resultado.ok ? 1 : 0, motivo: "teste" };
  }

  if (hora < horaEnvioConfirmacao() || hora >= 20) return { enviados: 0, motivo: "fora do horário" };
  if (diaSemAtendimento(hojeISO).fechado) return { enviados: 0, motivo: "dia sem atendimento" };

  const [enviadasHoje, falhasHoje] = await Promise.all([
    prisma.comunicacaoRegistro.count({
      where: { categoria: "Reativação", mensagem: { startsWith: PREFIXO_SAUDADE }, createdAt: { gte: inicioHoje } },
    }),
    prisma.whatsappEvento.findMany({
      where: { tipo: "saudade-erro", createdAt: { gte: inicioHoje } },
      select: { telefone: true },
    }),
  ]);
  const restam = saudadesPorDia() - enviadasHoje;
  if (restam <= 0) return { enviados: 0, motivo: "limite do dia" };

  const { itens } = await listarRetornos(agora);
  const falharam = new Set(falhasHoje.map((falha) => falha.telefone));
  let enviados = 0;
  for (const item of itens) {
    if (enviados >= restam) break;
    const telefone = (item.whatsapp || item.telefone || "").trim();
    // Sem telefone ou ja falhou hoje: fica para a Vivian (botao manual).
    if (!telefone || falharam.has(telefone)) continue;

    const procedimento = item.procedimentos[0]?.nome ?? null;
    const frase = fraseDaSaudade(procedimento === SEM_PROCEDIMENTO ? null : procedimento);
    const resultado = await enviarSaudadeWhatsapp({
      clienteId: item.clienteId,
      telefone,
      primeiroNome: primeiroNome(item.nome),
      frase,
    });
    if (!resultado.ok) {
      await prisma.whatsappEvento
        .create({ data: { tipo: "saudade-erro", telefone, acao: `erro: ${resultado.erro} (${item.nome})`, bruto: "{}" } })
        .catch(() => undefined);
      continue;
    }
    await registrarReativacaoNoBanco(
      item.clienteId,
      "CONTATADA",
      undefined,
      `${PREFIXO_SAUDADE}, ${resultado.template}): já está na época de ${frase}.`,
      "Envio automático",
    );
    enviados += 1;
  }
  return { enviados, motivo: "ligado" };
}
