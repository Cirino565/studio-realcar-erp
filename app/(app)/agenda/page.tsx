import { canAccess, isAdminUser, requirePagePermission } from "@/lib/auth";
import { marcarPrimeiraVez } from "@/lib/primeira-vez";
import { obterAreaPadraoAgendamento } from "@/lib/area-cliente";
import { isGoogleDriveConfigured } from "@/lib/google-drive";
import { prisma } from "@/lib/prisma";
import { listarRemarcacoesPendentes } from "@/lib/remarcacao";
import { listarPreReservasParaConfirmar } from "@/lib/pre-reserva-lista";
import { listarPresentesPendentes } from "@/lib/aniversario-automatico";

import { valorSinalPadrao } from "@/lib/sinal";
import AgendaClient from "./components/AgendaClient";

type AgendaPageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

function getParam(
  params: Record<string, string | string[] | undefined>,
  key: string,
) {
  const value = params[key];

  return Array.isArray(value) ? value[0] : value;
}

type AgendaViewMode = "day" | "week";

function getViewMode(value?: string): AgendaViewMode {
  return value === "week" ? "week" : "day";
}

function getDataSelecionada(value?: string) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return new Date();
  }

  const [year, month, day] = value.split("-").map(Number);

  return new Date(year, month - 1, day);
}

