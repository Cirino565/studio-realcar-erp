import { ClienteClinicoTabs } from "@/app/(app)/clientes/components/ClienteClinicoTabs";
import type { ClienteClinicoData } from "@/app/(app)/clientes/types";
import { canAccess, requirePagePermission } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isGoogleDriveConfigured } from "@/lib/google-drive";
import ClienteProfileHeader from "@/app/(app)/clientes/components/ClienteProfileHeader";
import { CLIENTE_COM_CLIQUE_PAGO_DIRETO, leadTeveCliquePago, origemEhAnuncioPago } from "@/lib/atribuicao-campanha";
import IndicacaoCliente from "../components/IndicacaoCliente";

type ClientePageProps = {
  params: Promise<{ id: string }> | { id: string };
  searchParams?:
    | Promise<{ aba?: string }>
    | { aba?: string };
};

// Abas que podem ser abertas direto pela URL (ex.: /clientes/12?aba=fotos).
// Serve para chegar na aba certa vindo de outra tela, sem precisar clicar.
const ABAS_VALIDAS = [
  "anamnese",
  "fotos",
  "documentos",
  "procedimentos",
  "evolucao",
  "pacotes",
] as const;

type AbaValida = (typeof ABAS_VALIDAS)[number];

function resolverAba(valor?: string): AbaValida | undefined {
  return ABAS_VALIDAS.find((aba) => aba === valor);
}

function toIsoString(value: Date | string | null | undefined) {
  return value ? new Date(value).toISOString() : "";
}

function mapAnamnese(anamnese: NonNullable<Awaited<ReturnType<typeof getClienteClinico>>>["anamneses"][number]) {
  return {
    id: anamnese.id,
    procedimento: anamnese.procedimento,
    queixaPrincipal: anamnese.queixaPrincipal,
    alergias: anamnese.alergias,
    medicamentos: anamnese.medicamentos,
    doencasPreExistentes: anamnese.doencasPreExistentes,
    procedimentosAnteriores: anamnese.procedimentosAnteriores,
    gestante: anamnese.gestante,
    lactante: anamnese.lactante,
    usaAcidos: anamnese.usaAcidos,
    possuiMarcapasso: anamnese.possuiMarcapasso,
    restricoes: anamnese.restricoes,
    objetivoTratamento: anamnese.objetivoTratamento,
    observacoesClinicas: anamnese.observacoesClinicas,
    respostasRapidas: anamnese.respostasRapidas,
    assinaturaCliente: anamnese.assinaturaCliente,
    assinaturaNome: anamnese.assinaturaNome,
    termoConsentimento: anamnese.termoConsentimento,
    declaracaoTexto: anamnese.declaracaoTexto,
    declaracaoVersao: anamnese.declaracaoVersao,
    status: anamnese.status,
    versao: anamnese.versao,
    finalizadaEm: anamnese.finalizadaEm ? toIsoString(anamnese.finalizadaEm) : null,
    assinadaEm: anamnese.assinadaEm ? toIsoString(anamnese.assinadaEm) : null,
    profissional: anamnese.profissional,
    dataFicha: toIsoString(anamnese.dataFicha),
    updatedAt: toIsoString(anamnese.updatedAt),
  };
}

