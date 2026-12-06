import { requirePagePermission } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  modoAgendamentoConfirmado,
  modoAniversarioAutomatico,
  modoAvaliacao,
  modoConfirmacaoAutomatica,
  modoLembreteConfirmacao,
  modoPreReserva,
  modoLembretePacote,
  modoSaudade,
} from "@/lib/whatsapp-api";

import RegistroWhatsappClient from "./components/RegistroWhatsappClient";

// Tela de conferencia do WhatsApp automatico (so administracao):
// o que esta ligado, quais celulares recebem os avisos do CRM e o que chegou
// do WhatsApp (toques nos botoes) com o que o sistema fez. Duas consultas
// pequenas.

const NOMES_TIPO: Record<string, string> = {
  "confirmacao-erro": "Confirmação não saiu",
  "aniversario-erro": "Aniversário não saiu",
  "pacote-erro": "Lembrete do pacote não saiu",
  "agendamento-erro": "Agendamento confirmado não saiu",
  "teste-agendamento": "Teste do agendamento confirmado",
  "resumo-confirmacoes": "Aviso das 17h (confirmações)",
  "avaliacao-erro": "Pedido de avaliação não saiu",
  "teste-avaliacao": "Teste do pedido de avaliação",
  "saudade-erro": "Saudade de você não saiu",
  "lembrete-confirmacao-erro": "2ª chamada de confirmação não saiu",
  "teste-lembrete-confirmacao": "Teste da 2ª chamada de confirmação",
  "pre-reserva-erro": "Confirmação de pré-reserva não saiu",
  "teste-pre-reserva": "Teste da confirmação de pré-reserva",
  "teste-enviado": "Teste da confirmação",
  "teste-aniversario": "Teste do aniversário",
  "teste-pacote": "Teste do lembrete do pacote",
  "teste-saudade": "Teste do Saudade de você",
  "nao-assinado": "Aviso recusado (assinatura)",
};

function nomeDoTipo(tipo: string) {
  if (NOMES_TIPO[tipo]) return NOMES_TIPO[tipo];
  if (/received|inbound|meta\.message/i.test(tipo)) return "Resposta da cliente";
  if (/status|sent|delivered|read|finalized/i.test(tipo)) return "Status de entrega";
  return tipo;
}

export default async function WhatsappRegistroPage() {
  await requirePagePermission("configuracoes.gerenciar");

  const [eventos, aparelhos] = await Promise.all([
    prisma.whatsappEvento.findMany({
      // Fora os avisos de entrega (enviada, entregue, lida): sao muitos e nao pedem acao.
      where: { NOT: { acao: "registrado", tipo: { not: { contains: "received" } } } },
      orderBy: { createdAt: "desc" },
      take: 30,
      select: { id: true, tipo: true, telefone: true, acao: true, createdAt: true },
    }),
    prisma.pushInscricao.findMany({
      orderBy: { updatedAt: "desc" },
      select: { id: true, usuarioNome: true, usuarioEmail: true, aparelho: true, updatedAt: true },
    }),
  ]);

  const ligados = [
    { nome: "Agendamento confirmado (ao marcar)", modo: modoAgendamentoConfirmado() },
    { nome: "Confirmação da véspera", modo: modoConfirmacaoAutomatica() },
    { nome: "2ª chamada de confirmação (15h)", modo: modoLembreteConfirmacao() },
    { nome: "Pré-reserva (7 dias antes)", modo: modoPreReserva() },
    { nome: "Aniversário com presente", modo: modoAniversarioAutomatico() },
    { nome: "Lembrete das sessões do pacote", modo: modoLembretePacote() },
    { nome: "Pedido de avaliação no Google", modo: modoAvaliacao() },
    { nome: "Saudade de você (lista de Retornos)", modo: modoSaudade() },
  ];

  return (
    <RegistroWhatsappClient
      ligados={ligados}
      aparelhos={aparelhos.map((item) => ({
        id: item.id,
        nome: item.usuarioNome || item.usuarioEmail || "Sem usuário",
        aparelho: item.aparelho,
        atualizado: item.updatedAt.toISOString(),
      }))}
      eventos={eventos.map((evento) => ({
          id: evento.id,
          tipo: nomeDoTipo(evento.tipo),
          telefone: evento.telefone ? `final ${evento.telefone.replace(/\D/g, "").slice(-4)}` : "",
          acao: evento.acao || "",
          quando: evento.createdAt.toISOString(),
        }))}
    />
  );
}