function toDateInput(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function inicioDoDia(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function fimDoDia(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
}

function inicioDaSemana(date: Date) {
  const result = inicioDoDia(date);
  result.setDate(result.getDate() - result.getDay());
  return result;
}

function fimDaSemana(date: Date) {
  const result = inicioDaSemana(date);
  result.setDate(result.getDate() + 7);
  return result;
}

function normalizarTexto(value?: string | null) {
  return (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

function normalizarNaturezaAtendimento(
  value?: string | null,
): "PROCEDIMENTO" | "RETORNO" {
  return value === "RETORNO" ? "RETORNO" : "PROCEDIMENTO";
}

function encontrarProfissionalDoUsuario<
  T extends {
    id: number;
    nome: string;
    email?: string | null;
  },
>(usuario: { nome: string; email: string }, profissionais: T[]) {
  const emailUsuario = usuario.email.trim().toLowerCase();
  const nomeUsuario = normalizarTexto(usuario.nome);

  const porEmail = profissionais.find(
    (profissional) =>
      profissional.email?.trim().toLowerCase() === emailUsuario,
  );

  if (porEmail) {
    return porEmail;
  }

  const porNomeExato = profissionais.find(
    (profissional) => normalizarTexto(profissional.nome) === nomeUsuario,
  );

  if (porNomeExato) {
    return porNomeExato;
  }

  return profissionais.find((profissional) => {
    const nomeProfissional = normalizarTexto(profissional.nome);

    return (
      nomeUsuario.includes(nomeProfissional) ||
      nomeProfissional.includes(nomeUsuario)
    );
  });
}

export default async function AgendaPage({ searchParams }: AgendaPageProps) {
  const usuario = await requirePagePermission("agenda.visualizar");
  const usuarioAdmin = isAdminUser(usuario);
  const areaPadraoAgendamento = obterAreaPadraoAgendamento(
    usuario.nome,
    usuarioAdmin,
  );
  const podeEditarCliente = canAccess(usuario, "clientes.gerenciar");
  const podeRegistrarEvolucao = canAccess(usuario, "clientes.clinico");

  const resolvedSearchParams = searchParams ? await searchParams : {};

  const dataSelecionada = getDataSelecionada(
    getParam(resolvedSearchParams, "data"),
  );

  const viewMode = getViewMode(getParam(resolvedSearchParams, "view"));
  const inicioBusca =
    viewMode === "week" ? inicioDaSemana(dataSelecionada) : inicioDoDia(dataSelecionada);
  const fimBusca =
    viewMode === "week" ? fimDaSemana(dataSelecionada) : fimDoDia(dataSelecionada);

  const profissionalFiltroParam = getParam(
    resolvedSearchParams,
    "profissional",
  );

  const clienteIdParam = getParam(
    resolvedSearchParams,
    "clienteId",
  );

  const agendamentoIdParam = getParam(
    resolvedSearchParams,
    "agendamentoId",
  );

  // Tudo em paralelo (uma ida so ao banco em vez de tres seguidas).
  const avisosPromessa = Promise.all([
    listarRemarcacoesPendentes(),
    listarPreReservasParaConfirmar(),
    // Presente de aniversario ainda nao entregue (aviso nos detalhes).
    listarPresentesPendentes(),
  ]);
  const agendaPromessa = Promise.all([
    prisma.agendamento.findMany({
      where: {
        data: {
          gte: inicioBusca,
          lt: fimBusca,
        },
      },
      include: {
        cliente: {
          select: {
            areaEstetica: true,
            areaCilios: true,
            id: true,
            nome: true,
            telefone: true,
            whatsapp: true,
            cpf: true,
            nascimento: true,
            cep: true,
            logradouro: true,
            numero: true,
            complemento: true,
            bairro: true,
            cidade: true,
            estado: true,
            enderecoOriginal: true,
            responsavelNome: true,
            responsavelTelefone: true,
            responsavelParentesco: true,
            contatoConfiancaNome: true,
            contatoConfiancaTelefone: true,
            contatoConfiancaVinculo: true,
            contatoConfiancaAutorizado: true,
            observacoes: true,
            origem: true,
          },
        },
        profissional: {
          select: {
            id: true,
            nome: true,
            area: true,
            cor: true,
            status: true,
          },
        },
      },
      orderBy: { data: "asc" },
    }),
    prisma.bloqueioAgenda.findMany({
      where: {
        data: {
          gte: inicioBusca,
          lt: fimBusca,
        },
        status: "Ativo",
      },
      include: {
        profissional: {
          select: {
            id: true,
            nome: true,
            area: true,
            cor: true,
            status: true,
          },
        },
      },
      orderBy: { data: "asc" },
    }),
  ]);

  // Se a primeira parte der erro, estas nao viram erro solto no servidor.
  avisosPromessa.catch(() => undefined);
  agendaPromessa.catch(() => undefined);

  const [
    clientes,
    profissionais,
    origensCliente,
    servicos,
    produtos,
    kits,
    formasPagamento,
    configuracaoClinica,
    pacotesAbertos,
  ] = await Promise.all([
    // Nao carrega mais todas as clientes (a busca vai ao servidor quando a
    // pessoa digita). So a cliente pedida no endereco, se houver.
    prisma.cliente.findMany({
      where: { id: Number(clienteIdParam) > 0 ? Number(clienteIdParam) : -1 },
      select: {
        id: true,
        nome: true,
        telefone: true,
        whatsapp: true,
        areaEstetica: true,
        areaCilios: true,
      },
    }),

    prisma.profissional.findMany({
      where: { status: "Ativa" },
      orderBy: [{ ordem: "asc" }, { nome: "asc" }],
      select: {
        id: true,
        nome: true,
        area: true,
        cor: true,
        telefone: true,
        email: true,
        status: true,
      },
    }),

    prisma.origemCliente.findMany({
      where: { status: "Ativa" },
      orderBy: [{ ordem: "asc" }, { nome: "asc" }],
      select: {
        id: true,
        nome: true,
      },
    }),

    prisma.procedimentoServico.findMany({
      where: { status: "Ativo" },
      orderBy: [{ nome: "asc" }, { id: "asc" }],
      select: {
        id: true,
        nome: true,
        categoria: true,
        duracaoPadrao: true,
        valorPadrao: true,
        custoPadrao: true,
      },
    }),

    // Produtos e kits so carregam quando alguem toca em Finalizar.
    Promise.resolve(null),
    Promise.resolve(null),

    prisma.formaPagamentoConfig.findMany({
      where: { status: "Ativa" },
      orderBy: [{ ordem: "asc" }, { nome: "asc" }],
      select: {
        id: true,
        nome: true,
        taxaPercentual: true,
        taxaFixa: true,
        prazoDias: true,
      },
    }),

    prisma.configuracaoClinica.findFirst({
      select: {
        horarioAtendimento: true,
        intervaloEntreAtendimentos: true,
        sinalPadrao: true,
      },
    }),

    // Pacotes com saldo em aberto, para avisar na finalizacao quando a
    // cliente ja tem credito pago. Sao poucos registros por natureza (so os
    // que ainda nao foram quitados), entao nao pesa na agenda.
    // Tambem os pacotes ja pagos que ainda tem sessoes por fazer.
    prisma.pacoteCliente.findMany({
      where: {
        OR: [{ status: "Aberto" }, { status: "Quitado", sessoes: { not: null } }],
      },
      select: {
        id: true,
        clienteId: true,
        descricao: true,
        valorTotal: true,
        valorPago: true,
        sessoes: true,
        sessoesFeitas: true,
        status: true,
      },
    }),
  ]);

  const profissionalDoUsuario = usuarioAdmin
    ? null
    : encontrarProfissionalDoUsuario(usuario, profissionais);

  const profissionalFiltro =
    profissionalFiltroParam && profissionalFiltroParam !== "todas"
      ? profissionalFiltroParam
      : profissionalDoUsuario
        ? String(profissionalDoUsuario.id)
        : "todas";

  // Clientes que desmarcaram e ainda nao tem nova data, e pre-reservas dos
  // proximos 7 dias ainda sem confirmacao.
  const [remarcacoesPendentes, preReservas, presentesAniversario] = await avisosPromessa;

  const [agendamentos, bloqueios] = await agendaPromessa;

  // Clientes que a tela ja conhece: as da agenda carregada (+ a do endereco).
  const clientesDaTela = new Map<number, (typeof clientes)[number]>();
  for (const cliente of clientes) clientesDaTela.set(cliente.id, cliente);
  for (const agendamento of agendamentos) {
    const cliente = agendamento.cliente;
    if (!clientesDaTela.has(cliente.id)) {
      clientesDaTela.set(cliente.id, {
        id: cliente.id,
        nome: cliente.nome,
        telefone: cliente.telefone,
        whatsapp: cliente.whatsapp,
        areaEstetica: cliente.areaEstetica,
        areaCilios: cliente.areaCilios,
      });
    }
  }

  // Etiqueta "1a vez" para quem nunca foi atendida antes.
  const primeiraVez = await marcarPrimeiraVez(agendamentos);

  return (
    <div className="w-full max-w-full overflow-x-hidden pb-0">
      <AgendaClient
        clientes={Array.from(clientesDaTela.values())}
        agendamentos={agendamentos.map((agendamento) => ({
          ...agendamento,
          primeiraVez: primeiraVez.has(agendamento.id),
          naturezaAtendimento: normalizarNaturezaAtendimento(
            agendamento.naturezaAtendimento,
          ),
          data: agendamento.data.toISOString(),
          evolucaoPendenteDesde:
            agendamento.evolucaoPendenteDesde?.toISOString() || null,
          evolucaoRegistradaEm:
            agendamento.evolucaoRegistradaEm?.toISOString() || null,
          createdAt: agendamento.createdAt.toISOString(),
          updatedAt: agendamento.updatedAt.toISOString(),
          cliente: {
            ...agendamento.cliente,
            nascimento: agendamento.cliente.nascimento?.toISOString() || null,
          },
        }))}
        bloqueios={bloqueios.map((bloqueio) => ({
          ...bloqueio,
          data: bloqueio.data.toISOString(),
          createdAt: bloqueio.createdAt.toISOString(),
          updatedAt: bloqueio.updatedAt.toISOString(),
        }))}
        profissionais={profissionais}
        origensCliente={origensCliente}
        servicos={servicos}
        formasPagamento={formasPagamento}
        remarcacoesPendentes={remarcacoesPendentes}
        preReservas={preReservas}
        presentesAniversario={presentesAniversario}
        pacotesAbertos={pacotesAbertos.filter(
          (pacote) =>
            pacote.status === "Aberto" ||
            (pacote.sessoes !== null && pacote.sessoesFeitas < pacote.sessoes),
        )}
        podeAutorizarEstoqueNegativo={usuarioAdmin}
        areaPadraoAgendamento={areaPadraoAgendamento}
        initialDate={toDateInput(dataSelecionada)}
        initialProfissionalFiltro={profissionalFiltro}
        initialClienteId={clienteIdParam}
        initialAgendamentoId={agendamentoIdParam}
        initialView={viewMode}
        horarioAtendimento={configuracaoClinica?.horarioAtendimento || null}
        intervaloEntreAtendimentos={
          configuracaoClinica?.intervaloEntreAtendimentos ?? 30
        }
        sinalPadrao={valorSinalPadrao(configuracaoClinica?.sinalPadrao)}
        podeEditarCliente={podeEditarCliente}
        podeRegistrarEvolucao={podeRegistrarEvolucao}
        driveConfigurado={isGoogleDriveConfigured()}
      />
    </div>
  );
}