async function getClienteClinico(clienteId: number) {
  return prisma.cliente.findUnique({
    where: { id: clienteId },
    include: {
      anamneses: {
        orderBy: [{ updatedAt: "desc" }, { dataFicha: "desc" }],
      },
      fotos: {
        where: { excluidaEm: null },
        orderBy: { dataRegistro: "desc" },
      },
      documentos: {
        orderBy: { dataRegistro: "desc" },
      },
      procedimentos: {
        orderBy: { dataProcedimento: "desc" },
      },
      // So os produtos e kits das vendas (procedimentos ja vem acima).
      vendas: {
        where: { situacao: { not: "CANCELADA" }, itens: { some: { tipo: { in: ["PRODUTO", "KIT"] } } } },
        orderBy: { data: "desc" },
        take: 80,
        select: {
          id: true,
          data: true,
          itens: {
            where: { tipo: { in: ["PRODUTO", "KIT"] } },
            select: { descricao: true, quantidade: true, valorTotal: true, kitNomeHistorico: true },
            orderBy: { id: "asc" },
          },
        },
      },
      evolucoes: {
        orderBy: { dataRegistro: "desc" },
        include: {
          // Só a contagem: serve para marcar "editada X vezes" sem carregar
          // o texto de todas as versões anteriores.
          _count: { select: { versoes: true } },
        },
      },
      agendamentos: {
        where: {
          status: "Atendido",
          evolucaoStatus: "PENDENTE",
        },
        include: {
          profissional: { select: { nome: true } },
        },
        orderBy: [
          { evolucaoPendenteDesde: "asc" },
          { updatedAt: "asc" },
        ],
      },
      anamneseRespostas: {
        orderBy: { dataResposta: "desc" },
      },
    },
  });
}

