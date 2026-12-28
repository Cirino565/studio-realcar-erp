import { requirePagePermission } from "@/lib/auth";
import { lerEnsinadas } from "@/lib/conhecimento-ia";
import { telefoneDoAdministrador } from "@/lib/resumo-anuncios";
import { ofereceHorarioHoje } from "@/lib/oferecer-hoje";
import { prisma } from "@/lib/prisma";
import { modoAtendimentoIa } from "@/lib/whatsapp-api";
import { MAX_POR_MES, respostasNoMes } from "@/lib/atendimento-ia";
import ConfiguracoesClient from "./components/ConfiguracoesClient";
import type { ConfiguracaoClinicaView } from "./types";

function buildDefaultConfiguracao(): ConfiguracaoClinicaView {
  const now = new Date();

  return {
    id: 0,
    nome: "Studio Realçar",
    razaoSocial: null,
    cnpj: null,
    telefone: null,
    whatsapp: null,
    email: null,
    site: null,
    instagram: null,
    endereco: null,
    bairro: null,
    cidade: null,
    estado: null,
    cep: null,
    responsavelTecnico: null,
    registroProfissional: null,
    especialidadePrincipal: null,
    horarioAtendimento: null,
    intervaloAgenda: 30,
    intervaloEntreAtendimentos: 30,
    antecedenciaLembrete: 24,
    toleranciaAtraso: 10,
    sinalPadrao: 30,
    metaImpostoPercentual: 12.15,
    googleImpostoPercentual: 2.9,
    moeda: "BRL",
    timezone: "America/Sao_Paulo",
    logoUrl: null,
    corPrincipal: "violet",
    assinaturaMensagem: null,
    mensagemConfirmacao: null,
    mensagemLembrete: null,
    mensagemRetorno: null,
    politicaCancelamento: null,
    observacoesInternas: null,
    createdAt: now,
    updatedAt: now,
  };
}

export default async function ConfiguracoesPage() {
  await requirePagePermission("configuracoes.gerenciar");
  const [configuracao, origens, procedimentosInteresse, servicos, anamneseModelos, motivosPerda] = await Promise.all([
    prisma.configuracaoClinica.findFirst(),
    prisma.origemCliente.findMany({ orderBy: [{ ordem: "asc" }, { nome: "asc" }] }),
    prisma.procedimentoInteresse.findMany({ orderBy: [{ nome: "asc" }, { id: "asc" }] }),
    prisma.procedimentoServico.findMany({ orderBy: [{ nome: "asc" }, { id: "asc" }] }),
    prisma.anamneseModelo.findMany({
      include: {
        perguntas: { orderBy: [{ ordem: "asc" }, { id: "asc" }] },
      },
      orderBy: [{ ordem: "asc" }, { nome: "asc" }],
    }),
    prisma.motivoPerdaLead.findMany({ orderBy: [{ ordem: "asc" }, { nome: "asc" }] }),
  ]);

  // Quantos atendimentos/vendas ja usaram cada procedimento (para saber se
  // pode excluir ou so ocultar).
  const [usosAgenda, usosVenda] = await Promise.all([
    prisma.agendamento.groupBy({ by: ["procedimento"], _count: { _all: true } }),
    prisma.vendaItem.groupBy({
      by: ["procedimentoServicoId"],
      where: { procedimentoServicoId: { not: null } },
      _count: { _all: true },
    }),
  ]);
  const chave = (texto: string) =>
    texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().replace(/\s+/g, " ").toLowerCase();
  const agendaPorNome = new Map<string, number>();
  for (const item of usosAgenda) {
    const k = chave(item.procedimento);
    agendaPorNome.set(k, (agendaPorNome.get(k) ?? 0) + item._count._all);
  }
  const vendaPorId = new Map(usosVenda.map((item) => [item.procedimentoServicoId, item._count._all]));
  const usosServicos: Record<number, number> = Object.fromEntries(
    servicos.map((servico) => [
      servico.id,
      (agendaPorNome.get(chave(servico.nome)) ?? 0) + (vendaPorId.get(servico.id) ?? 0),
    ]),
  );

  // Numeros do WhatsApp que nao viram "Novo contato (confirmar)".
  const numerosIgnorados = await prisma.contatoWhatsapp
    .findMany({
      where: { status: "IGNORADO" },
      orderBy: { updatedAt: "desc" },
      take: 300,
      select: { id: true, nome: true, telefone: true },
    })
    .catch(() => []);

  // Atendente virtual (IA): botao, instrucoes e quanto respondeu hoje.
  const inicioHoje = new Date(`${new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" })}T00:00:00-03:00`);
  const [respostasHoje, conversasHoje, respostasMes] = await Promise.all([
    prisma.atendimentoIaMensagem.count({ where: { autor: "IA", createdAt: { gte: inicioHoje } } }).catch(() => 0),
    prisma.atendimentoIaMensagem
      .groupBy({ by: ["chave"], where: { autor: "IA", createdAt: { gte: inicioHoje } } })
      .then((lista) => lista.length)
      .catch(() => 0),
    respostasNoMes().catch(() => 0),
  ]);
  const configIa = await prisma.configuracaoClinica
    .findFirst({ select: { atendimentoIaAtivo: true, atendimentoIaInstrucoes: true, atendimentoIaHorarios: true } })
    .catch(() => null);
  // WhatsApp do dono para o resumo dos anuncios (segunda 9h).
  const dono = await telefoneDoAdministrador().catch(() => null);
  const numeroConfigurado = await prisma
    .$queryRaw<Array<{ numero: string | null }>>`SELECT "whatsappDonoAlertas" AS "numero" FROM "ConfiguracaoClinica" ORDER BY "id" ASC LIMIT 1`
    .catch(() => [] as Array<{ numero: string | null }>);
  const ofereceHoje = await ofereceHorarioHoje();
  const whatsappDono = {
    numero: numeroConfigurado[0]?.numero ?? "",
    doUsuario: dono,
  };
  const atendenteVirtual = {
    ativo: configIa?.atendimentoIaAtivo ?? true,
    instrucoes: configIa?.atendimentoIaInstrucoes ?? "",
    perguntas: lerEnsinadas(configIa?.atendimentoIaInstrucoes),
    horarios: (configIa?.atendimentoIaHorarios ?? "09:00,11:00,14:00,16:00,18:00").split(",").join(", "),
    modoServidor: modoAtendimentoIa(),
    respostasHoje,
    conversasHoje,
    respostasMes,
    tetoMes: MAX_POR_MES,
  };

  return (
    <ConfiguracoesClient
      configuracao={configuracao ?? buildDefaultConfiguracao()}
      origens={origens}
      procedimentosInteresse={procedimentosInteresse}
      servicos={servicos}
      usosServicos={usosServicos}
      anamneseModelos={anamneseModelos}
      motivosPerda={motivosPerda}
      numerosIgnorados={numerosIgnorados}
      atendenteVirtual={atendenteVirtual}
      whatsappDono={whatsappDono}
      ofereceHoje={ofereceHoje}
    />
  );
}
