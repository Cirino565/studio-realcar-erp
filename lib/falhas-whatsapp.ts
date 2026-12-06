import { prisma } from "@/lib/prisma";
import { inicioDia, agoraSaoPaulo } from "@/lib/aniversario-automatico";

// Mensagens automaticas que NAO sairam hoje (confirmacao, aniversario,
// lembrete de pacote, agendamento confirmado), para o aviso do Painel do Dono. Some da lista quando a
// mensagem acaba saindo numa tentativa seguinte ou quando ja foi enviada a mao.
// Consultas pequenas: so os registros de erro de hoje.

export type FalhaWhatsapp = {
  chave: string;
  tipo: "Confirmação" | "Aniversário" | "Lembrete do pacote" | "Agendamento confirmado" | "Pedido de avaliação" | "Saudade de você" | "2ª confirmação" | "Pré-reserva";
  nome: string;
  clienteId: number | null;
  erro: string;
};

const TIPOS = {
  "confirmacao-erro": "Confirmação",
  "aniversario-erro": "Aniversário",
  "pacote-erro": "Lembrete do pacote",
  "agendamento-erro": "Agendamento confirmado",
  "avaliacao-erro": "Pedido de avaliação",
  "saudade-erro": "Saudade de você",
  "lembrete-confirmacao-erro": "2ª confirmação",
  "pre-reserva-erro": "Pré-reserva",
} as const;

const CATEGORIA_REGISTRO: Record<FalhaWhatsapp["tipo"], string> = {
  "Confirmação": "Confirmação de agendamento",
  "Aniversário": "Aniversário",
  "Lembrete do pacote": "Pacote",
  "Agendamento confirmado": "Agendamento confirmado",
  "Pedido de avaliação": "Avaliação Google",
  "Saudade de você": "Reativação",
  "2ª confirmação": "Lembrete de confirmação",
  "Pré-reserva": "Confirmação de pré-reserva",
};

function finalTelefone(telefone?: string | null) {
  return (telefone ?? "").replace(/\D/g, "").slice(-8);
}

/** Traduz o erro tecnico para algo que da para agir. */
export function explicarErro(acao: string | null) {
  const texto = (acao ?? "").replace(/^erro:\s*/i, "").trim();
  if (/sem telefone/i.test(texto)) return "Sem telefone no cadastro";
  if (/telefone.*inv[aá]lido/i.test(texto)) return "Telefone inválido no cadastro";
  if (/n[aã]o configurado/i.test(texto)) return "WhatsApp automático sem configuração no Railway";
  if (/sem resposta/i.test(texto)) return "A Telnyx não respondeu (tenta de novo sozinho)";
  if (/respondeu 4\d\d/i.test(texto)) return "Recusada (confira o telefone ou se o modelo está aprovado)";
  if (/respondeu 5\d\d/i.test(texto)) return "Falha na Telnyx (tenta de novo sozinho)";
  return texto || "Não saiu";
}

export async function listarFalhasDeHoje(agora: Date = new Date()): Promise<FalhaWhatsapp[]> {
  const inicio = inicioDia(agoraSaoPaulo(agora).hojeISO);
  const eventos = await prisma.whatsappEvento.findMany({
    where: { tipo: { in: Object.keys(TIPOS) }, createdAt: { gte: inicio } },
    select: { tipo: true, telefone: true, agendamentoId: true, acao: true, createdAt: true },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  if (eventos.length === 0) return [];

  // Quem e quem: confirmacao pelo agendamento; o resto pelo telefone.
  const idsAgendamento = Array.from(
    new Set(eventos.map((evento) => evento.agendamentoId).filter((id): id is number => Boolean(id))),
  );
  const finais = Array.from(new Set(eventos.map((evento) => finalTelefone(evento.telefone)).filter((f) => f.length === 8)));

  const [agendamentos, clientes] = await Promise.all([
    idsAgendamento.length
      ? prisma.agendamento.findMany({
          where: { id: { in: idsAgendamento } },
          select: { id: true, clienteId: true, cliente: { select: { nome: true } } },
        })
      : Promise.resolve([]),
    finais.length
      ? prisma.cliente.findMany({
          where: {
            OR: finais.flatMap((final) => [
              { whatsapp: { contains: final.slice(-4) } },
              { telefone: { contains: final.slice(-4) } },
            ]),
          },
          select: { id: true, nome: true, whatsapp: true, telefone: true },
          take: 200,
        })
      : Promise.resolve([]),
  ]);
  const agendamentoPorId = new Map(agendamentos.map((item) => [item.id, item]));
  const clientePorFinal = new Map<string, { id: number; nome: string }>();
  for (const cliente of clientes) {
    for (const numero of [cliente.whatsapp, cliente.telefone]) {
      const final = finalTelefone(numero);
      if (final.length === 8 && !clientePorFinal.has(final)) clientePorFinal.set(final, { id: cliente.id, nome: cliente.nome });
    }
  }

  // Uma linha por pessoa e tipo (a falha mais recente).
  const linhas = new Map<string, FalhaWhatsapp>();
  for (const evento of eventos) {
    const tipo = TIPOS[evento.tipo as keyof typeof TIPOS];
    let clienteId: number | null = null;
    let nome = "Cliente não identificada";
    if (evento.agendamentoId && agendamentoPorId.has(evento.agendamentoId)) {
      const item = agendamentoPorId.get(evento.agendamentoId)!;
      clienteId = item.clienteId;
      nome = item.cliente.nome;
    } else {
      const achada = clientePorFinal.get(finalTelefone(evento.telefone));
      if (achada) {
        clienteId = achada.id;
        nome = achada.nome;
      }
    }
    const chave = `${evento.tipo}:${evento.agendamentoId ?? clienteId ?? evento.telefone}`;
    if (!linhas.has(chave)) linhas.set(chave, { chave, tipo, nome, clienteId, erro: explicarErro(evento.acao) });
  }

  // Tira quem acabou recebendo depois (outra tentativa ou envio a mao).
  const ids = Array.from(new Set(Array.from(linhas.values()).map((linha) => linha.clienteId).filter((id): id is number => Boolean(id))));
  const enviadas = ids.length
    ? await prisma.comunicacaoRegistro.findMany({
        where: {
          clienteId: { in: ids },
          categoria: { in: Object.values(CATEGORIA_REGISTRO) },
          createdAt: { gte: inicio },
          OR: [{ status: "Enviada" }, { enviadoEm: { not: null } }],
        },
        select: { clienteId: true, categoria: true },
      })
    : [];
  const recebeu = new Set(enviadas.map((item) => `${item.clienteId}:${item.categoria}`));

  return Array.from(linhas.values()).filter(
    (linha) => !(linha.clienteId && recebeu.has(`${linha.clienteId}:${CATEGORIA_REGISTRO[linha.tipo]}`)),
  );
}