export default async function ClientePage({
  params,
  searchParams,
}: ClientePageProps) {
  const usuario = await requirePagePermission("clientes.visualizar");

  const { id } = await params;
  const clienteId = Number(id);

  const parametros = searchParams ? await searchParams : undefined;
  const abaInicial = resolverAba(parametros?.aba);

  if (!id || !Number.isInteger(clienteId) || clienteId <= 0) {
    return (
      <div className="rounded-3xl border border-slate-200 bg-white p-6 text-slate-900 shadow-sm dark:border-white/10 dark:bg-white/[0.06] dark:text-white">
        <h1>Cliente inválido</h1>
      </div>
    );
  }

  const [cliente, anamneseModelos, pacotes, formasPagamento, contas, faltasEDesmarques, atendidosTotal, procedimentosPacote, sinais] =
    await Promise.all([
      getClienteClinico(clienteId),
      prisma.anamneseModelo.findMany({
        where: { status: "Ativo" },
        orderBy: [{ ordem: "asc" }, { nome: "asc" }],
        include: {
          perguntas: {
            where: { ativa: true },
            orderBy: [{ ordem: "asc" }, { id: "asc" }],
          },
        },
      }),
      prisma.pacoteCliente.findMany({
        where: { clienteId },
        orderBy: { createdAt: "desc" },
      }),
      prisma.formaPagamentoConfig.findMany({
        where: { status: "Ativa" },
        orderBy: [{ ordem: "asc" }, { nome: "asc" }],
        select: { id: true, nome: true },
      }),
      prisma.contaFinanceira.findMany({
        where: { status: "Ativa" },
        orderBy: [{ principal: "desc" }, { nome: "asc" }],
        select: { id: true, nome: true, principal: true },
      }),
      // Faltas e desmarcacoes (so o necessario, para a ficha continuar leve).
      prisma.agendamento.findMany({
        where: {
          clienteId,
          OR: [{ status: "Faltou" }, { status: "Cancelado", desmarcadoEm: { not: null } }],
        },
        select: { id: true, data: true, status: true, procedimento: true, desmarcadoEm: true },
        orderBy: { data: "desc" },
        take: 40,
      }),
      prisma.agendamento.count({ where: { clienteId, status: "Atendido" } }),
      // Para o formulario de pacote: escolher o procedimento em vez de digitar.
      prisma.procedimentoServico.findMany({
        where: { status: "Ativo" },
        orderBy: [{ ordem: "asc" }, { nome: "asc" }],
        select: { id: true, nome: true, valorPadrao: true },
      }),
      // Sinal ja pago de horario ainda nao finalizado (entra no Investimento).
      prisma.agendamento.aggregate({
        where: {
          clienteId,
          sinalPago: true,
          valorSinal: { gt: 0 },
          status: { notIn: ["Atendido", "Cancelado"] },
        },
        _sum: { valorSinal: true },
      }),
    ]);

  if (!cliente) {
    return (
      <div className="rounded-3xl border border-slate-200 bg-white p-6 text-slate-900 shadow-sm dark:border-white/10 dark:bg-white/[0.06] dark:text-white">
        <h1>Cliente não encontrado</h1>
      </div>
    );
  }

  // De onde a cliente veio de verdade: origem cadastrada, origem dos contatos
  // e se algum clique foi pago (codigo do clique / Google Ads).
  const [contatosDaCliente, campanhaDaCliente, indicacao] = await Promise.all([
    prisma.lead.findMany({
      where: { clienteId },
      select: { origem: true, gclid: true, campanha: { select: { nome: true } } },
      orderBy: { createdAt: "asc" },
    }),
    cliente.campanhaAquisicaoId
      ? prisma.campanhaMarketing.findUnique({
          where: { id: cliente.campanhaAquisicaoId },
          select: { nome: true },
        })
      : Promise.resolve(null),
    prisma.cliente.findUnique({
      where: { id: clienteId },
      select: {
        indicadaPor: { select: { id: true, nome: true } },
        indicadas: { select: { id: true, nome: true }, orderBy: { nome: "asc" }, take: 30 },
      },
    }),
  ]);
  const indicadoraDeAnuncio = indicacao?.indicadaPor
    ? (await prisma.cliente.count({
        where: { id: indicacao.indicadaPor.id, ...CLIENTE_COM_CLIQUE_PAGO_DIRETO },
      })) > 0
    : false;
  const origemDosContatos = Array.from(
    new Set(
      contatosDaCliente
        .map((contato) => contato.origem?.trim())
        .filter((origem): origem is string => Boolean(origem)),
    ),
  );
  const atribuicao = {
    origem: cliente.origem?.trim() || null,
    origemDosContatos,
    campanha: campanhaDaCliente?.nome ?? null,
    cliquePago:
      origemEhAnuncioPago(cliente.origem) ||
      contatosDaCliente.some((contato) => leadTeveCliquePago(contato)) ||
      indicadoraDeAnuncio,
    porIndicacao:
      indicadoraDeAnuncio &&
      !origemEhAnuncioPago(cliente.origem) &&
      !contatosDaCliente.some((contato) => leadTeveCliquePago(contato)),
  };
  const blocoIndicacao = (
    <IndicacaoCliente
      clienteId={clienteId}
      indicadaPor={indicacao?.indicadaPor ?? null}
      indicadoraDeAnuncio={indicadoraDeAnuncio}
      indicou={indicacao?.indicadas ?? []}
      podeEditar={canAccess(usuario, "clientes.gerenciar")}
      mostrarEditor={/indica/i.test(cliente.origem ?? "")}
    />
  );

  const anamneses = cliente.anamneses.map(mapAnamnese);

  const data: ClienteClinicoData = {
    id: cliente.id,
    nome: cliente.nome,
    telefone: cliente.telefone,
    whatsapp: cliente.whatsapp,
    anamnese: anamneses[0] ?? null,
    anamneses,
    fotos: cliente.fotos.map((foto) => ({
      id: foto.id,
      titulo: foto.titulo,
      tipo: foto.tipo,
      procedimento: foto.procedimento,
      url:
        foto.armazenamento === "GOOGLE_DRIVE"
          ? `/api/clientes/fotos/${foto.id}/arquivo`
          : foto.url,
      descricao: foto.descricao,
      dataRegistro: toIsoString(foto.dataRegistro),
      armazenamento: foto.armazenamento,
      nomeArquivo: foto.nomeArquivo,
      tamanhoBytes: foto.tamanhoBytes,
    })),
    documentos: cliente.documentos.map((documento) => ({
      id: documento.id,
      titulo: documento.titulo,
      tipo: documento.tipo,
      url: documento.url,
      observacoes: documento.observacoes,
      dataRegistro: toIsoString(documento.dataRegistro),
    })),
    procedimentos: cliente.procedimentos.map((procedimento) => ({
      id: procedimento.id,
      nome: procedimento.nome,
      profissional: procedimento.profissional,
      valor: procedimento.valor,
      status: procedimento.status,
      dataProcedimento: toIsoString(procedimento.dataProcedimento),
      observacoes: procedimento.observacoes,
    })),
    compras: cliente.vendas.map((venda) => ({
      id: venda.id,
      data: toIsoString(venda.data),
      itens: venda.itens.map((item) => ({
        descricao: item.kitNomeHistorico || item.descricao,
        quantidade: item.quantidade,
        valorTotal: item.valorTotal,
      })),
    })),
    evolucoes: cliente.evolucoes.map((evolucao) => ({
      id: evolucao.id,
      titulo: evolucao.titulo,
      descricao: evolucao.descricao,
      profissional: evolucao.profissional,
      dataRegistro: toIsoString(evolucao.dataRegistro),
      totalVersoes: evolucao._count?.versoes ?? 0,
    })),
    evolucoesPendentes: cliente.agendamentos.map((agendamento) => ({
      id: agendamento.id,
      clienteId: cliente.id,
      cliente: cliente.nome,
      procedimento: agendamento.procedimento,
      profissional: agendamento.profissional?.nome || null,
      data: toIsoString(agendamento.data),
      pendenteDesde: toIsoString(
        agendamento.evolucaoPendenteDesde || agendamento.updatedAt,
      ),
    })),
    podeRegistrarEvolucao: canAccess(usuario, "clientes.clinico"),
    anamneseModelos: anamneseModelos.map((modelo) => ({
      id: modelo.id,
      nome: modelo.nome,
      procedimentoNome: modelo.procedimentoNome,
      status: modelo.status,
      perguntas: modelo.perguntas.map((pergunta) => ({
        id: pergunta.id,
        modeloId: pergunta.modeloId,
        pergunta: pergunta.pergunta,
        tipo: pergunta.tipo,
        opcoes: pergunta.opcoes,
        obrigatoria: pergunta.obrigatoria,
        ativa: pergunta.ativa,
        ordem: pergunta.ordem,
      })),
    })),
    driveConfigurado: isGoogleDriveConfigured(),
    anamneseRespostas: cliente.anamneseRespostas.map((resposta) => ({
      id: resposta.id,
      anamneseId: resposta.anamneseId,
      perguntaId: resposta.perguntaId,
      procedimento: resposta.procedimento,
      perguntaTexto: resposta.perguntaTexto,
      tipo: resposta.tipo,
      resposta: resposta.resposta,
      observacao: resposta.observacao,
      profissional: resposta.profissional,
      dataResposta: toIsoString(resposta.dataResposta),
    })),
    sinaisPagos: sinais._sum.valorSinal ?? 0,
    pacotes: pacotes.map((pacote) => ({
      id: pacote.id,
      descricao: pacote.descricao,
      valorTotal: pacote.valorTotal,
      valorPago: pacote.valorPago,
      status: pacote.status,
      observacoes: pacote.observacoes,
      createdAt: toIsoString(pacote.createdAt),
      sessoes: pacote.sessoes,
      sessoesFeitas: pacote.sessoesFeitas,
      pagoNoAtendimento: pacote.pagoNoAtendimento,
    })),
    formasPagamento: formasPagamento.map((forma) => ({
      id: forma.id,
      nome: forma.nome,
    })),
    contas: contas.map((conta) => ({
      id: conta.id,
      nome: conta.nome,
      principal: conta.principal,
    })),
    procedimentosPacote,
  };

  return (
    <div className="app-mobile-safe space-y-5 sm:space-y-6">
      <ClienteProfileHeader
        data={data}
        cliente={cliente}
        atribuicao={atribuicao}
        indicacao={blocoIndicacao}
        presenca={{
          atendidos: atendidosTotal,
          itens: faltasEDesmarques.map((item) => ({
            id: item.id,
            data: item.data.toISOString(),
            procedimento: item.procedimento,
            faltou: item.status === "Faltou",
            horasDeAviso:
              item.status !== "Faltou" && item.desmarcadoEm
                ? Math.max(0, Math.round((item.data.getTime() - item.desmarcadoEm.getTime()) / 3_600_000))
                : null,
          })),
        }}
        podeJuntar={canAccess(usuario, "clientes.gerenciar")}
      />

      <ClienteClinicoTabs data={data} initialTab={abaInicial} />
    </div>
  );
}