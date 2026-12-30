import { canAccess, requireCurrentUser, requirePagePermission } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

import EvolucoesPendentesPageClient from "./components/EvolucoesPendentesClient";
import AtendimentosAbertosClient from "./components/AtendimentosAbertosClient";

// Status que significam "ainda não resolvido". Um agendamento que já passou
// e continua num destes precisa de uma decisão: foi atendido (e ninguém
// finalizou) ou a pessoa faltou (e ninguém marcou).
const STATUS_EM_ABERTO = ["Agendado", "Confirmado", "Em atendimento"];

// Um lugar só para tudo que está pendente: horários sem desfecho e
// evoluções clínicas que faltam registrar. Cada parte só aparece para quem
// tem a permissão dela.
export default async function AtendimentosAbertosPage() {
  const usuario = await requireCurrentUser();
  const veAgenda = canAccess(usuario, "agenda.visualizar");
  const veClinico = canAccess(usuario, "clientes.clinico");

  if (!veAgenda && !veClinico) {
    // Sem nenhuma das duas: manda para a tela padrão do usuário.
    await requirePagePermission("agenda.visualizar");
  }

  const agora = new Date();

  // As duas buscas rodam juntas, para a tela abrir rápido no celular.
  const [emAberto, evolucoesPendentes] = await Promise.all([
    veAgenda
      ? prisma.agendamento.findMany({
          // Só o que já passou do horário. O que ainda vai acontecer hoje
          // continua sendo assunto da agenda, não desta tela.
          where: {
            data: { lt: agora },
            status: { in: STATUS_EM_ABERTO },
          },
          select: {
            id: true,
            data: true,
            procedimento: true,
            status: true,
            valor: true,
            naturezaAtendimento: true,
            cliente: { select: { id: true, nome: true } },
            profissional: { select: { nome: true } },
          },
          orderBy: { data: "desc" },
        })
      : Promise.resolve([]),
    veClinico
      ? prisma.agendamento.findMany({
          // Sem limite: aqui é para ver TUDO que ainda falta registrar.
          where: {
            status: "Atendido",
            evolucaoStatus: "PENDENTE",
          },
          select: {
            id: true,
            clienteId: true,
            data: true,
            procedimento: true,
            naturezaAtendimento: true,
            evolucaoPendenteDesde: true,
            updatedAt: true,
            cliente: { select: { nome: true } },
            profissional: { select: { nome: true } },
          },
          orderBy: [{ evolucaoPendenteDesde: "asc" }, { updatedAt: "asc" }],
        })
      : Promise.resolve([]),
  ]);

  const nomeProcedimento = (procedimento: string, natureza: string | null) =>
    natureza === "RETORNO" ? `Retorno, ${procedimento}` : procedimento;

  const itensAbertos = emAberto.map((agendamento) => ({
    id: agendamento.id,
    clienteId: agendamento.cliente.id,
    cliente: agendamento.cliente.nome,
    procedimento: nomeProcedimento(agendamento.procedimento, agendamento.naturezaAtendimento),
    profissional: agendamento.profissional?.nome || null,
    data: agendamento.data.toISOString(),
    status: agendamento.status,
    valor: agendamento.valor,
  }));

  const itensEvolucao = evolucoesPendentes.map((agendamento) => ({
    id: agendamento.id,
    clienteId: agendamento.clienteId,
    cliente: agendamento.cliente.nome,
    procedimento: nomeProcedimento(agendamento.procedimento, agendamento.naturezaAtendimento),
    profissional: agendamento.profissional?.nome || null,
    data: agendamento.data.toISOString(),
    pendenteDesde:
      agendamento.evolucaoPendenteDesde?.toISOString() ||
      agendamento.updatedAt.toISOString(),
  }));

  return (
    <div className="app-mobile-safe space-y-4 pb-6 sm:space-y-6 sm:pb-0">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
          Em aberto
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Tudo que está pendente num lugar só
          {veAgenda && veClinico ? (
            <>
              :{" "}
              <a href="#sem-desfecho" className="font-semibold text-rose-700 underline-offset-2 hover:underline dark:text-rose-300">
                {itensAbertos.length} sem desfecho
              </a>{" "}
              e{" "}
              <a href="#evolucoes" className="font-semibold text-amber-700 underline-offset-2 hover:underline dark:text-amber-300">
                {itensEvolucao.length} {itensEvolucao.length === 1 ? "evolução" : "evoluções"}
              </a>
              .
            </>
          ) : (
            "."
          )}
        </p>
      </div>

      {veAgenda ? <AtendimentosAbertosClient itens={itensAbertos} embutido /> : null}
      {veClinico ? <EvolucoesPendentesPageClient itensIniciais={itensEvolucao} embutido /> : null}
    </div>
  );
}
