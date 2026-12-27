"use client";

import { textoSinalPadrao } from "@/lib/sinal-texto";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";

import ProcedimentoSearchSelect from "@/components/clientes/ProcedimentoSearchSelect";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  BadgeCheck,
  CalendarClock,
  CalendarPlus,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Copy,
  DollarSign,
  ExternalLink,
  FileText,
  Filter,
  History,
  Link2,
  Megaphone,
  Hash,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  Search,
  Target,
  Trash2,
  TrendingUp,
  UserCheck,
  UsersRound,
  X,
  RefreshCw,
} from "lucide-react";

import { buscarDisponibilidadeAgenda } from "@/actions/agendamento.actions";
import { registrarLeadInstagram, type ResultadoLeadInstagram } from "@/actions/lead-instagram.actions";
import { confirmarContatoWhatsapp, descartarContatoWhatsapp } from "@/actions/contato-whatsapp.actions";
import { marcarUltimaMensagemPerdidos } from "@/actions/reativacao-perdidos.actions";
import { salvarLimitePorCliente } from "@/actions/alerta-anuncios.actions";
import { campanhaEhInstagram } from "@/lib/campanha-instagram";
import type { VinculoDoLead } from "@/lib/vinculo-clique";
import type { Lead } from "@prisma/client";
import VinculoCliquePainel from "./VinculoCliquePainel";
import {
  agendarAvaliacaoLead,
  atualizarCampanha,
  atualizarChamouWhatsapp,
  atualizarEtapaLead,
  atualizarLead,
  converterLeadEmCliente,
  criarCampanha,
  criarLead,
  definirProximoContatoLead,
  excluirCampanha,
  excluirLead,
  marcarLeadPerdido,
  reabrirLeadPerdido,
  registrarContatoLead,
  registrarCustoCampanha,
  registrarObservacaoLead,
  registrarResultadoContatoLead,
  verificarTelefoneLead,
  vincularClienteCampanha,
  vincularLeadAOutroCliente,
  vincularReceitaCampanha,
  desvincularReceitaCampanha,
} from "@/actions/marketing.actions";
import { Button } from "@/components/ui/button";
import { WhatsAppLink } from "@/components/ui/whatsapp-link";
import { formatarData, formatarDataHora, formatarMoeda } from "@/lib/format";
import {
  buildMarketingWhatsAppMessage,
  buildWhatsAppUrl,
  WHATSAPP_MARKETING_TEMPLATE_OPTIONS,
  type WhatsAppMarketingTemplateType,
} from "@/lib/whatsapp";
import type {
  CampanhaFormData,
  ItemReceitaCampanha,
  LeadEtapa,
  LeadFormData,
  MarketingCampanha,
  MarketingClienteOption,
  MarketingContaOption,
  MarketingLead,
  MarketingProfissional,
  MarketingReceitaOption,
  MarketingResumo,
  MarketingServico,
} from "../types";
import { servicoDoInteresse } from "@/lib/procedimento-do-interesse";
import { CAMPANHA_CANAIS, CAMPANHA_STATUS, LEAD_ETAPAS } from "../types";
import {
  calcularMetricasPeriodo,
  gastoBateComGoogle,
  gastoGoogleNoPeriodo,
  formatarDiaCurto,
  hojeNoFuso,
  somarDias,
  limitesDoPeriodo,
  METRICAS_PERIODO_VAZIAS,
  periodoDoAtalho,
  type MetricasPeriodo,
  type MovimentosCampanha,
  type PeriodoAtalho,
} from "../periodo";
import {
  CLASSE_DA_ETIQUETA,
  custoPor,
  etiquetaDaCampanha,
  SITUACOES_FILTRO,
  type SituacaoFiltro,
  type TomDaEtiqueta,
} from "../campanhas-resumo";

type Props = {
  /** Perdido so entra para reativar depois destes dias (Reativar perdidos). */
  diasEsfriarReativacao?: number;
  sinalPadrao?: number;
  leads: MarketingLead[];
  campanhas: MarketingCampanha[];
  procedimentosInteresse: string[];
  clientes: MarketingClienteOption[];
  contas: MarketingContaOption[];
  receitasSemCampanha: MarketingReceitaOption[];
  // O que esta por tras do "Entrou" de cada campanha (o que conta e o que nao).
  itensReceita?: ItemReceitaCampanha[];
  movimentosCampanha: MovimentosCampanha;
  profissionais: MarketingProfissional[];
  servicos: MarketingServico[];
  motivosPerda: MotivoPerdaOption[];
  podeGerenciarMarketing: boolean;
  podeGerenciarAgenda: boolean;
  // Contato sem codigo com clique provavel do anuncio, e leads do mesmo clique.
  vinculosClique?: Record<number, VinculoDoLead>;
  /** Chamaram no WhatsApp sem anuncio, numero novo: confirmar se e cliente/lead. */
  contatosParaConfirmar?: ContatoParaConfirmar[];
};

export type MotivoPerdaOption = {
  id: number;
  nome: string;
  descricao: string | null;
  naoChamou: boolean;
};

export type ContatoParaConfirmar = {
  id: number;
  nome: string;
  telefone: string;
  mensagens: number;
  ultimaMensagemEm: Date | string;
};

type TabKey = "pipeline" | "campanhas" | "mensagens";

type ConflitoTelefoneLead = {
  dados: LeadFormData;
  // Veio do botao "Salvar e agendar": depois de resolver, abre o agendamento.
  agendar?: boolean;
  clienteExistente: {
    id: number;
    nome: string;
    telefone: string;
    whatsapp: string | null;
  } | null;
  leadAtivo: {
    id: number;
    nome: string;
    telefone: string | null;
    etapa: string;
  } | null;
};

const tabs: { key: TabKey; label: string }[] = [
  { key: "pipeline", label: "Pipeline" },
  { key: "campanhas", label: "Campanhas" },
  { key: "mensagens", label: "Mensagens" },
];

function normalizarTexto(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function somenteDigitos(value: string) {
  return value.replace(/\D/g, "");
}

// Formata o telefone enquanto a pessoa digita: "11991234567" vira
// "(11) 99123-4567". Segue o mesmo padrao ja usado na importacao de
// clientes, so que de forma progressiva a cada tecla.
function formatarTelefoneDigitado(valorDigitado: string) {
  const digitos = somenteDigitos(valorDigitado).slice(0, 11);

  if (digitos.length === 0) return "";
  if (digitos.length <= 2) return `(${digitos}`;
  if (digitos.length <= 6) return `(${digitos.slice(0, 2)}) ${digitos.slice(2)}`;
  if (digitos.length <= 10) {
    return `(${digitos.slice(0, 2)}) ${digitos.slice(2, 6)}-${digitos.slice(6)}`;
  }
  return `(${digitos.slice(0, 2)}) ${digitos.slice(2, 7)}-${digitos.slice(7)}`;
}

// Mascara de valor em reais: os digitos digitados sao sempre lidos como
// centavos, entao "15000" vira "150,00" - o mesmo padrao de aplicativo de
// banco. Funciona bem mesmo colando um valor, sem depender da posicao do
// cursor.
function digitosParaReais(valorDigitado: string) {
  const digitos = somenteDigitos(valorDigitado).slice(0, 9);
  return Number(digitos || "0") / 100;
}

function formatarReaisExibicao(valor: number) {
  return (valor || 0).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function ValorInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="grid gap-2 text-sm font-medium text-slate-300">
      {label}
      <div className="relative">
        <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-sm font-semibold text-slate-500">
          R$
        </span>
        <input
          inputMode="numeric"
          value={formatarReaisExibicao(value)}
          onChange={(event) => onChange(digitosParaReais(event.target.value))}
          className="premium-input w-full pl-10"
        />
      </div>
    </label>
  );
}

// Busca tolerante: casa por texto (sem acento, sem caixa) e tambem por
// telefone ignorando pontuacao, para "(11) 94641-3388" e "11946413388"
// darem o mesmo resultado.
function filtrarPorBusca<T>(
  itens: T[],
  busca: string,
  obterTexto: (item: T) => string,
  obterTelefones: (item: T) => string = () => "",
) {
  const termo = normalizarTexto(busca).trim();
  const termoDigitos = somenteDigitos(busca);

  if (!termo && !termoDigitos) return itens;

  return itens.filter((item) => {
    if (termo && normalizarTexto(obterTexto(item)).includes(termo)) {
      return true;
    }

    if (termoDigitos.length >= 3) {
      const digitos = somenteDigitos(obterTelefones(item));
      if (digitos && digitos.includes(termoDigitos)) return true;
    }

    return false;
  });
}

function AvisoBusca({
  encontrados,
  exibidos,
  total,
  rotulo,
}: {
  encontrados: number;
  exibidos: number;
  total: number;
  rotulo: string;
}) {
  if (encontrados === 0) {
    return (
      <p className="text-xs leading-5 text-amber-200">
        Nenhum {rotulo} encontrado com esse termo. Tente parte do nome ou
        apenas os numeros do telefone.
      </p>
    );
  }

  if (encontrados > exibidos) {
    return (
      <p className="text-xs leading-5 text-slate-400">
        Mostrando {exibidos} de {encontrados} resultados. Digite mais letras
        para refinar.
      </p>
    );
  }

  return (
    <p className="text-xs leading-5 text-slate-400">
      {encontrados} de {total} exibidos.
    </p>
  );
}

function hojeInput() {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

function dataInput(value?: Date | string | null) {
  if (!value) return "";
  const date = new Date(value);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function dataFuturaEmDiasInput(dias: number) {
  const hoje = dataInput(new Date());
  const base = new Date(`${hoje}T12:00:00-03:00`);
  const alvo = new Date(
    base.getTime() + dias * 24 * 60 * 60 * 1000,
  );

  return dataInput(alvo);
}

type FilaContatoTipo = "atrasado" | "novo" | "hoje" | "sem_data";

type FilaContatoItem = {
  lead: MarketingLead;
  tipo: FilaContatoTipo;
  prioridade: number;
  label: string;
  detalhe: string;
  ordem: number;
};

function hojeSaoPauloInput() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function montarFilaContatoHoje(leads: MarketingLead[]): FilaContatoItem[] {
  const hoje = hojeSaoPauloInput();

  const itens = leads.flatMap<FilaContatoItem>((lead) => {
    if (lead.etapa !== "Novo" && lead.etapa !== "Aguardando resposta") {
      return [];
    }

    const dataProximoContato = lead.proximoContatoEm
      ? dataInput(lead.proximoContatoEm)
      : null;

    // Se existe uma data futura, o CRM respeita o combinado e nao incomoda
    // hoje. O lead reaparece automaticamente quando chegar o dia.
    if (dataProximoContato && dataProximoContato > hoje) {
      return [];
    }

    if (dataProximoContato && dataProximoContato < hoje) {
      return [{
        lead,
        tipo: "atrasado",
        prioridade: 0,
        label: "Atrasado",
        detalhe: `Retorno previsto para ${formatarData(lead.proximoContatoEm)}`,
        ordem: new Date(lead.proximoContatoEm!).getTime(),
      }];
    }

    if (lead.etapa === "Novo" && !dataProximoContato) {
      return [{
        lead,
        tipo: "novo",
        prioridade: 1,
        label: "Novo lead",
        detalhe: "Ainda precisa do primeiro acompanhamento",
        ordem: new Date(lead.createdAt).getTime(),
      }];
    }

    if (dataProximoContato === hoje) {
      return [{
        lead,
        tipo: "hoje",
        prioridade: 2,
        label: "Retorno hoje",
        detalhe: "Follow-up programado para hoje",
        ordem: new Date(lead.proximoContatoEm!).getTime(),
      }];
    }

    // Um lead em Aguardando resposta sem proxima data e um ponto cego.
    // Ele fica visivel ate que seja agendado um retorno, agendado,
    // convertido ou perdido.
    return [{
      lead,
      tipo: "sem_data",
      prioridade: 3,
      label: "Sem retorno",
      detalhe: "Aguardando resposta sem próximo contato programado",
      ordem: new Date(lead.createdAt).getTime(),
    }];
  });

  return itens.sort((a, b) => {
    if (a.prioridade !== b.prioridade) {
      return a.prioridade - b.prioridade;
    }

    return a.ordem - b.ordem;
  });
}

function contarTentativasSemResposta(lead: MarketingLead) {
  return lead.interacoes.filter((interacao) => {
    const descricao = normalizarTexto(interacao.descricao || "");

    return (
      interacao.tipo === "Tentativa sem resposta" ||
      descricao.includes("resultado do contato: nao respondeu")
    );
  }).length;
}

function calcularResumo(leads: MarketingLead[], campanhas: MarketingCampanha[]): MarketingResumo {
  const leadsConvertidos = leads.filter((lead) => lead.etapa === "Convertido").length;
  const leadsPerdidos = leads.filter((lead) => lead.etapa === "Perdido").length;
  const leadsAtivos = leads.filter((lead) => lead.etapa !== "Convertido" && lead.etapa !== "Perdido").length;

  // Agora este numero representa trabalho real para hoje:
  // atrasados + novos + retornos de hoje + aguardando sem data.
  // Follow-up futuro nao entra antes da hora.
  const leadsPendentesDeAcao = montarFilaContatoHoje(leads).length;
  const avaliacoesAgendadas = leads.filter((lead) => lead.agendamentoId && lead.etapa !== "Perdido").length;
  const pipelineTotal = leads.reduce((acc, lead) => acc + lead.valorPrevisto, 0);
  const pipelineAtivo = leads
    .filter((lead) => lead.etapa !== "Perdido" && lead.etapa !== "Convertido")
    .reduce((acc, lead) => acc + lead.valorPrevisto, 0);
  const investimentoTotal = campanhas.reduce((acc, campanha) => acc + campanha.investimento, 0);
  const custoRealTotal = campanhas.reduce((acc, campanha) => acc + campanha.metricas.custoReal, 0);
  const clientesAtribuidos = campanhas.reduce((acc, campanha) => acc + campanha.metricas.clientes, 0);
  const receitaRastreada = campanhas.reduce((acc, campanha) => acc + campanha.metricas.receitaBruta, 0);
  const receitaLiquida = campanhas.reduce((acc, campanha) => acc + campanha.metricas.receitaLiquida, 0);

  // So entram nessa conta os leads que vieram de clique de anuncio (tem
  // codigo de atendimento) - e exatamente o universo que a pergunta "quantos
  // codigos gerados viram conversa de verdade" precisa medir.
  const leadsComCodigo = leads.filter((lead) => Boolean(lead.codigoAtendimento));
  const leadsChamaramWhatsapp = leadsComCodigo.filter(
    (lead) => lead.chamouWhatsapp === "Chamou",
  ).length;

  return {
    totalLeads: leads.length,
    leadsAtivos,
    leadsPendentesDeAcao,
    leadsConvertidos,
    leadsPerdidos,
    avaliacoesAgendadas,
    pipelineTotal,
    pipelineAtivo,
    ticketMedioPrevisto: leads.length > 0 ? pipelineTotal / leads.length : 0,
    campanhasAtivas: campanhas.filter((campanha) => campanha.status === "Ativa").length,
    investimentoTotal,
    custoRealTotal,
    custoPorCliente: clientesAtribuidos > 0 ? custoRealTotal / clientesAtribuidos : 0,
    taxaConversao: leads.length > 0 ? (leadsConvertidos / leads.length) * 100 : 0,
    receitaRastreada,
    receitaLiquida,
    resultadoMarketing: receitaLiquida - custoRealTotal,
    leadsComCodigo: leadsComCodigo.length,
    leadsChamaramWhatsapp,
    taxaChamouWhatsapp:
      leadsComCodigo.length > 0
        ? (leadsChamaramWhatsapp / leadsComCodigo.length) * 100
        : null,
  };
}

function getOrigemLabel(value?: string | null) {
  return value?.trim() || "Origem não informada";
}

function getInitials(name: string) {
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((part) => part[0]?.toUpperCase()).join("") || "SR";
}

function isLeadAberto(lead: MarketingLead) {
  return lead.etapa !== "Convertido" && lead.etapa !== "Perdido";
}

function followUpAtrasado(lead: MarketingLead) {
  if (!lead.proximoContatoEm || !isLeadAberto(lead)) return false;
  const limite = new Date();
  limite.setHours(23, 59, 59, 999);
  return new Date(lead.proximoContatoEm) < limite;
}

function gerarCsv(leads: MarketingLead[]) {
  const header = [
    "Nome",
    "Telefone",
    "Origem",
    "Campanha",
    "Interesse",
    "Etapa",
    "Valor previsto",
    "Receita rastreada",
    "Último contato",
    "Próximo contato",
    "Criado em",
    "Observações",
  ];
  const rows = leads.map((lead) => [
    lead.nome,
    lead.telefone || "",
    lead.origem || "",
    lead.campanha?.nome || "",
    lead.interesse || "",
    lead.etapa,
    String(lead.valorPrevisto).replace(".", ","),
    String(lead.receitaRastreada).replace(".", ","),
    lead.ultimoContatoEm ? formatarDataHora(lead.ultimoContatoEm) : "",
    lead.proximoContatoEm ? formatarData(lead.proximoContatoEm) : "",
    formatarData(lead.createdAt),
    lead.observacoes || "",
  ]);

  return [header, ...rows]
    .map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(";"))
    .join("\n");
}

function baixarCsv(leads: MarketingLead[]) {
  const blob = new Blob([gerarCsv(leads)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "crm-comercial-studio-realcar.csv";
  anchor.click();
  URL.revokeObjectURL(url);
}

export default function MarketingClient({
  diasEsfriarReativacao = 7,
  sinalPadrao = 30,
  leads,
  campanhas,
  procedimentosInteresse,
  clientes,
  contas,
  receitasSemCampanha,
  itensReceita = [],
  movimentosCampanha,
  profissionais,
  servicos,
  motivosPerda,
  podeGerenciarMarketing,
  podeGerenciarAgenda,
  vinculosClique = {},
  contatosParaConfirmar = [],
}: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [tab, setTab] = useState<TabKey>("pipeline");
  const [pipelineModo, setPipelineModo] =
    useState<"ativos" | "encerrados">("ativos");
  const [filaHojeAberta, setFilaHojeAberta] = useState(false);
  const [leadModal, setLeadModal] = useState(false);
  // Botao "Lead do Instagram" (anuncio clique pro WhatsApp).
  const [leadInstagramAberto, setLeadInstagramAberto] = useState(false);
  const [leadEditando, setLeadEditando] = useState<MarketingLead | null>(null);
  const [conflitoTelefone, setConflitoTelefone] = useState<ConflitoTelefoneLead | null>(null);
  const [campanhaModal, setCampanhaModal] = useState(false);
  const [campanhaEditando, setCampanhaEditando] = useState<MarketingCampanha | null>(null);
  const [leadTrocandoCliente, setLeadTrocandoCliente] = useState<MarketingLead | null>(null);
  const [mensagemModal, setMensagemModal] = useState<MarketingLead | null>(null);
  const [detalhesModal, setDetalhesModal] = useState<MarketingLead | null>(null);
  const [agendamentoModal, setAgendamentoModal] = useState<MarketingLead | null>(null);
  const [leadPerdaModal, setLeadPerdaModal] =
    useState<MarketingLead | null>(null);
  const [busca, setBusca] = useState("");
  const [etapaFiltro, setEtapaFiltro] = useState("todas");
  const [origemFiltro, setOrigemFiltro] = useState("todas");
  // Filtro por campanha: so quem veio de clique pago daquela campanha.
  const [campanhaFiltro, setCampanhaFiltro] = useState("todas");
  const [erro, setErro] = useState<string | null>(null);
  const [leadAcaoRapidaId, setLeadAcaoRapidaId] =
    useState<number | null>(null);

  useEffect(() => {
    if (detalhesModal) {
      const atualizado = leads.find((lead) => lead.id === detalhesModal.id);
      if (atualizado && atualizado !== detalhesModal) setDetalhesModal(atualizado);
    }
    if (mensagemModal) {
      const atualizado = leads.find((lead) => lead.id === mensagemModal.id);
      if (atualizado && atualizado !== mensagemModal) setMensagemModal(atualizado);
    }
    if (agendamentoModal) {
      const atualizado = leads.find((lead) => lead.id === agendamentoModal.id);
      if (atualizado && atualizado !== agendamentoModal) setAgendamentoModal(atualizado);
    }
  }, [leads, detalhesModal, mensagemModal, agendamentoModal]);

  const resumo = useMemo(() => calcularResumo(leads, campanhas), [campanhas, leads]);

  const resumoMotivosPerda = useMemo(() => {
    const perdidos = leads.filter(
      (lead) => lead.etapa === "Perdido",
    );

    const contagem = new Map<string, number>();

    for (const lead of perdidos) {
      const motivo =
        lead.motivoPerda?.trim() ||
        "Sem motivo informado";

      contagem.set(
        motivo,
        (contagem.get(motivo) || 0) + 1,
      );
    }

    const itens = Array.from(contagem.entries())
      .map(([motivo, quantidade]) => ({
        motivo,
        quantidade,
        percentual:
          perdidos.length > 0
            ? (quantidade / perdidos.length) * 100
            : 0,
      }))
      .sort((a, b) => b.quantidade - a.quantidade)
      .slice(0, 5);

    return {
      total: perdidos.length,
      itens,
    };
  }, [leads]);

  const filaContatoHoje = useMemo(
    () => montarFilaContatoHoje(leads),
    [leads],
  );

  const resumoFilaHoje = useMemo(() => {
    return {
      atrasados: filaContatoHoje.filter((item) => item.tipo === "atrasado").length,
      novos: filaContatoHoje.filter((item) => item.tipo === "novo").length,
      hoje: filaContatoHoje.filter((item) => item.tipo === "hoje").length,
      semData: filaContatoHoje.filter((item) => item.tipo === "sem_data").length,
    };
  }, [filaContatoHoje]);

  const origens = useMemo(() => {
    const valores = new Set(leads.map((lead) => lead.origem).filter((item): item is string => Boolean(item)));
    return Array.from(valores).sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [leads]);

  const buscaGlobalAtiva =
    busca.trim().length > 0;

  const etapasPipelineVisiveis = useMemo(() => {
    // Enquanto existe uma busca, ela ignora a separacao operacional
    // Ativos / Encerrados. A pesquisa precisa localizar qualquer lead.
    if (buscaGlobalAtiva) {
      return LEAD_ETAPAS;
    }

    return LEAD_ETAPAS.filter((etapa) => {
      const encerrada =
        etapa.value === "Convertido" ||
        etapa.value === "Perdido";

      return pipelineModo === "encerrados"
        ? encerrada
        : !encerrada;
    });
  }, [buscaGlobalAtiva, pipelineModo]);

  const leadsFiltrados = useMemo(() => {
    const termo = normalizarTexto(busca.trim());

    return leads.filter((lead) => {
      const textoBusca = normalizarTexto(
        `${lead.nome} ${lead.telefone || ""} ${lead.origem || ""} ${lead.interesse || ""} ${lead.campanha?.nome || ""} ${lead.observacoes || ""} ${lead.codigoAtendimento || ""} ${lead.codigosExtras || ""}`,
      );
      const matchesBusca = !termo || textoBusca.includes(termo);
      const matchesEtapa =
        etapaFiltro === "todas" ||
        lead.etapa === etapaFiltro;
      const matchesOrigem =
        origemFiltro === "todas" ||
        lead.origem === origemFiltro;
      const matchesCampanha =
        campanhaFiltro === "todas" ||
        (lead.cliquePago && String(lead.campanhaId ?? "") === campanhaFiltro);

      const encerrado =
        lead.etapa === "Convertido" ||
        lead.etapa === "Perdido";

      const matchesModo =
        termo.length > 0
          ? true
          : pipelineModo === "encerrados"
            ? encerrado
            : !encerrado;

      return (
        matchesBusca &&
        matchesEtapa &&
        matchesOrigem &&
        matchesCampanha &&
        matchesModo
      );
    });
  }, [
    busca,
    campanhaFiltro,
    etapaFiltro,
    leads,
    origemFiltro,
    pipelineModo,
  ]);

  const leadsPorEtapa = useMemo(() => {
    const resultado = etapasPipelineVisiveis.map(
      (etapa) => ({
        ...etapa,
        leads: leadsFiltrados.filter(
          (lead) => lead.etapa === etapa.value,
        ),
      }),
    );

    // Na busca global nao faz sentido mostrar quatro colunas vazias.
    // Exibe apenas as etapas onde existe algum resultado.
    return buscaGlobalAtiva
      ? resultado.filter(
          (etapa) => etapa.leads.length > 0,
        )
      : resultado;
  }, [
    buscaGlobalAtiva,
    etapasPipelineVisiveis,
    leadsFiltrados,
  ]);

  function executar(tarefa: () => Promise<void>) {
    setErro(null);
    startTransition(async () => {
      try {
        await tarefa();
        router.refresh();
      } catch (error) {
        setErro(error instanceof Error ? error.message : "Não foi possível concluir a operação.");
      }
    });
  }

  // Lead recem-salvo no formato da lista, para abrir o agendamento na hora
  // (a lista atualiza logo depois e troca pelos dados completos).
  function leadParaAgendar(base: Lead): MarketingLead {
    return {
      ...base,
      cliente: null,
      agendamento: null,
      campanha: null,
      interacoes: [],
      receitaRastreada: 0,
      cliquePago: false,
    };
  }

  function salvarLead(dados: LeadFormData, agendar = false) {
    executar(async () => {
      if (leadEditando) {
        const editado = leadEditando;
        await atualizarLead({ ...dados, id: editado.id });
        setLeadModal(false);
        setLeadEditando(null);
        if (agendar) {
          setAgendamentoModal({
            ...editado,
            nome: dados.nome.trim() || editado.nome,
            telefone: dados.telefone || null,
            interesse: dados.interesse || null,
          });
        }
        return;
      }

      const verificacao = await verificarTelefoneLead(dados.telefone);
      if (verificacao.clienteExistente || verificacao.leadAtivo) {
        setConflitoTelefone({
          dados,
          agendar,
          clienteExistente: verificacao.clienteExistente,
          leadAtivo: verificacao.leadAtivo,
        });
        return;
      }

      const criado = await criarLead(dados);
      setLeadModal(false);
      setLeadEditando(null);
      if (agendar && criado) setAgendamentoModal(leadParaAgendar(criado));
    });
  }

  function resolverConflitoTelefone(resolucao: "vincular" | "pessoa_diferente") {
    const conflito = conflitoTelefone;
    if (!conflito) return;

    executar(async () => {
      const criado = await criarLead({
        ...conflito.dados,
        resolucaoTelefone: resolucao,
        clienteIdVinculo: resolucao === "vincular" ? conflito.clienteExistente?.id || null : null,
      });
      setConflitoTelefone(null);
      setLeadModal(false);
      setLeadEditando(null);
      if (conflito.agendar && criado) setAgendamentoModal(leadParaAgendar(criado));
    });
  }

  function editarLead(lead: MarketingLead) {
    setDetalhesModal(null);
    setLeadEditando(lead);
    setLeadModal(true);
  }

  function confirmarTrocaCliente(clienteId: number) {
    if (!leadTrocandoCliente) return;

    executar(async () => {
      await vincularLeadAOutroCliente(leadTrocandoCliente.id, clienteId);
      setLeadTrocandoCliente(null);
    });
  }

  function abrirEdicaoCampanha(campanha: MarketingCampanha) {
    setCampanhaEditando(campanha);
    setCampanhaModal(true);
  }

  function salvarCampanha(dados: CampanhaFormData) {
    executar(async () => {
      if (campanhaEditando) {
        await atualizarCampanha({ ...dados, id: campanhaEditando.id });
      } else {
        await criarCampanha(dados);
      }
      setCampanhaModal(false);
    });
  }

  function alterarChamouWhatsapp(id: number, valor: "Chamou" | "Não chamou" | "A verificar") {
    executar(async () => {
      await atualizarChamouWhatsapp(id, valor);
    });
  }

  function alterarEtapa(id: number, etapa: LeadEtapa) {
    if (etapa === "Perdido") {
      const lead = leads.find(
        (item) => item.id === id,
      );

      if (!lead) {
        setErro("Lead não encontrado.");
        return;
      }

      setLeadPerdaModal(lead);
      return;
    }

    if (etapa === "Convertido") {
      const confirmar = window.confirm(
        "Marcar como convertido? O sistema irá vincular o lead a um cliente existente pelo telefone ou criar o cliente sem duplicar cadastro.",
      );
      if (!confirmar) return;
    }

    executar(async () => {
      await atualizarEtapaLead(id, etapa);
    });
  }

  function confirmarPerdaLead(
    motivo: string,
    detalhe?: string,
  ) {
    const lead = leadPerdaModal;

    if (!lead) return;

    executar(async () => {
      await marcarLeadPerdido(
        lead.id,
        motivo,
      );

      if (detalhe?.trim()) {
        await registrarObservacaoLead(
          lead.id,
          `Detalhe da perda: ${detalhe.trim()}`,
        );
      }

      setLeadPerdaModal(null);
    });
  }

  function converterLead(id: number) {
    if (!window.confirm("Converter este lead em cliente? Cadastros existentes serão reutilizados quando o telefone coincidir.")) return;
    executar(async () => {
      await converterLeadEmCliente(id);
    });
  }

  function removerLead(id: number) {
    if (!window.confirm("Deseja excluir este lead? O cliente e o agendamento vinculados não serão excluídos.")) return;
    executar(async () => {
      await excluirLead(id);
      if (detalhesModal?.id === id) setDetalhesModal(null);
    });
  }

  function removerCampanha(id: number) {
    if (!window.confirm("Excluir esta campanha sem vínculos? Campanhas com clientes, leads, receitas ou custos devem ser pausadas ou finalizadas.")) return;
    executar(async () => {
      await excluirCampanha(id);
    });
  }
  function programarRetornoRapido(
    lead: MarketingLead,
    dias: number,
  ) {
    setErro(null);
    setLeadAcaoRapidaId(lead.id);

    startTransition(async () => {
      try {
        const dataRetorno = dataFuturaEmDiasInput(dias);

        // Grava primeiro a data escolhida.
        // Se o lead estiver em Novo, a automacao de mudanca de etapa
        // encontrara essa data e nao criara outro D+2.
        await definirProximoContatoLead(
          lead.id,
          dataRetorno,
        );

        if (lead.etapa === "Novo") {
          await atualizarEtapaLead(
            lead.id,
            "Aguardando resposta",
          );
        }

        router.refresh();
      } catch (error) {
        setErro(
          error instanceof Error
            ? error.message
            : "Não foi possível programar o retorno.",
        );
      } finally {
        setLeadAcaoRapidaId(null);
      }
    });
  }

  function registrarResultadoRapido(
    lead: MarketingLead,
    resultado: string,
    dias: number,
    houveResposta: boolean,
  ) {
    setErro(null);
    setLeadAcaoRapidaId(lead.id);

    startTransition(async () => {
      try {
        await registrarResultadoContatoLead({
          leadId: lead.id,
          resultado,
          proximoContato: dataFuturaEmDiasInput(dias),
          houveResposta,
        });

        router.refresh();
      } catch (error) {
        setErro(
          error instanceof Error
            ? error.message
            : "Não foi possível registrar o resultado do contato.",
        );
      } finally {
        setLeadAcaoRapidaId(null);
      }
    });
  }

  function encerrarSemRespostaRapido(lead: MarketingLead) {
    const tentativas = contarTentativasSemResposta(lead);

    if (tentativas < 3) return;

    const confirmar = window.confirm(
      `Este lead já teve ${tentativas} tentativa(s) sem resposta. Encerrar como Perdido por "Sem resposta"?`,
    );

    if (!confirmar) return;

    executar(async () => {
      await marcarLeadPerdido(lead.id, "Sem resposta");
    });
  }

  return (
    <>
      <div className="space-y-6 pb-20 lg:pb-0">
        <section className="premium-card relative overflow-hidden p-6 sm:p-8">
          <div className="absolute -right-16 -top-20 size-72 rounded-full bg-fuchsia-500/16 blur-3xl" />
          <div className="absolute -bottom-24 left-16 size-72 rounded-full bg-cyan-400/10 blur-3xl" />

          <div className="relative flex flex-col gap-6 xl:flex-row xl:items-end xl:justify-between">
            <div className="max-w-3xl">
              <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-white/[0.10] bg-white/[0.06] px-3 py-1 text-xs font-medium text-violet-200">
                <Target className="size-3.5" />
                CRM comercial integrado
              </div>
              <h1 className="premium-title">Marketing & Comercial</h1>
              <p className="premium-subtitle">
                Acompanhe o lead desde a entrada até o contato, avaliação, agendamento e conversão, com histórico e vínculo real com clientes e agenda.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-3 xl:min-w-[34rem]">
              <HeroMetric label="Pipeline ativo" value={formatarMoeda(resumo.pipelineAtivo)} icon={TrendingUp} />
              <HeroMetric label="Conversão" value={`${resumo.taxaConversao.toFixed(1)}%`} icon={Target} />
              <HeroMetric label="Receita rastreada" value={formatarMoeda(resumo.receitaRastreada)} icon={DollarSign} />
            </div>
          </div>
        </section>

        {erro ? (
          <section className="flex items-start gap-3 rounded-3xl border border-rose-300/20 bg-rose-400/10 p-4 text-sm text-rose-100">
            <AlertTriangle className="mt-0.5 size-5 shrink-0" />
            <div className="flex-1">{erro}</div>
            <button type="button" onClick={() => setErro(null)} className="rounded-xl p-1 hover:bg-white/10" aria-label="Fechar aviso">
              <X className="size-4" />
            </button>
          </section>
        ) : null}

        {/* Fila operacional calculada automaticamente com os dados que o CRM
            ja possui. Follow-up futuro so aparece no dia correto. */}
        <section className="space-y-3">
          <button
            type="button"
            onClick={() => setFilaHojeAberta((aberta) => !aberta)}
            className={`flex w-full flex-col gap-3 rounded-3xl border p-4 text-left transition sm:flex-row sm:items-center sm:justify-between sm:p-5 ${
              resumo.leadsPendentesDeAcao > 0
                ? "border-amber-300 bg-amber-50 hover:bg-amber-100"
                : "border-emerald-300 bg-emerald-50 hover:bg-emerald-100"
            }`}
          >
            <div className="flex items-center gap-3">
              <div
                className={`flex size-11 shrink-0 items-center justify-center rounded-2xl ${
                  resumo.leadsPendentesDeAcao > 0
                    ? "bg-amber-100 text-amber-700"
                    : "bg-emerald-100 text-emerald-700"
                }`}
              >
                <Target className="size-5" />
              </div>

              <div>
                <p className="text-xs font-bold uppercase tracking-[0.12em] text-slate-700">
                  Com quem falar hoje
                </p>

                {resumo.leadsPendentesDeAcao > 0 ? (
                  <p className="mt-0.5 text-sm font-medium text-slate-700">
                    {resumoFilaHoje.atrasados > 0
                      ? `${resumoFilaHoje.atrasados} atrasado(s) · `
                      : ""}
                    {resumoFilaHoje.novos > 0
                      ? `${resumoFilaHoje.novos} novo(s) · `
                      : ""}
                    {resumoFilaHoje.hoje > 0
                      ? `${resumoFilaHoje.hoje} retorno(s) hoje · `
                      : ""}
                    {resumoFilaHoje.semData > 0
                      ? `${resumoFilaHoje.semData} sem retorno agendado`
                      : ""}
                  </p>
                ) : (
                  <p className="mt-0.5 text-sm font-medium text-emerald-800">
                    Nenhum contato pendente para hoje.
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 sm:justify-end">
              <span
                className={`text-xs font-semibold ${
                  resumo.leadsPendentesDeAcao > 0
                    ? "text-amber-800"
                    : "text-emerald-800"
                }`}
              >
                {filaHojeAberta ? "Fechar fila" : "Ver fila"}
              </span>

              <span
                className={`text-3xl font-bold ${
                  resumo.leadsPendentesDeAcao > 0
                    ? "text-amber-950"
                    : "text-emerald-950"
                }`}
              >
                {resumo.leadsPendentesDeAcao}
              </span>
            </div>
          </button>

          {filaHojeAberta ? (
            <div className="rounded-3xl border border-white/[0.10] bg-white/[0.045] p-3 sm:p-4">
              <div className="mb-3 flex items-center justify-between gap-3 px-1">
                <div>
                  <h2 className="text-sm font-bold text-white">
                    Fila automática de hoje
                  </h2>
                  <p className="mt-1 text-xs leading-5 text-slate-500">
                    A ordem é: atrasados, novos leads, retornos de hoje e contatos sem próxima data.
                  </p>
                </div>

                <span className="rounded-full border border-white/[0.10] bg-white/[0.06] px-3 py-1 text-xs font-bold text-slate-300">
                  {filaContatoHoje.length}
                </span>
              </div>

              {filaContatoHoje.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-emerald-300/20 bg-emerald-400/[0.06] p-6 text-center">
                  <CheckCircle2 className="mx-auto size-7 text-emerald-300" />
                  <p className="mt-3 text-sm font-semibold text-emerald-950">
                    Tudo em dia.
                  </p>
                  <p className="mt-1 text-xs text-emerald-200/60">
                    O CRM não encontrou nenhum contato que precise de ação hoje.
                  </p>
                </div>
              ) : (
                <div className="grid gap-2">
                  {filaContatoHoje.map((item, index) => {
                    const tentativasSemResposta =
                      contarTentativasSemResposta(item.lead);

                    const badgeClass =
                      item.tipo === "atrasado"
                        ? "border-rose-300/20 bg-rose-400/10 text-rose-200"
                        : item.tipo === "novo"
                          ? "border-violet-300/20 bg-violet-400/10 text-violet-200"
                          : item.tipo === "hoje"
                            ? "border-amber-300/20 bg-amber-400/10 text-amber-200"
                            : "border-slate-300/15 bg-white/[0.06] text-slate-300";

                    return (
                      <article
                        key={item.lead.id}
                        className="rounded-2xl border border-white/[0.08] bg-[#20283b]/72 p-3 sm:p-4"
                      >
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                          <button
                            type="button"
                            onClick={() => setDetalhesModal(item.lead)}
                            className="min-w-0 flex-1 text-left"
                          >
                            <div className="flex items-start gap-3">
                              <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-white/[0.07] text-xs font-black text-slate-300">
                                {index + 1}
                              </span>

                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <h3 className="truncate text-sm font-bold text-white">
                                    {item.lead.nome}
                                  </h3>

                                  <span
                                    className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${badgeClass}`}
                                  >
                                    {item.label}
                                  </span>
                                </div>

                                <p className="mt-1 text-xs text-slate-400">
                                  {item.detalhe}
                                </p>

                                <p className="mt-1 truncate text-[11px] text-slate-500">
                                  {item.lead.interesse || "Interesse não informado"}
                                  {" · "}
                                  {item.lead.etapa}
                                </p>

                                {tentativasSemResposta > 0 ? (
                                  <span
                                    className={`mt-2 inline-flex rounded-full border px-2 py-1 text-[10px] font-bold ${
                                      tentativasSemResposta >= 3
                                        ? "border-rose-300 bg-rose-50 text-rose-800"
                                        : "border-slate-200 bg-slate-50 text-slate-600"
                                    }`}
                                  >
                                    {tentativasSemResposta} tentativa(s) sem resposta
                                  </span>
                                ) : null}
                              </div>
                            </div>
                          </button>

                          <div className="grid gap-2 sm:min-w-[21rem]">
                            <div
                              className={`grid gap-2 ${
                                podeGerenciarAgenda
                                  ? "grid-cols-3"
                                  : "grid-cols-2"
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => setMensagemModal(item.lead)}
                                className="rounded-xl border border-emerald-300 bg-emerald-50 px-2 py-2 text-xs font-bold text-emerald-800 transition hover:bg-emerald-100"
                              >
                                WhatsApp
                              </button>

                              {podeGerenciarAgenda ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setAgendamentoModal(item.lead)
                                  }
                                  className="rounded-xl border border-cyan-300 bg-cyan-50 px-2 py-2 text-xs font-bold text-cyan-800 transition hover:bg-cyan-200"
                                >
                                  Agendar
                                </button>
                              ) : null}

                              <button
                                type="button"
                                onClick={() => setDetalhesModal(item.lead)}
                                className="rounded-xl border border-slate-200 bg-white px-2 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
                              >
                                Detalhes
                              </button>
                            </div>

                            <div>
                              <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.08em] text-slate-500">
                                Resultado do contato
                              </p>

                              <div className="grid grid-cols-2 gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    registrarResultadoRapido(
                                      item.lead,
                                      "Não respondeu. Novo retorno programado para o dia seguinte.",
                                      1,
                                      false,
                                    )
                                  }
                                  disabled={isPending}
                                  className="rounded-xl border border-slate-200 bg-slate-50 px-2 py-2 text-[11px] font-bold text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  Não respondeu
                                  <span className="ml-1 font-medium text-slate-500">
                                    +1d
                                  </span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() =>
                                    registrarResultadoRapido(
                                      item.lead,
                                      "Cliente está pesquisando preços antes de decidir.",
                                      2,
                                      true,
                                    )
                                  }
                                  disabled={isPending}
                                  className="rounded-xl border border-violet-200 bg-violet-50 px-2 py-2 text-[11px] font-bold text-violet-800 transition hover:bg-violet-100 disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  Pesquisando preço
                                  <span className="ml-1 font-medium text-violet-600">
                                    +2d
                                  </span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() =>
                                    registrarResultadoRapido(
                                      item.lead,
                                      "Cliente informou que vai pensar antes de decidir.",
                                      2,
                                      true,
                                    )
                                  }
                                  disabled={isPending}
                                  className="rounded-xl border border-blue-200 bg-blue-50 px-2 py-2 text-[11px] font-bold text-blue-800 transition hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  Vai pensar
                                  <span className="ml-1 font-medium text-blue-600">
                                    +2d
                                  </span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() =>
                                    registrarResultadoRapido(
                                      item.lead,
                                      "Cliente pediu mais tempo antes de um novo contato.",
                                      3,
                                      true,
                                    )
                                  }
                                  disabled={isPending}
                                  className="rounded-xl border border-amber-200 bg-amber-50 px-2 py-2 text-[11px] font-bold text-amber-900 transition hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  Mais tempo
                                  <span className="ml-1 font-medium text-amber-700">
                                    +3d
                                  </span>
                                </button>
                              </div>

                              {tentativasSemResposta >= 3 ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    encerrarSemRespostaRapido(item.lead)
                                  }
                                  disabled={isPending}
                                  className="mt-2 w-full rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-[11px] font-bold text-rose-800 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  Encerrar como sem resposta
                                </button>
                              ) : null}
                            </div>

                            {leadAcaoRapidaId === item.lead.id && isPending ? (
                              <p className="text-[11px] font-semibold text-violet-700">
                                Salvando resultado...
                              </p>
                            ) : (
                              <p className="text-[11px] leading-4 text-slate-500">
                                O CRM registra o motivo e programa sozinho quando este lead deve voltar para sua fila.
                              </p>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          ) : null}
        </section>

        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          <ResumoCard title="Leads ativos" value={String(resumo.leadsAtivos)} detail={`${resumo.totalLeads} oportunidade(s) no total`} icon={UsersRound} />
          <ResumoCard title="Avaliações vinculadas" value={String(resumo.avaliacoesAgendadas)} detail="Agendamentos originados pelo CRM" icon={CalendarClock} />
          <ResumoCard title="Convertidos" value={String(resumo.leadsConvertidos)} detail={`${resumo.leadsPerdidos} perdido(s)`} icon={UserCheck} />
          <ResumoCard title="Campanhas ativas" value={String(resumo.campanhasAtivas)} detail={`Custo real: ${formatarMoeda(resumo.custoRealTotal)}`} icon={Megaphone} />
          <ResumoCard
            title="Chamou no WhatsApp"
            value={
              resumo.taxaChamouWhatsapp === null
                ? "—"
                : `${resumo.taxaChamouWhatsapp.toFixed(0)}%`
            }
            detail={
              resumo.leadsComCodigo === 0
                ? "Nenhum lead de anúncio ainda"
                : `${resumo.leadsChamaramWhatsapp} de ${resumo.leadsComCodigo} código(s) confirmados`
            }
            icon={MessageCircle}
          />
        </section>

        {tab === "pipeline" &&
        pipelineModo === "encerrados" &&
        resumoMotivosPerda.total > 0 ? (
          <section className="rounded-3xl border border-rose-200 bg-rose-50 p-4 sm:p-5">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.12em] text-rose-700">
                  Motivos de perda
                </p>

                <h2 className="mt-1 text-lg font-bold text-slate-900">
                  Por que estamos perdendo oportunidades?
                </h2>

                <p className="mt-1 text-sm text-slate-600">
                  Baseado nos {resumoMotivosPerda.total} lead(s) encerrados como perdidos.
                </p>
              </div>

              <span className="w-fit rounded-full border border-rose-200 bg-white px-3 py-1.5 text-sm font-bold text-rose-800">
                {resumoMotivosPerda.total} perdido(s)
              </span>
            </div>

            <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
              {resumoMotivosPerda.itens.map(
                (item, index) => (
                  <div
                    key={item.motivo}
                    className="rounded-2xl border border-rose-100 bg-white p-3 shadow-sm"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-rose-100 text-xs font-black text-rose-700">
                        {index + 1}
                      </span>

                      <span className="text-sm font-black text-rose-800">
                        {item.percentual.toFixed(0)}%
                      </span>
                    </div>

                    <p className="mt-3 line-clamp-2 text-sm font-bold text-slate-800">
                      {item.motivo}
                    </p>

                    <p className="mt-1 text-xs text-slate-500">
                      {item.quantidade} oportunidade(s)
                    </p>
                  </div>
                ),
              )}
            </div>

            <p className="mt-3 text-xs leading-5 text-slate-500">
              A partir de agora, usar os motivos padronizados deixará este relatório cada vez mais confiável.
            </p>
          </section>
        ) : null}

        <section className="premium-card-soft p-4 md:p-5">
          <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
            <div className="grid gap-3 lg:grid-cols-[1.3fr_0.8fr_0.8fr_1fr] xl:min-w-0 xl:flex-1">
              <label className="relative">
                <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-slate-500" />
                <input
                  value={busca}
                  onChange={(event) => {
                    setBusca(event.target.value);
                    setEtapaFiltro("todas");
                  }}
                  placeholder="Buscar em todos os leads, ativos ou encerrados"
                  className="premium-input h-11 w-full pl-11"
                />
              </label>

              <label className="relative">
                <Filter className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-slate-500" />
                <select value={etapaFiltro} onChange={(event) => setEtapaFiltro(event.target.value)} className="premium-input h-11 w-full bg-[#1d2437] pl-11">
                  <option value="todas">
                    {pipelineModo === "ativos"
                      ? "Todas as etapas ativas"
                      : "Todos os encerrados"}
                  </option>
                  {etapasPipelineVisiveis.map((etapa) => (
                    <option
                      key={etapa.value}
                      value={etapa.value}
                    >
                      {etapa.label}
                    </option>
                  ))}
                </select>
              </label>

              <select value={origemFiltro} onChange={(event) => setOrigemFiltro(event.target.value)} className="premium-input h-11 w-full bg-[#1d2437]">
                <option value="todas">Todas as origens</option>
                {origens.map((origem) => <option key={origem} value={origem}>{origem}</option>)}
              </select>

              <select
                value={campanhaFiltro}
                onChange={(event) => setCampanhaFiltro(event.target.value)}
                title="Mostra só quem veio de clique pago desta campanha (sem o orgânico)"
                className="premium-input h-11 w-full bg-[#1d2437]"
              >
                <option value="todas">Todas as campanhas</option>
                {campanhas.map((campanha) => (
                  <option key={campanha.id} value={String(campanha.id)}>
                    {campanha.nome} · só anúncio
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row">
              <Button type="button" variant="outline" onClick={() => baixarCsv(leadsFiltrados)} disabled={leadsFiltrados.length === 0}>Exportar CSV</Button>
              <Link
                href="/marketing/google-ads"
                className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 shadow-sm hover:border-violet-200 hover:bg-violet-50 hover:text-violet-800"
              >
                Conversões Google Ads
              </Link>
              <Link
                href="/marketing/gasto-google-ads"
                className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 shadow-sm hover:border-violet-200 hover:bg-violet-50 hover:text-violet-800"
              >
                Gasto Google Ads
              </Link>
              <Link
                href="/marketing/reativacao"
                className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-violet-200 bg-violet-50 px-4 text-sm font-semibold text-violet-700 shadow-sm hover:border-violet-300 hover:bg-violet-100"
              >
                Reativar perdidos
              </Link>
              {podeGerenciarMarketing ? (
                <>
                  <Button type="button" variant="outline" onClick={() => setCampanhaModal(true)}><Megaphone className="size-4" /> Campanha</Button>
                  <Button type="button" variant="outline" onClick={() => setLeadInstagramAberto(true)}><Plus className="size-4" /> Lead do Instagram</Button>
                  <Button type="button" onClick={() => { setLeadEditando(null); setLeadModal(true); }}><Plus className="size-4" /> Novo lead</Button>
                </>
              ) : null}
            </div>
          </div>
        </section>

        <section className="flex gap-2 overflow-x-auto rounded-3xl border border-white/[0.10] bg-white/[0.055] p-2 scrollbar-premium">
          {tabs.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={`min-w-fit rounded-2xl px-4 py-2 text-sm font-semibold transition ${tab === item.key ? "bg-white/[0.14] text-white shadow-lg shadow-black/10" : "text-slate-400 hover:bg-white/[0.08] hover:text-slate-100"}`}
            >
              {item.label}
            </button>
          ))}
        </section>

        {tab === "pipeline" && contatosParaConfirmar.length > 0 ? (
          <section className="rounded-3xl border border-sky-300/30 bg-sky-400/10 p-3">
            <h2 className="text-sm font-bold text-sky-100">
              Novos contatos (confirmar) · {contatosParaConfirmar.length}
            </h2>
            <p className="mt-0.5 text-xs text-sky-200/80">
              Chamaram no WhatsApp sem anúncio e o número não está no CRM. Não entram nos números até confirmar.
            </p>
            <ul className="mt-2 grid gap-2">
              {contatosParaConfirmar.map((contato) => (
                <li key={contato.id} className="grid gap-2 rounded-2xl border border-white/[0.10] bg-white/[0.05] p-3 sm:grid-cols-[1fr_auto] sm:items-center">
                  <div className="min-w-0">
                    <p className="break-words text-sm font-semibold text-white">{contato.nome}</p>
                    <p className="text-xs text-slate-400">
                      {contato.telefone} · chamou em {formatarDataHora(contato.ultimaMensagemEm)}
                      {contato.mensagens > 1 ? ` · ${contato.mensagens} mensagens` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={isPending || !podeGerenciarMarketing}
                      onClick={() => executar(async () => { await confirmarContatoWhatsapp(contato.id); })}
                      className="h-10 flex-1 rounded-xl bg-emerald-600 px-3 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60 sm:flex-none"
                    >
                      É cliente/lead
                    </button>
                    <button
                      type="button"
                      disabled={isPending || !podeGerenciarMarketing}
                      onClick={() => executar(async () => { await descartarContatoWhatsapp(contato.id); })}
                      className="h-10 flex-1 rounded-xl border border-white/[0.15] px-3 text-sm font-semibold text-slate-200 hover:bg-white/[0.08] disabled:opacity-60 sm:flex-none"
                    >
                      Não é cliente
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {tab === "pipeline" ? (() => {
          // Contatos que chegaram sem codigo mas tem clique provavel, e leads repetidos do mesmo clique.
          const comSugestao = leads.filter((lead) => vinculosClique[lead.id]?.sugestao);
          const repetidos = leads.filter(
            (lead) => (vinculosClique[lead.id]?.mesmoClique.length ?? 0) > 0,
          );
          if (comSugestao.length === 0 && repetidos.length === 0) return null;
          return (
            <section className="rounded-3xl border border-amber-300/25 bg-amber-400/10 p-3 text-sm text-amber-100">
              {comSugestao.length > 0 ? (
                <p className="leading-6">
                  <strong>{comSugestao.length} contato{comSugestao.length === 1 ? "" : "s"} sem código</strong> com provável clique do Google:{" "}
                  {comSugestao.map((lead, indice) => (
                    <span key={lead.id}>
                      {indice > 0 ? ", " : ""}
                      <button type="button" onClick={() => setDetalhesModal(lead)} className="font-semibold underline underline-offset-2">
                        {lead.nome}
                      </button>
                    </span>
                  ))}
                  . Abra e confirme se for ela.
                </p>
              ) : null}
              {repetidos.length > 0 ? (
                <p className="leading-6">
                  <strong>Mesmo clique em mais de um lead:</strong>{" "}
                  {repetidos.map((lead, indice) => (
                    <span key={lead.id}>
                      {indice > 0 ? ", " : ""}
                      <button type="button" onClick={() => setDetalhesModal(lead)} className="font-semibold underline underline-offset-2">
                        {lead.codigoAtendimento || lead.nome}
                      </button>
                    </span>
                  ))}
                  . Abra para juntar num lead só.
                </p>
              ) : null}
            </section>
          );
        })() : null}

        {tab === "pipeline" ? (
          <>
            <section className="grid grid-cols-2 gap-2 rounded-3xl border border-white/[0.10] bg-white/[0.045] p-2">
              <button
                type="button"
                onClick={() => {
                  setPipelineModo("ativos");
                  setEtapaFiltro("todas");
                }}
                className={`flex min-h-16 items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left transition ${
                  pipelineModo === "ativos"
                    ? "bg-violet-100 text-violet-950 shadow-sm ring-1 ring-violet-300"
                    : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                }`}
              >
                <span>
                  <span className="block text-sm font-bold">
                    Ativos
                  </span>
                  <span className="mt-0.5 block text-[0.68rem] text-slate-600">
                    Trabalho que ainda precisa de ação
                  </span>
                </span>

                <span
                  className={`flex min-w-9 items-center justify-center rounded-full px-2.5 py-1 text-sm font-black ${
                    pipelineModo === "ativos"
                      ? "bg-violet-200 text-violet-900"
                      : "bg-slate-100 text-slate-700"
                  }`}
                >
                  {resumo.leadsAtivos}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setPipelineModo("encerrados");
                  setEtapaFiltro("todas");
                }}
                className={`flex min-h-16 items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left transition ${
                  pipelineModo === "encerrados"
                    ? "bg-emerald-100 text-emerald-950 shadow-sm ring-1 ring-emerald-300"
                    : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                }`}
              >
                <span>
                  <span className="block text-sm font-bold">
                    Encerrados
                  </span>
                  <span className="mt-0.5 block text-[0.68rem] text-slate-600">
                    Convertidos e oportunidades perdidas
                  </span>
                </span>

                <span
                  className={`flex min-w-9 items-center justify-center rounded-full px-2.5 py-1 text-sm font-black ${
                    pipelineModo === "encerrados"
                      ? "bg-emerald-200 text-emerald-900"
                      : "bg-slate-100 text-slate-700"
                  }`}
                >
                  {resumo.leadsConvertidos + resumo.leadsPerdidos}
                </span>
              </button>
            </section>

            <section
              className={`grid gap-4 ${
                buscaGlobalAtiva
                  ? "xl:grid-cols-3"
                  : pipelineModo === "ativos"
                    ? "xl:grid-cols-3"
                    : "xl:grid-cols-2"
              }`}
            >
              {leadsPorEtapa.map((etapa) => (
              <PipelineColumn
                key={etapa.value}
                etapa={etapa.value}
                label={etapa.label}
                description={etapa.description}
                leads={etapa.leads}
                onEtapaChange={alterarEtapa}
                onChamouWhatsappChange={alterarChamouWhatsapp}
                onMessage={setMensagemModal}
                onDetails={setDetalhesModal}
                onEdit={editarLead}
                onConvert={converterLead}
                isPending={isPending}
                podeGerenciarMarketing={podeGerenciarMarketing}
                podeGerenciarAgenda={podeGerenciarAgenda}
                diasEsfriar={diasEsfriarReativacao}
              />
            ))}
            </section>
          </>
        ) : null}

        {tab === "campanhas" ? (
          <CampanhasView onAbrirLead={setDetalhesModal} campanhas={campanhas} leads={leads} clientes={clientes} contas={contas} receitasSemCampanha={receitasSemCampanha} itensReceita={itensReceita} movimentos={movimentosCampanha} onDelete={removerCampanha} onEditar={abrirEdicaoCampanha} isPending={isPending} podeGerenciar={podeGerenciarMarketing} />
        ) : null}

        {tab === "mensagens" ? <TemplatesView /> : null}
      </div>

      <PerdaLeadModal
        lead={leadPerdaModal}
        disabled={isPending}
        motivosCadastrados={motivosPerda}
        onClose={() => setLeadPerdaModal(null)}
        onSubmit={confirmarPerdaLead}
      />

      {leadInstagramAberto ? (
        <LeadInstagramModal
          campanhas={campanhas}
          onClose={() => setLeadInstagramAberto(false)}
          onSalvo={() => router.refresh()}
        />
      ) : null}

      <LeadModal
        open={leadModal}
        lead={leadEditando}
        campanhas={campanhas}
        procedimentosInteresse={procedimentosInteresse}
        onClose={() => { setLeadModal(false); setLeadEditando(null); }}
        onSubmit={salvarLead}
        podeAgendar={podeGerenciarAgenda}
        disabled={isPending}
      />
      <TelefoneDuplicadoModal
        conflito={conflitoTelefone}
        disabled={isPending}
        onCorrigir={() => setConflitoTelefone(null)}
        onVincular={() => resolverConflitoTelefone("vincular")}
        onPessoaDiferente={() => resolverConflitoTelefone("pessoa_diferente")}
      />
      <CampanhaModal open={campanhaModal} campanha={campanhaEditando} servicos={servicos} onClose={() => { setCampanhaModal(false); setCampanhaEditando(null); }} onSubmit={salvarCampanha} disabled={isPending} />
      <MarketingMessageModal lead={mensagemModal} onClose={() => setMensagemModal(null)} onUpdated={() => router.refresh()} podeGerenciar={podeGerenciarMarketing} />
      <LeadDetailsModal
        lead={detalhesModal}
        onClose={() => setDetalhesModal(null)}
        onEdit={editarLead}
        onSchedule={setAgendamentoModal}
        onDelete={removerLead}
        onUpdated={() => router.refresh()}
        onTrocarCliente={setLeadTrocandoCliente}
        podeGerenciarMarketing={podeGerenciarMarketing}
        podeGerenciarAgenda={podeGerenciarAgenda}
        vinculoClique={detalhesModal ? vinculosClique[detalhesModal.id] : undefined}
      />
      {/* Nasce DEPOIS do LeadDetailsModal de proposito: os dois usam o mesmo
          Modal compartilhado, com o mesmo z-index. Quem vem depois no JSX
          fica por cima na tela - antes disso ele abria escondido atras do
          modal de detalhes. */}
      <TrocarClienteLeadModal lead={leadTrocandoCliente} clientes={clientes} onClose={() => setLeadTrocandoCliente(null)} onSubmit={confirmarTrocaCliente} disabled={isPending} />
      <AgendarAvaliacaoModal
        lead={agendamentoModal}
        profissionais={profissionais}
        servicos={servicos}
        sinalPadrao={sinalPadrao}
        onClose={() => setAgendamentoModal(null)}
        onSuccess={() => { setAgendamentoModal(null); router.refresh(); }}
      />

      {isPending ? (
        <div className="fixed bottom-24 right-5 z-50 rounded-2xl border border-violet-400/20 bg-violet-600 px-4 py-3 text-sm font-semibold text-white shadow-2xl shadow-violet-950/40 lg:bottom-5">
          Atualizando CRM...
        </div>
      ) : null}
    </>
  );
}

function HeroMetric({ label, value, icon: Icon }: { label: string; value: string; icon: React.ComponentType<{ className?: string }> }) {
  return (
    <div className="rounded-3xl border border-white/[0.12] bg-white/[0.075] p-4 shadow-xl shadow-black/10">
      <div className="mb-3 flex size-10 items-center justify-center rounded-2xl bg-white/[0.08] text-violet-200"><Icon className="size-4" /></div>
      <p className="text-xs font-medium uppercase tracking-[0.18em] text-slate-500">{label}</p>
      <p className="mt-2 text-xl font-semibold text-white">{value}</p>
    </div>
  );
}

function ResumoCard({ title, value, detail, icon: Icon }: { title: string; value: string; detail: string; icon: React.ComponentType<{ className?: string }> }) {
  return (
    <article className="premium-card-soft p-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-slate-400">{title}</p>
          <p className="mt-2 text-2xl font-semibold text-white">{value}</p>
          <p className="mt-2 text-xs text-slate-500">{detail}</p>
        </div>
        <div className="flex size-11 items-center justify-center rounded-2xl bg-violet-500/12 text-violet-200 ring-1 ring-violet-300/15"><Icon className="size-5" /></div>
      </div>
    </article>
  );
}

// Encerrados (convertidos e perdidos) mostram so os mais recentes; o resto
// aparece no "Mostrar mais". A busca continua achando todos.
const LEADS_ENCERRADOS_POR_VEZ = 20;

function PipelineColumn({
  etapa,
  label,
  description,
  leads,
  onEtapaChange,
  onChamouWhatsappChange,
  onMessage,
  onDetails,
  onEdit,
  onConvert,
  isPending,
  podeGerenciarMarketing,
  podeGerenciarAgenda,
  diasEsfriar = 7,
}: {
  diasEsfriar?: number;
  etapa: LeadEtapa;
  label: string;
  description: string;
  leads: MarketingLead[];
  onEtapaChange: (id: number, etapa: LeadEtapa) => void;
  onChamouWhatsappChange: (id: number, valor: "Chamou" | "Não chamou" | "A verificar") => void;
  onMessage: (lead: MarketingLead) => void;
  onDetails: (lead: MarketingLead) => void;
  onEdit: (lead: MarketingLead) => void;
  onConvert: (id: number) => void;
  isPending: boolean;
  podeGerenciarMarketing: boolean;
  podeGerenciarAgenda: boolean;
}) {
  const total = leads.reduce((acc, lead) => acc + lead.valorPrevisto, 0);
  const encerrada = etapa === "Convertido" || etapa === "Perdido";
  const [quantosVer, setQuantosVer] = useState(LEADS_ENCERRADOS_POR_VEZ);
  // Perdidos: "Para contato" = tem telefone e ainda nao recebeu a ultima
  // mensagem (Reativar perdidos). O resto (sem telefone ou ja recebeu e nao
  // voltou) fica no "Arquivo", fora do caminho.
  // Arquivo em 3 partes: falta a ultima mensagem / ja recebeu tudo / sem telefone.
  const [parteArquivo, setParteArquivo] = useState<"pendente" | "enviada" | "semTelefone">("pendente");
  const [marcadosAgora, setMarcadosAgora] = useState<Record<number, string>>({});
  const [marcandoTodos, setMarcandoTodos] = useState(false);
  const temTelefone = (lead: MarketingLead) => Boolean((lead.telefone || "").replace(/\D/g, ""));
  const ultimaEm = (lead: MarketingLead) =>
    marcadosAgora[lead.id] ?? (lead.ultimaMensagemEm ? new Date(lead.ultimaMensagemEm).toISOString() : null);
  const perdidoParaContato = (lead: MarketingLead) => temTelefone(lead) && !lead.reativacaoEnviadaEm && !ultimaEm(lead);
  // Mesma regra da tela Reativar perdidos: so entra quem ja "esfriou"
  // (perdido ha mais de X dias). Os recentes ficam em "Esfriando".
  const [agoraMs] = useState(() => Date.now());
  const corteEsfriou = agoraMs - diasEsfriar * 24 * 60 * 60 * 1000;
  const jaEsfriou = (lead: MarketingLead) => !lead.perdidoEm || new Date(lead.perdidoEm).getTime() <= corteEsfriou;
  const liberaEm = (lead: MarketingLead) =>
    lead.perdidoEm
      ? new Date(new Date(lead.perdidoEm).getTime() + diasEsfriar * 24 * 60 * 60 * 1000).toLocaleDateString("pt-BR", {
          day: "2-digit",
          month: "2-digit",
          timeZone: "America/Sao_Paulo",
        })
      : "";
  const candidatos = etapa === "Perdido" ? leads.filter(perdidoParaContato) : leads;
  const esfriando = etapa === "Perdido" ? candidatos.filter((lead) => !jaEsfriou(lead)) : [];
  const paraContato = etapa === "Perdido" ? candidatos.filter(jaEsfriou) : leads;
  const proximoEsfriando = esfriando
    .filter((lead) => lead.perdidoEm)
    .sort((a, b) => new Date(a.perdidoEm!).getTime() - new Date(b.perdidoEm!).getTime())[0];
  const arquivo = etapa === "Perdido" ? leads.filter((lead) => !perdidoParaContato(lead)) : [];
  const arquivoPendente = arquivo.filter((lead) => temTelefone(lead) && !ultimaEm(lead));
  const arquivoEnviada = arquivo.filter((lead) => Boolean(ultimaEm(lead)));
  const arquivoSemTelefone = arquivo.filter((lead) => !temTelefone(lead) && !ultimaEm(lead));
  // Perdidos: quem vai receber a reativacao fica so na tela Reativar perdidos
  // (aqui aparece o resumo). A lista desta coluna e o Arquivo.
  const daVisao =
    etapa === "Perdido"
      ? parteArquivo === "pendente"
        ? arquivoPendente
        : parteArquivo === "enviada"
          ? arquivoEnviada
          : arquivoSemTelefone
      : leads;

  function marcarUltima(ids: number[]) {
    const agora = new Date().toISOString();
    setMarcadosAgora((atual) => ({ ...atual, ...Object.fromEntries(ids.map((id) => [id, agora])) }));
    return marcarUltimaMensagemPerdidos(ids);
  }
  const visiveis = encerrada ? daVisao.slice(0, quantosVer) : leads;
  const faltam = daVisao.length - visiveis.length;

  return (
    <div className="min-h-[20rem] rounded-3xl border border-white/[0.10] bg-white/[0.055] p-4 shadow-xl shadow-black/10">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold text-white">{label}</h2>
          <p className="mt-1 text-xs leading-5 text-slate-500">{description}</p>
        </div>
        <span className="rounded-full border border-white/[0.10] bg-white/[0.07] px-2.5 py-1 text-xs font-semibold text-slate-300">{leads.length}</span>
      </div>
      {etapa === "Perdido" ? (
        <div className="mb-3 space-y-2">
          {/* Resumo da reativacao: o envio e feito so na tela Reativar perdidos. */}
          <div className="rounded-2xl border border-violet-200 bg-violet-50 p-3">
            <p className="text-sm font-bold text-violet-950">
              {paraContato.length > 0
                ? `${paraContato.length} pronto${paraContato.length === 1 ? "" : "s"} para reativar`
                : "Ninguém pronto para reativar agora"}
            </p>
            <p className="mt-0.5 text-xs leading-5 text-violet-900/80">
              {esfriando.length > 0
                ? `${esfriando.length} esfriando (perdidos há menos de ${diasEsfriar} dias)${proximoEsfriando ? ` · o próximo entra em ${liberaEm(proximoEsfriando)}` : ""}.`
                : `Quem é perdido entra para reativar depois de ${diasEsfriar} dias.`}
            </p>
            <Link
              href="/marketing/reativacao"
              className="mt-2 flex h-10 items-center justify-center gap-2 rounded-xl bg-violet-600 px-3 text-sm font-bold text-white hover:bg-violet-700"
            >
              <MessageCircle className="size-4" /> Ir para Reativar perdidos
            </Link>
          </div>
          <p className="pt-1 text-xs font-bold text-slate-700">Arquivo ({arquivo.length})</p>
          <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { valor: "pendente", rotulo: `Falta a última (${arquivoPendente.length})` },
                  { valor: "enviada", rotulo: `Já recebeu a última (${arquivoEnviada.length})` },
                  { valor: "semTelefone", rotulo: `Sem telefone (${arquivoSemTelefone.length})` },
                ] as const
              ).map((opcao) => (
                <button
                  key={opcao.valor}
                  type="button"
                  onClick={() => {
                    setParteArquivo(opcao.valor);
                    setQuantosVer(LEADS_ENCERRADOS_POR_VEZ);
                  }}
                  aria-pressed={parteArquivo === opcao.valor}
                  className={`h-7 rounded-full border px-2.5 text-[11px] font-semibold ${
                    parteArquivo === opcao.valor
                      ? "border-violet-600 bg-violet-600 text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:border-violet-300"
                  }`}
                >
                  {opcao.rotulo}
                </button>
              ))}
          </div>
          <p className="text-[11px] leading-4 text-slate-500">
            {parteArquivo === "pendente"
                ? "Já receberam a reativação e não voltaram. Mandou a última pelo botão do WhatsApp? Ela fica marcada e o botão fica cinza."
                : parteArquivo === "enviada"
                  ? "Já receberam a última mensagem. Não mandar de novo."
                  : "Sem telefone: não dá para mandar mensagem."}
          </p>
          {parteArquivo === "pendente" && arquivoPendente.length > 0 && podeGerenciarMarketing ? (
            <button
              type="button"
              disabled={marcandoTodos}
              onClick={async () => {
                if (!window.confirm(`Marcar os ${arquivoPendente.length} desta lista como "já recebeu a última mensagem"? Use se você já mandou para todos.`)) return;
                setMarcandoTodos(true);
                try {
                  await marcarUltima(arquivoPendente.map((lead) => lead.id));
                } finally {
                  setMarcandoTodos(false);
                }
              }}
              className="h-9 w-full rounded-xl border border-violet-200 bg-white px-3 text-xs font-bold text-violet-700 hover:bg-violet-50 disabled:opacity-50"
            >
              {marcandoTodos ? "Marcando..." : `Já mandei para todos estes (${arquivoPendente.length})`}
            </button>
          ) : null}
        </div>
      ) : total > 0 ? (
        <div className="mb-3 rounded-2xl border border-white/[0.08] bg-black/10 px-3 py-2 text-xs text-slate-400">Valor previsto: <strong className="text-slate-100">{formatarMoeda(total)}</strong></div>
      ) : null}

      <div className={encerrada ? "space-y-1.5" : "space-y-2"}>
        {daVisao.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/[0.12] p-4 text-center text-xs text-slate-500">Nenhum lead nesta etapa.</div>
        ) : encerrada ? visiveis.map((lead) => (
          <LinhaLeadEncerrado
            key={lead.id}
            lead={lead}
            onMessage={(item) => {
              // No Arquivo, mandar pelo WhatsApp ja marca como "ultima mensagem".
              if (etapa === "Perdido" && podeGerenciarMarketing) {
                void marcarUltima([item.id]).catch(() => undefined);
              }
              onMessage(item);
            }}
            onDetails={onDetails}
            ultimaEnviadaEm={etapa === "Perdido" ? ultimaEm(lead) : null}
          />
        )) : visiveis.map((lead) => (
          <LeadCard
            key={lead.id}
            lead={lead}
            currentEtapa={etapa}
            onEtapaChange={onEtapaChange}
            onChamouWhatsappChange={onChamouWhatsappChange}
            onMessage={onMessage}
            onDetails={onDetails}
            onEdit={onEdit}
            onConvert={onConvert}
            isPending={isPending}
            podeGerenciarMarketing={podeGerenciarMarketing}
            podeGerenciarAgenda={podeGerenciarAgenda}
          />
        ))}
      </div>

      {encerrada && (faltam > 0 || quantosVer > LEADS_ENCERRADOS_POR_VEZ) ? (
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          {faltam > 0 ? (
            <button
              type="button"
              onClick={() => setQuantosVer((atual) => atual + LEADS_ENCERRADOS_POR_VEZ)}
              className="flex-1 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-sm hover:border-violet-200 hover:bg-violet-50 hover:text-violet-800"
            >
              Mostrar mais {Math.min(LEADS_ENCERRADOS_POR_VEZ, faltam)} (faltam {faltam})
            </button>
          ) : null}
          {quantosVer > LEADS_ENCERRADOS_POR_VEZ ? (
            <button
              type="button"
              onClick={() => setQuantosVer(LEADS_ENCERRADOS_POR_VEZ)}
              className="rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-500 hover:bg-slate-50 hover:text-slate-800"
            >
              Recolher
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

// Linha curta para Convertidos e Perdidos (lista longa sem rolar tanto).
function LinhaLeadEncerrado({
  lead,
  onMessage,
  onDetails,
  ultimaEnviadaEm,
}: {
  lead: MarketingLead;
  onMessage: (lead: MarketingLead) => void;
  onDetails: (lead: MarketingLead) => void;
  ultimaEnviadaEm?: string | null;
}) {
  const telefone = (lead.telefone || "").replace(/\D/g, "");
  const quando = lead.etapa === "Perdido" ? lead.perdidoEm ?? lead.updatedAt : lead.updatedAt;
  const dataCurta = quando
    ? new Date(quando).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" })
    : "";
  const extra =
    lead.etapa === "Perdido"
      ? ultimaEnviadaEm
        ? `última enviada em ${new Date(ultimaEnviadaEm).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" })}`
        : !telefone
        ? "sem telefone"
        : lead.reativacaoEnviadaEm
          ? `última mensagem em ${new Date(lead.reativacaoEnviadaEm).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" })}`
          : lead.motivoPerda || ""
      : "";

  return (
    <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2">
      <button type="button" onClick={() => onDetails(lead)} className="min-w-0 flex-1 text-left">
        <p className="truncate text-sm font-semibold text-slate-900">{lead.nome}</p>
        <p className="truncate text-[11px] text-slate-500">
          {[lead.interesse, lead.campanha?.nome || lead.origem, dataCurta, extra].filter(Boolean).join(" · ")}
        </p>
      </button>
      {telefone && ultimaEnviadaEm ? (
        <span
          title="Já recebeu a última mensagem"
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-slate-400"
        >
          <CheckCircle2 className="size-4" />
        </span>
      ) : telefone ? (
        <button
          type="button"
          onClick={() => onMessage(lead)}
          aria-label={`WhatsApp de ${lead.nome}`}
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
        >
          <MessageCircle className="size-4" />
        </button>
      ) : null}
      <button
        type="button"
        onClick={() => onDetails(lead)}
        className="h-9 shrink-0 rounded-lg border border-slate-200 px-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
      >
        Detalhes
      </button>
    </div>
  );
}

function LeadCard({
  lead,
  currentEtapa,
  onEtapaChange,
  onChamouWhatsappChange,
  onMessage,
  onDetails,
  onEdit,
  onConvert,
  isPending,
  podeGerenciarMarketing,
}: {
  lead: MarketingLead;
  currentEtapa: LeadEtapa;
  onEtapaChange: (id: number, etapa: LeadEtapa) => void;
  onChamouWhatsappChange: (id: number, valor: "Chamou" | "Não chamou" | "A verificar") => void;
  onMessage: (lead: MarketingLead) => void;
  onDetails: (lead: MarketingLead) => void;
  onEdit: (lead: MarketingLead) => void;
  onConvert: (id: number) => void;
  isPending: boolean;
  podeGerenciarMarketing: boolean;
  podeGerenciarAgenda: boolean;
}) {
  const atrasado = followUpAtrasado(lead);
  const tentativasSemResposta = contarTentativasSemResposta(lead);
  const retornoHoje =
    Boolean(lead.proximoContatoEm) &&
    dataInput(lead.proximoContatoEm) === hojeSaoPauloInput();
  const [maisAberto, setMaisAberto] = useState(false);
  const [codigoCopiado, setCodigoCopiado] = useState(false);

  const precisaVerificar = Boolean(lead.codigoAtendimento) && lead.chamouWhatsapp === "A verificar";

  // Cartao compacto: o essencial a vista (nome, telefone, retorno/agenda e
  // os botoes do dia a dia). Etapa, "Chamou no WhatsApp" ja respondido e
  // Converter ficam em "Mais", para a coluna nao ficar gigante.
  return (
    <article className="rounded-2xl border border-white/[0.10] bg-[#20283b]/88 p-2.5 shadow-sm shadow-black/10">
      <button type="button" onClick={() => onDetails(lead)} className="w-full text-left">
        <div className="flex items-start gap-2.5">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-fuchsia-500 text-xs font-bold text-white">{getInitials(lead.nome)}</div>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="truncate text-sm font-semibold text-white">{lead.nome}</h3>
              {lead.valorPrevisto > 0 ? (
                <strong className="shrink-0 text-xs text-slate-100">{formatarMoeda(lead.valorPrevisto)}</strong>
              ) : null}
            </div>
            <p className="truncate text-xs text-slate-400">{lead.interesse || "Interesse não informado"}</p>
          </div>
        </div>
      </button>
      {/* Fora do botao: da para selecionar o telefone e copiar o codigo SR
          sem abrir os Detalhes. */}
      <div className="pl-[42px]">
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500">
              {lead.telefone ? (
                <span className="inline-flex items-center gap-1 text-slate-300">
                  <Phone className="size-3" />
                  {lead.telefone}
                </span>
              ) : null}
              <span
                className="min-w-0 truncate"
                title={lead.campanha && !lead.cliquePago ? "Caiu na página da campanha, mas veio de outra origem: não conta nos números da campanha paga." : undefined}
              >
                {lead.campanha ? lead.campanha.nome : getOrigemLabel(lead.origem)}
              </span>
              {lead.codigoAtendimento ? (
                <button
                  type="button"
                  onClick={() => {
                    const codigo = lead.codigoAtendimento ?? "";
                    void navigator.clipboard
                      ?.writeText(codigo)
                      .then(() => {
                        setCodigoCopiado(true);
                        window.setTimeout(() => setCodigoCopiado(false), 1500);
                      })
                      .catch(() => undefined);
                  }}
                  title="Copiar o código"
                  className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[10px] tracking-tight transition ${
                    codigoCopiado
                      ? "border-emerald-300/30 bg-emerald-400/10 text-emerald-300"
                      : "border-white/[0.10] bg-white/[0.04] text-slate-300 hover:bg-white/[0.10]"
                  }`}
                >
                  {codigoCopiado ? <CheckCircle2 className="size-3" /> : <Hash className="size-3" />}
                  {codigoCopiado ? "Copiado" : lead.codigoAtendimento}
                  {codigoCopiado ? null : <Copy className="size-3 opacity-70" />}
                </button>
              ) : null}
            </p>
      </div>

      <div className="mt-2 space-y-1.5 text-xs">
        {lead.proximoContatoEm &&
        (lead.etapa === "Novo" || lead.etapa === "Aguardando resposta") ? (
          <div
            className={`flex items-center gap-1.5 font-semibold ${
              atrasado
                ? "text-rose-200"
                : retornoHoje
                  ? "text-amber-200"
                  : "text-violet-200"
            }`}
          >
            <Clock3 className="size-3.5" />
            <span>
              {atrasado
                ? `Retorno atrasado · ${formatarData(lead.proximoContatoEm)}`
                : retornoHoje
                  ? "Retorno hoje"
                  : `Retorno ${formatarData(lead.proximoContatoEm)}`}
            </span>
            {tentativasSemResposta > 0 && isLeadAberto(lead) ? (
              <span className={tentativasSemResposta >= 3 ? "text-rose-200" : "font-medium text-slate-400"}>
                · {tentativasSemResposta} sem resposta
              </span>
            ) : null}
          </div>
        ) : tentativasSemResposta > 0 && isLeadAberto(lead) ? (
          <p className={`font-semibold ${tentativasSemResposta >= 3 ? "text-rose-200" : "text-slate-300"}`}>
            {tentativasSemResposta} tentativa(s) sem resposta
            {tentativasSemResposta >= 3 ? " · revisar encerramento" : ""}
          </p>
        ) : null}

        {lead.agendamento ? (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-cyan-300/10 bg-cyan-400/8 px-2.5 py-1.5 text-cyan-100">
            <p className="min-w-0 truncate">
              <span className="font-semibold">{formatarDataHora(lead.agendamento.data)}</span>
              <span className="text-[11px] text-cyan-900">
                {" "}· {lead.agendamento.procedimento} · {lead.agendamento.profissional?.nome || "Profissional não informado"}
              </span>
            </p>
            <span className="shrink-0 rounded-full border border-cyan-300/15 bg-cyan-400/10 px-2 py-0.5 text-[10px] font-bold text-cyan-100">
              {lead.agendamento.status}
            </span>
          </div>
        ) : null}
        {lead.receitaRastreada > 0 ? <p className="text-emerald-300">Receita rastreada: <strong>{formatarMoeda(lead.receitaRastreada)}</strong></p> : null}
      </div>

      {podeGerenciarMarketing ? (
        <div className="mt-2 grid gap-1.5">
          {/* "A verificar" pede acao: fica a vista. Ja respondido vai para "Mais". */}
          {precisaVerificar ? (
            <label className="flex items-center gap-2">
              <span className="shrink-0 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                Chamou?
              </span>
              <select
                value={lead.chamouWhatsapp}
                onChange={(event) =>
                  onChamouWhatsappChange(
                    lead.id,
                    event.target.value as "Chamou" | "Não chamou" | "A verificar",
                  )
                }
                disabled={isPending}
                className={`h-8 w-full rounded-xl border pl-2 pr-1 text-xs font-medium outline-none focus:border-violet-400/40 ${
                  lead.chamouWhatsapp === "Chamou"
                    ? "border-emerald-300/20 bg-emerald-400/10 text-emerald-100"
                    : lead.chamouWhatsapp === "Não chamou"
                      ? "border-rose-300/20 bg-rose-400/10 text-rose-100"
                      : "border-amber-300/20 bg-amber-400/10 text-amber-100"
                }`}
              >
                <option value="A verificar">A verificar</option>
                <option value="Chamou">✓ Chamou</option>
                <option value="Não chamou">✕ Não chamou</option>
              </select>
            </label>
          ) : null}

          <div className="flex gap-1.5">
            <button type="button" onClick={() => onMessage(lead)} className="h-8 flex-1 rounded-xl border border-emerald-300/15 bg-emerald-400/10 px-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-400/15">WhatsApp</button>
            {/* Agendar fica nos detalhes: antes de agendar sempre e preciso editar os dados. */}
            <button type="button" onClick={() => onEdit(lead)} className="h-8 flex-1 rounded-xl border border-cyan-300/15 bg-cyan-400/10 px-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-400/15">Editar</button>
            <button
              type="button"
              onClick={() => setMaisAberto((atual) => !atual)}
              aria-expanded={maisAberto}
              className="h-8 shrink-0 rounded-xl border border-white/[0.10] bg-white/[0.06] px-3 text-xs font-semibold text-slate-200 hover:bg-white/[0.10]"
            >
              {maisAberto ? "Menos" : "Mais"}
            </button>
          </div>

          {maisAberto ? (
            <div className="grid gap-2 rounded-xl border border-white/[0.08] bg-black/10 p-2">
              <select
                value={currentEtapa}
                onChange={(event) => {
                  const novaEtapa = event.target.value as LeadEtapa;

                  // Marcar "Convertido" aqui so movia o cartao de coluna, sem
                  // criar o cliente - e os dados ficavam presos no lead. Agora
                  // essa escolha dispara a conversao de verdade.
                  if (novaEtapa === "Convertido" && !lead.clienteId) {
                    onConvert(lead.id);
                    return;
                  }

                  onEtapaChange(lead.id, novaEtapa);
                }}
                disabled={isPending}
                className="h-10 rounded-2xl border border-white/[0.10] bg-[#171d2d] px-3 text-xs font-medium text-slate-100 outline-none focus:border-violet-400/40"
              >
                {LEAD_ETAPAS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select>

              {lead.codigoAtendimento && !precisaVerificar ? (
            <label className="grid gap-1">
              <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                Chamou no WhatsApp?
              </span>
              <select
                value={lead.chamouWhatsapp}
                onChange={(event) =>
                  onChamouWhatsappChange(
                    lead.id,
                    event.target.value as "Chamou" | "Não chamou" | "A verificar",
                  )
                }
                disabled={isPending}
                className={`h-10 w-full rounded-2xl border pl-3 pr-2 text-xs font-medium outline-none focus:border-violet-400/40 ${
                  lead.chamouWhatsapp === "Chamou"
                    ? "border-emerald-300/20 bg-emerald-400/10 text-emerald-100"
                    : lead.chamouWhatsapp === "Não chamou"
                      ? "border-rose-300/20 bg-rose-400/10 text-rose-100"
                      : "border-amber-300/20 bg-amber-400/10 text-amber-100"
                }`}
              >
                <option value="A verificar">A verificar</option>
                <option value="Chamou">✓ Chamou</option>
                <option value="Não chamou">✕ Não chamou</option>
              </select>
            </label>
              ) : null}
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => onDetails(lead)} className="h-9 rounded-xl border border-white/[0.10] bg-white/[0.06] px-3 text-xs font-semibold text-slate-200 hover:bg-white/[0.10]">Detalhes</button>
                {/* Enquanto o lead nao tiver cliente vinculado, o botao continua
                    disponivel - inclusive na coluna Convertido. */}
                {!lead.clienteId ? (
                  <button type="button" onClick={() => onConvert(lead.id)} disabled={isPending} className="h-9 rounded-xl border border-violet-300/15 bg-violet-400/10 px-3 text-xs font-semibold text-violet-200 hover:bg-violet-400/15 disabled:opacity-50">Converter</button>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        <button type="button" onClick={() => onDetails(lead)} className="mt-2.5 h-9 w-full rounded-xl border border-white/[0.10] bg-white/[0.06] px-3 text-xs font-semibold text-slate-200">Ver detalhes</button>
      )}
    </article>
  );
}

function CampanhasView({
  campanhas,
  leads,
  clientes,
  contas,
  receitasSemCampanha,
  itensReceita,
  movimentos,
  onDelete,
  onEditar,
  isPending,
  podeGerenciar,
  onAbrirLead,
}: {
  onAbrirLead: (lead: MarketingLead) => void;
  campanhas: MarketingCampanha[];
  leads: MarketingLead[];
  clientes: MarketingClienteOption[];
  contas: MarketingContaOption[];
  receitasSemCampanha: MarketingReceitaOption[];
  itensReceita: ItemReceitaCampanha[];
  movimentos: MovimentosCampanha;
  onDelete: (id: number) => void;
  onEditar: (campanha: MarketingCampanha) => void;
  isPending: boolean;
  podeGerenciar: boolean;
}) {
  const router = useRouter();
  const [vincular, setVincular] = useState<MarketingCampanha | null>(null);
  const [custo, setCusto] = useState<MarketingCampanha | null>(null);
  const [receita, setReceita] = useState<MarketingCampanha | null>(null);
  // Lista do que compoe o "Entrou" (abre ao clicar no valor).
  const [detalheReceita, setDetalheReceita] = useState<MarketingCampanha | null>(null);
  // Pessoas que vieram do anuncio (so clique pago), por situacao.
  const [pessoasCampanha, setPessoasCampanha] = useState<MarketingCampanha | null>(null);
  const funilPorCampanha = useMemo(() => {
    const mapa = new Map<number, { fecharam: number; agendados: number; conversa: number; perdidos: number }>();
    for (const lead of leads) {
      if (!lead.cliquePago || !lead.campanhaId) continue;
      const atual = mapa.get(lead.campanhaId) ?? { fecharam: 0, agendados: 0, conversa: 0, perdidos: 0 };
      if (lead.etapa === "Convertido") atual.fecharam += 1;
      else if (lead.etapa === "Agendado") atual.agendados += 1;
      else if (lead.etapa === "Perdido") atual.perdidos += 1;
      else atual.conversa += 1;
      mapa.set(lead.campanhaId, atual);
    }
    return mapa;
  }, [leads]);
  const [erroLocal, setErroLocal] = useState<string | null>(null);
  const [pendingLocal, startLocalTransition] = useTransition();
  // Filtro de periodo: abre sempre em "Ultimos 30 dias".
  const [atalho, setAtalho] = useState<PeriodoAtalho>("mes");
  const [periodo, setPeriodo] = useState(() => periodoDoAtalho("mes"));
  // Filtro de situacao: abre mostrando so as campanhas ativas.
  const [situacao, setSituacao] = useState<SituacaoFiltro>("Ativa");
  // Visualizacao: abre em cartoes (um por campanha); a tabela continua disponivel.
  const [visao, setVisao] = useState<"cartoes" | "tabela">("cartoes");

  function escolherAtalho(proximo: PeriodoAtalho) {
    setAtalho(proximo);
    if (proximo !== "custom") setPeriodo(periodoDoAtalho(proximo));
  }

  function mudarData(campo: "de" | "ate", valor: string) {
    if (!valor) return;
    setAtalho("custom");
    setPeriodo((atual) => {
      const proximo = { ...atual, [campo]: valor };
      if (proximo.de > proximo.ate) {
        if (campo === "de") proximo.ate = valor;
        else proximo.de = valor;
      }
      return proximo;
    });
  }

  const metricasPeriodo = useMemo(() => {
    const { inicio, fim } = limitesDoPeriodo(periodo.de, periodo.ate);
    return new Map(
      campanhas.map((campanha) => [
        campanha.id,
        calcularMetricasPeriodo({
          campanhaId: campanha.id,
          inicio,
          fim,
          movimentos,
          leads,
          clientes,
        }),
      ]),
    );
  }, [campanhas, movimentos, leads, clientes, periodo]);

  // Gasto que o Google mandou no periodo (null = dados do Google nao cobrem o periodo).
  const gastoGoogle = useMemo(
    () =>
      new Map(
        campanhas.map((campanha) => [
          campanha.id,
          gastoGoogleNoPeriodo(movimentos.googleDiario?.[campanha.id], periodo.de, periodo.ate),
        ]),
      ),
    [campanhas, movimentos, periodo],
  );

  // Campanha do Google com gasto faltando (historico nao importado ou nao
  // acertado): desde 01/06/2026 ate ontem, o CRM tem que bater com o Google.
  const googleIncompleto = useMemo(() => {
    const ontem = somarDias(hojeNoFuso(), -1);
    const resultado = new Set<number>();
    for (const campanha of campanhas) {
      if (!(campanha.canal || "").toLowerCase().includes("google")) continue;
      const diario = movimentos.googleDiario?.[campanha.id];
      if (!campanha.googleAdsCampanhaId || !diario) {
        resultado.add(campanha.id);
        continue;
      }
      const de = diario.inicio > "2026-06-01" ? diario.inicio : "2026-06-01";
      if (de > ontem) continue;
      const google = gastoGoogleNoPeriodo(diario, de, ontem);
      if (google === null) continue;
      const { inicio, fim } = limitesDoPeriodo(de, ontem);
      const m = calcularMetricasPeriodo({ campanhaId: campanha.id, inicio, fim, movimentos, leads: [], clientes: [] });
      if (!gastoBateComGoogle(m.custoReal - m.impostosMeta, google)) resultado.add(campanha.id);
    }
    return resultado;
  }, [campanhas, movimentos]);

  // Orcamento: compara sempre o gasto dos ULTIMOS 30 DIAS (nao o total desde o
  // inicio, que so cresce em campanha continua), qualquer que seja o filtro.
  const gasto30Dias = useMemo(() => {
    const trinta = periodoDoAtalho("30d");
    const { inicio, fim } = limitesDoPeriodo(trinta.de, trinta.ate);
    return new Map(
      campanhas.map((campanha) => [
        campanha.id,
        calcularMetricasPeriodo({ campanhaId: campanha.id, inicio, fim, movimentos, leads, clientes }).custoReal,
      ]),
    );
  }, [campanhas, movimentos, leads, clientes]);

  const visiveis = useMemo(
    () => (situacao === "Todas" ? campanhas : campanhas.filter((campanha) => campanha.status === situacao)),
    [campanhas, situacao],
  );
  const situacaoAtual = SITUACOES_FILTRO.find((item) => item.valor === situacao) ?? SITUACOES_FILTRO[0];
  const quantidadeDaSituacao = (valor: SituacaoFiltro) =>
    valor === "Todas" ? campanhas.length : campanhas.filter((campanha) => campanha.status === valor).length;
  // Os numeros do topo somam so as campanhas que estao na tabela.
  const totaisPeriodo = visiveis.map((campanha) => metricasPeriodo.get(campanha.id) ?? METRICAS_PERIODO_VAZIAS);
  const totalClientes = totaisPeriodo.reduce((acc, item) => acc + item.clientes, 0);
  const custoReal = totaisPeriodo.reduce((acc, item) => acc + item.custoReal, 0);
  const receitaLiquida = totaisPeriodo.reduce((acc, item) => acc + item.receitaLiquida, 0);
  const receitaLiquidaServico = totaisPeriodo.reduce((acc, item) => acc + item.receitaLiquidaServico, 0);
  const receitaLiquidaProduto = totaisPeriodo.reduce((acc, item) => acc + item.receitaLiquidaProduto, 0);

  function executarLocal(tarefa: () => Promise<void>) {
    setErroLocal(null);
    startLocalTransition(async () => {
      try {
        await tarefa();
        router.refresh();
      } catch (error) {
        setErroLocal(error instanceof Error ? error.message : "Não foi possível concluir a operação.");
      }
    });
  }

  return (
    <section className="grid gap-6">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3 rounded-2xl border border-white/[0.10] bg-white/[0.055] px-4 py-3">
        <div className="grid gap-1.5">
          <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500">Situação</span>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Situação da campanha">
            {SITUACOES_FILTRO.map((item) => (
              <button
                key={item.valor}
                type="button"
                aria-pressed={situacao === item.valor}
                onClick={() => setSituacao(item.valor)}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold ${situacao === item.valor ? "border-violet-300/15 bg-violet-400/10 text-violet-100" : "border-white/[0.10] bg-white/[0.06] text-slate-300 hover:bg-white/[0.10]"}`}
              >
                {item.rotulo} ({quantidadeDaSituacao(item.valor)})
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-1.5">
          <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500">Período</span>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Período">
          {([
            ["mes", "Mês atual"],
            ["7d", "Últimos 7 dias"],
            ["30d", "Últimos 30 dias"],
            ["custom", "Personalizado"],
          ] as const).map(([chave, rotulo]) => (
            <button
              key={chave}
              type="button"
              aria-pressed={atalho === chave}
              onClick={() => escolherAtalho(chave)}
              className={`rounded-xl border px-3 py-2 text-xs font-semibold ${atalho === chave ? "border-violet-300/15 bg-violet-400/10 text-violet-100" : "border-white/[0.10] bg-white/[0.06] text-slate-300 hover:bg-white/[0.10]"}`}
            >
              {rotulo}
            </button>
          ))}
        </div>
        </div>
        {atalho === "custom" ? (
          <div className="flex flex-wrap items-end gap-3">
            <Input label="Data inicial" type="date" value={periodo.de} onChange={(valor) => mudarData("de", valor)} />
            <Input label="Data final" type="date" value={periodo.ate} onChange={(valor) => mudarData("ate", valor)} />
          </div>
        ) : null}
        <div className="grid gap-1.5">
          <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500">Visualização</span>
          <div className="flex gap-2" role="group" aria-label="Visualização">
            {([
              ["cartoes", "Cartões"],
              ["tabela", "Tabela"],
            ] as const).map(([chave, rotulo]) => (
              <button
                key={chave}
                type="button"
                aria-pressed={visao === chave}
                onClick={() => setVisao(chave)}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold ${visao === chave ? "border-violet-300/15 bg-violet-400/10 text-violet-100" : "border-white/[0.10] bg-white/[0.06] text-slate-300 hover:bg-white/[0.10]"}`}
              >
                {rotulo}
              </button>
            ))}
          </div>
        </div>
        <p className="text-xs text-slate-400 lg:ml-auto">
          Mostrando {situacaoAtual.frase} de {formatarDiaCurto(periodo.de)} a {formatarDiaCurto(periodo.ate)}. O orçamento é o planejado e não muda com o período.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <CampaignInsight label={situacaoAtual.titulo} value={String(visiveis.length)} />
        <CampaignInsight label="Clientes atribuídos" value={String(totalClientes)} />
        <CampaignInsight label="Custo real em Ads" value={formatarMoeda(custoReal)} />
        <CampaignInsight
          label="Receita líquida atribuída"
          value={formatarMoeda(receitaLiquida)}
          detail={`Serviço ${formatarMoeda(receitaLiquidaServico)} · Produto ${formatarMoeda(receitaLiquidaProduto)}`}
        />
      </div>

      {erroLocal ? <div className="rounded-2xl border border-rose-300/20 bg-rose-400/10 p-3 text-sm text-rose-100">{erroLocal}</div> : null}

      {visao === "cartoes" ? (
        visiveis.length === 0 ? (
          <div className="premium-card-soft p-10 text-center text-slate-500">
            {campanhas.length === 0
              ? "Nenhuma campanha cadastrada."
              : `Nenhuma campanha ${situacaoAtual.rotulo.slice(0, -1).toLowerCase()}. Escolha outra situação acima para ver as demais.`}
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
            {visiveis.map((campanha) => (
              <CartaoCampanha
                key={campanha.id}
                campanha={campanha}
                m={metricasPeriodo.get(campanha.id) ?? METRICAS_PERIODO_VAZIAS}
                gasto30={gasto30Dias.get(campanha.id) ?? 0}
                gastoGoogle={gastoGoogle.get(campanha.id) ?? null}
                googleIncompleto={googleIncompleto.has(campanha.id)}
                podeGerenciar={podeGerenciar}
                disabled={isPending || pendingLocal}
                onEditar={() => onEditar(campanha)}
                onVincularCliente={() => setVincular(campanha)}
                onLancarCusto={() => setCusto(campanha)}
                onVincularReceita={() => setReceita(campanha)}
                onVerReceita={() => setDetalheReceita(campanha)}
                funil={funilPorCampanha.get(campanha.id)}
                onVerPessoas={() => setPessoasCampanha(campanha)}
                onExcluir={() => onDelete(campanha.id)}
              />
            ))}
          </div>
        )
      ) : null}

      {visao === "tabela" ? (
      <div className="premium-table overflow-x-auto">
        <table className="w-full min-w-[1500px] text-left text-sm">
          <thead className="border-b border-white/[0.10] bg-white/[0.045] text-xs uppercase tracking-[0.18em] text-slate-500">
            <tr>
              <th className="px-5 py-4">Campanha</th>
              <th className="px-5 py-4">Clientes pagas</th>
              <th className="px-5 py-4">Leads</th>
              <th className="px-5 py-4">Custo real</th>
              <th className="px-5 py-4">Anúncio por cliente paga</th>
              <th className="px-5 py-4">Custo por lead</th>
              <th className="px-5 py-4">Receita de serviço</th>
              <th className="px-5 py-4">Receita de produto</th>
              <th className="px-5 py-4">Receita total</th>
              <th className="px-5 py-4">Taxas</th>
              <th className="px-5 py-4">Sobrou</th>
              <th className="px-5 py-4">Retorno só serviço</th>
              <th className="px-5 py-4">Retorno com tudo</th>
              <th className="px-5 py-4 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.08]">
            {visiveis.length === 0 ? (
              <tr><td colSpan={14} className="px-5 py-10 text-center text-slate-500">{campanhas.length === 0 ? "Nenhuma campanha cadastrada." : `Nenhuma campanha ${situacaoAtual.rotulo.slice(0, -1).toLowerCase()}. Escolha outra situação acima para ver as demais.`}</td></tr>
            ) : visiveis.map((campanha) => {
              const m = metricasPeriodo.get(campanha.id) ?? METRICAS_PERIODO_VAZIAS;
              const etiqueta = etiquetaComGoogle(etiquetaDaCampanha(m), m, gastoGoogle.get(campanha.id) ?? null, googleIncompleto.has(campanha.id));
              const custoCliente = custoPor(m.custoReal, m.clientes);
              const custoLead = custoPor(m.custoReal, m.leads);
              const gasto30 = gasto30Dias.get(campanha.id) ?? 0;
              return (
                <tr key={campanha.id} className="text-slate-300 hover:bg-white/[0.035]">
                  <td className="max-w-[300px] px-5 py-4">
                    <p className="line-clamp-2 font-semibold text-white" title={campanha.nome}>{campanha.nome}</p>
                    <p className="mt-1 text-xs text-slate-500">{campanha.canal} · {campanha.status}</p>
                    <span className={`mt-2 inline-block rounded-full border px-2.5 py-1 text-[11px] font-semibold ${CLASSE_DA_ETIQUETA[etiqueta.tom]}`}>{etiqueta.texto}</span>
                  </td>
                  <td className="px-5 py-4">
                    {m.clientes}
                    {m.agendadas > 0 ? <p className="mt-1 text-[11px] text-sky-300">+{m.agendadas} agendada{m.agendadas === 1 ? "" : "s"}</p> : null}
                    {m.clientesPorIndicacao > 0 ? (
                      <p className="mt-1 text-[11px] text-slate-500" title="Não entram no custo por cliente">+{m.clientesPorIndicacao} por indicação</p>
                    ) : null}
                    {m.clientesSoPagina > 0 ? (
                      <p className="mt-1 text-[11px] text-slate-500" title="Caíram na página da campanha mas vieram de outra origem (Direto, Orgânico, Instagram, Perfil da Empresa). Não entram nos números da campanha paga.">
                        +{m.clientesSoPagina} só pela página
                      </p>
                    ) : null}
                  </td>
                  <td className="px-5 py-4">
                    {m.leads}
                    {m.leadsSoPagina > 0 ? (
                      <p className="mt-1 text-[11px] text-slate-500" title="Caíram na página da campanha mas vieram de outra origem (Direto, Orgânico, Instagram, Perfil da Empresa). Não entram nos números da campanha paga.">
                        +{m.leadsSoPagina} só pela página
                      </p>
                    ) : null}
                  </td>
                  <td className="px-5 py-4">
                    <p className="text-rose-200">{formatarMoeda(m.custoReal)}</p>
                    {campanha.investimento > 0 ? <p className="mt-1 text-xs text-slate-500">Orçamento {formatarMoeda(campanha.investimento)}</p> : null}
                    <AvisoOrcamento orcamento={campanha.investimento} gasto30={gasto30} className="mt-0.5 text-xs" />
                    <AvisoGastoGoogle crm={m.custoReal - m.impostosMeta} google={gastoGoogle.get(campanha.id) ?? null} curto />
                  </td>
                  <td className="px-5 py-4">{custoCliente === null ? "—" : formatarMoeda(custoCliente)}</td>
                  <td className="px-5 py-4">{custoLead === null ? "—" : formatarMoeda(custoLead)}</td>
                  <td className="px-5 py-4 text-emerald-200">{formatarMoeda(m.receitaServico)}</td>
                  <td className="px-5 py-4 text-cyan-200">{formatarMoeda(m.receitaProduto)}</td>
                  <td className="px-5 py-4 font-semibold text-emerald-200">
                    <button
                      type="button"
                      onClick={() => setDetalheReceita(campanha)}
                      title="Ver o que compõe este valor"
                      className="underline decoration-dotted underline-offset-4 hover:text-emerald-100"
                    >
                      {formatarMoeda(m.receitaBruta)}
                    </button>
                  </td>
                  <td className="px-5 py-4">{formatarMoeda(m.taxasPagamento)}</td>
                  <td className={`px-5 py-4 font-semibold ${COR_DO_RESULTADO[etiqueta.tom]}`} title="Depois do anúncio, taxas e custo dos atendimentos">
                    {formatarMoeda(m.resultado)}
                    {m.custoAtendimentos > 0 ? <p className="mt-1 text-[11px] font-normal text-slate-500">custo atend. {formatarMoeda(m.custoAtendimentos)}</p> : null}
                  </td>
                  <td className="px-5 py-4">
                    {m.roasServico === null ? (
                      <span className="text-slate-500">Sem custo</span>
                    ) : (
                      <>
                        <p className={`font-semibold ${m.roasServico >= 1 ? "text-emerald-600" : "text-rose-600"}`}>{formatarMoeda(m.roasServico)}</p>
                        <p className="text-xs text-slate-500">para cada R$ 1 gasto</p>
                      </>
                    )}
                  </td>
                  <td className="px-5 py-4">
                    {m.roas === null ? (
                      <span className="text-slate-500">Sem custo</span>
                    ) : (
                      <>
                        <p className={`font-semibold ${m.roas >= 1 ? "text-emerald-600" : "text-rose-600"}`}>{formatarMoeda(m.roas)}</p>
                        <p className="text-xs text-slate-500">para cada R$ 1 gasto</p>
                      </>
                    )}
                  </td>
                  <td className="px-5 py-4 text-right">
                    {podeGerenciar ? <div className="flex items-center justify-end gap-2">
                      <button type="button" onClick={() => onEditar(campanha)} disabled={isPending || pendingLocal} className="rounded-xl border border-violet-300/15 bg-violet-400/10 px-3 py-2 text-xs font-semibold text-violet-100">Editar</button>
                      <MenuAcoesCampanha
                        disabled={isPending || pendingLocal}
                        onVincularCliente={() => setVincular(campanha)}
                        onLancarCusto={() => setCusto(campanha)}
                        onVincularReceita={() => setReceita(campanha)}
                        onExcluir={() => onDelete(campanha.id)}
                      />
                    </div> : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      ) : null}

      <VincularClienteCampanhaModal
        campanha={vincular}
        clientes={clientes}
        disabled={pendingLocal}
        onClose={() => setVincular(null)}
        onSubmit={(clienteId, vincularReceitasExistentes) => executarLocal(async () => {
          if (!vincular) return;
          await vincularClienteCampanha({ campanhaId: vincular.id, clienteId, vincularReceitasExistentes });
          setVincular(null);
        })}
      />
      <ReceitaCampanhaModal
        campanha={receita}
        receitas={receitasSemCampanha}
        disabled={pendingLocal}
        onClose={() => setReceita(null)}
        onSubmit={(lancamentoId) => executarLocal(async () => {
          if (!receita) return;
          await vincularReceitaCampanha({ campanhaId: receita.id, lancamentoId });
          setReceita(null);
        })}
      />
      {pessoasCampanha ? (
        <PessoasCampanhaModal
          campanha={pessoasCampanha}
          leads={leads.filter((lead) => lead.cliquePago && lead.campanhaId === pessoasCampanha.id)}
          onClose={() => setPessoasCampanha(null)}
          onAbrirLead={(lead) => {
            setPessoasCampanha(null);
            onAbrirLead(lead);
          }}
        />
      ) : null}
      <ReceitaDetalheModal
        key={detalheReceita?.id ?? "fechado"}
        campanha={detalheReceita}
        itens={itensReceita}
        periodo={periodo}
        podeGerenciar={podeGerenciar}
        disabled={pendingLocal}
        erro={erroLocal}
        onClose={() => setDetalheReceita(null)}
        onDesvincular={(item) => executarLocal(async () => {
          await desvincularReceitaCampanha({ tipo: item.tipo, id: item.id });
        })}
      />
      <CustoCampanhaModal
        campanha={custo}
        contas={contas}
        disabled={pendingLocal}
        onClose={() => setCusto(null)}
        onSubmit={(dados) => executarLocal(async () => {
          if (!custo) return;
          await registrarCustoCampanha({ campanhaId: custo.id, ...dados });
          setCusto(null);
        })}
      />
    </section>
  );
}

/**
 * Orcamento x gasto dos ultimos 30 dias: vermelho se passou, verde se esta
 * dentro. Sem orcamento cadastrado, nao mostra nada.
 */
/** Se o gasto do CRM nao bate com o Google, nao mostra "Dando lucro" como certo. */
function etiquetaComGoogle(
  etiqueta: { texto: string; tom: TomDaEtiqueta },
  m: MetricasPeriodo,
  google: number | null,
  googleIncompleto = false,
): { texto: string; tom: TomDaEtiqueta } {
  if (googleIncompleto && (etiqueta.tom === "bom" || etiqueta.tom === "neutro")) {
    return { texto: "Gasto do Google pode estar incompleto", tom: "atencao" };
  }
  if (google === null || gastoBateComGoogle(m.custoReal - m.impostosMeta, google)) return etiqueta;
  if (etiqueta.tom === "bom" || etiqueta.tom === "neutro") return { texto: "Conferir gasto (não bate com o Google)", tom: "atencao" };
  return etiqueta;
}

/** Avisa quando o gasto lancado no CRM nao bate com o que o Google mostra. */
function AvisoGastoGoogle({ crm, google, curto = false }: { crm: number; google: number | null; curto?: boolean }) {
  if (google === null || gastoBateComGoogle(crm, google)) return null;
  const falta = Math.round((google - crm) * 100) / 100;
  return (
    <Link
      href="/marketing/gasto-google-ads"
      title="O gasto lançado no CRM está diferente do que o Google Ads mostra neste período. Toque para acertar."
      className={`${curto ? "mt-1 block text-[11px]" : "ml-[60px] block rounded-lg bg-amber-50 px-2 py-1 text-[11px] dark:bg-amber-400/10"} font-semibold text-amber-700 underline decoration-dotted underline-offset-2 dark:text-amber-300`}
    >
      {curto
        ? `Google: ${formatarMoeda(google)} (${falta > 0 ? "falta" : "sobra"} ${formatarMoeda(Math.abs(falta))})`
        : `Gasto não bate com o Google: o Google mostra ${formatarMoeda(google)} no período, o CRM tem ${formatarMoeda(crm)} (${falta > 0 ? "falta" : "sobra"} ${formatarMoeda(Math.abs(falta))}). O resultado acima pode estar errado.`}
    </Link>
  );
}

function AvisoOrcamento({ orcamento, gasto30, className = "" }: { orcamento: number; gasto30: number; className?: string }) {
  if (!(orcamento > 0)) return null;
  const passou = gasto30 > orcamento;
  return (
    <p className={`font-semibold ${passou ? "text-rose-600 dark:text-rose-300" : "text-emerald-600 dark:text-emerald-300"} ${className}`}>
      {passou
        ? `Últimos 30 dias: gasto de ${formatarMoeda(gasto30)} passou do orçamento`
        : `Últimos 30 dias: ${formatarMoeda(gasto30)} gastos, dentro do orçamento`}
    </p>
  );
}

/** Maximo que aceita pagar de anuncio por cliente (vazio = R$ 130) e "medir a partir de". */
function LimitePorCliente({
  campanhaId,
  limite,
  desde,
  podeGerenciar,
}: {
  campanhaId: number;
  limite: number | null;
  desde: string | null;
  podeGerenciar: boolean;
}) {
  const router = useRouter();
  const [valor, setValor] = useState(limite === null ? "" : String(limite).replace(".", ","));
  const [data, setData] = useState(desde ?? "");
  const [estado, setEstado] = useState<"" | "salvando" | "salvo" | "erro">("");
  const [erro, setErro] = useState("");
  const atual = limite ?? 130;
  const texto = valor.trim();
  const digitado = texto ? Number(texto.includes(",") ? texto.replace(/\./g, "").replace(",", ".") : texto) : null;
  const mudou = (digitado ?? null) !== (limite ?? null) || (data || null) !== (desde ?? null);
  const avisoDesde = desde ? `Medindo desde ${desde.slice(8, 10)}/${desde.slice(5, 7)}` : null;

  async function salvar() {
    if (digitado !== null && !(digitado > 0)) {
      setEstado("erro");
      setErro("Valor inválido.");
      return;
    }
    setEstado("salvando");
    try {
      await salvarLimitePorCliente(campanhaId, digitado, data || null);
      setEstado("salvo");
      router.refresh();
    } catch (falha) {
      setEstado("erro");
      setErro(falha instanceof Error ? falha.message : "Não foi possível salvar.");
    }
  }

  if (!podeGerenciar) {
    return (
      <p className="text-xs text-slate-500">
        Máximo que aceito pagar de anúncio por cliente: <strong className="text-slate-300">{formatarMoeda(atual)}</strong>
        {avisoDesde ? <span className="ml-2 text-[11px] text-violet-400">{avisoDesde}</span> : null}
      </p>
    );
  }
  return (
    <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-400">
        <label className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <span className="min-w-0 flex-1">Máximo que aceito pagar de anúncio por cliente</span>
          <span className="flex items-center gap-1">
            R$
            <input
              inputMode="decimal"
              value={valor}
              placeholder="130"
              onChange={(evento) => {
                setValor(evento.target.value);
                setEstado("");
              }}
              className="h-8 w-20 rounded-lg border border-white/[0.12] bg-transparent px-2 text-right text-sm font-semibold text-slate-100"
            />
          </span>
        </label>
        <label className="flex items-center gap-2">
          <span>Medir a partir de</span>
          <input
            type="date"
            value={data}
            onChange={(evento) => {
              setData(evento.target.value);
              setEstado("");
            }}
            className="h-8 rounded-lg border border-white/[0.12] bg-transparent px-2 text-sm font-semibold text-slate-100"
          />
          {data ? (
            <button
              type="button"
              onClick={() => {
                setData("");
                setEstado("");
              }}
              className="text-[11px] font-semibold text-slate-400 underline"
            >
              limpar
            </button>
          ) : null}
        </label>
        {mudou ? (
          <button
            type="button"
            onClick={salvar}
            disabled={estado === "salvando"}
            className="h-8 rounded-lg bg-violet-600 px-3 text-xs font-semibold text-white disabled:opacity-60"
          >
            {estado === "salvando" ? "Salvando..." : "Salvar"}
          </button>
        ) : null}
      </div>
      {avisoDesde && !mudou ? <p className="mt-1 text-[11px] font-semibold text-violet-400">{avisoDesde}</p> : null}
      {estado === "salvo" ? <p className="mt-1 text-[11px] font-semibold text-emerald-500">Salvo. Os alertas já usam estes valores.</p> : null}
      {estado === "erro" ? <p className="mt-1 text-[11px] font-semibold text-rose-500">{erro}</p> : null}
      {!valor.trim() || !data ? (
        <p className="mt-1 text-[11px] text-slate-500">
          {[!valor.trim() ? "Máximo em branco = R$ 130" : "", !data ? "data em branco = últimos 14 dias" : ""].filter(Boolean).join("; ")}.
        </p>
      ) : null}
    </div>
  );
}

function CartaoCampanha({ campanha, m, gasto30, gastoGoogle, googleIncompleto = false, podeGerenciar, disabled, onEditar, onVincularCliente, onLancarCusto, onVincularReceita, onVerReceita, funil, onVerPessoas, onExcluir }: {
  /** Gasto dos ultimos 30 dias (base do aviso de orcamento). */
  gasto30: number;
  gastoGoogle: number | null;
  googleIncompleto?: boolean;
  funil?: { fecharam: number; agendados: number; conversa: number; perdidos: number };
  onVerPessoas: () => void;
  campanha: MarketingCampanha;
  m: MetricasPeriodo;
  podeGerenciar: boolean;
  disabled: boolean;
  onEditar: () => void;
  onVincularCliente: () => void;
  onLancarCusto: () => void;
  onVincularReceita: () => void;
  onVerReceita: () => void;
  onExcluir: () => void;
}) {
  const etiqueta = etiquetaComGoogle(etiquetaDaCampanha(m), m, gastoGoogle, googleIncompleto);
  const custoCliente = custoPor(m.custoReal, m.clientes);
  const custoLead = custoPor(m.custoReal, m.leads);
  const escala = Math.max(m.receitaBruta, m.custoReal);
  const parteServico = m.receitaBruta > 0 ? (m.receitaServico / m.receitaBruta) * 100 : 0;
  // Responde: o anuncio se paga so com o servico? Precisa do produto? Nem assim?
  // Ja conta o custo dos atendimentos: so diz que paga se sobrar de verdade.
  const veredicto =
    m.custoReal <= 0
      ? null
      : etiqueta.tom === "bom"
        ? m.roasServico !== null && m.roasServico >= 1
          ? { texto: "O serviço sozinho já paga o anúncio e sobra", classe: "text-emerald-600" }
          : { texto: "Só sobra dinheiro com a venda de produto", classe: "text-amber-600" }
        : m.roas !== null && m.roas >= 1
          ? { texto: "Paga o anúncio, mas quase não sobra depois do custo dos atendimentos", classe: "text-amber-600" }
          : { texto: "O que entrou não paga nem o anúncio", classe: "text-rose-600" };
  const largura = (valor: number) => (escala > 0 && valor > 0 ? Math.max(3, Math.round((valor / escala) * 100)) : 0);
  // Cores direto no estilo para o tema nao alterar o verde/amarelo.
  const corDaSituacao =
    campanha.status === "Ativa" ? "#10b981" : campanha.status === "Pausada" ? "#f59e0b" : "#94a3b8";

  return (
    <article className="premium-card-soft flex flex-col gap-5 p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="line-clamp-2 min-h-[2.75rem] text-base font-semibold leading-snug text-white" title={campanha.nome}>{campanha.nome}</p>
          <p className="mt-1.5 flex items-center gap-2 text-xs text-slate-500">
            <span className="size-2 rounded-full" style={{ backgroundColor: corDaSituacao }} />
            {campanha.canal} · {campanha.status}
          </p>
        </div>
        <span className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${CLASSE_DA_ETIQUETA[etiqueta.tom]}`}>{etiqueta.texto}</span>
      </div>

      {googleIncompleto ? (
        <Link
          href="/marketing/gasto-google-ads"
          className="-mt-2 block rounded-xl border border-amber-300/30 bg-amber-400/10 px-3 py-2 text-xs font-semibold text-amber-700 dark:text-amber-200"
        >
          Gasto do Google pode estar incompleto: o CRM não bate com o que o Google mandou desde 01/06. O resultado pode
          mostrar lucro que não existe. Toque para acertar.
        </Link>
      ) : null}
      {campanha.alertasAnuncio && campanha.alertasAnuncio.length > 0 ? (
        <div className="-mt-2 grid gap-1.5">
          {campanha.alertasAnuncio.map((alerta) => (
            <div
              key={alerta.titulo}
              className={`rounded-xl border px-3 py-2 text-xs ${
                alerta.nivel === "vermelho"
                  ? "border-rose-300/30 bg-rose-400/10 text-rose-700 dark:text-rose-200"
                  : "border-amber-300/30 bg-amber-400/10 text-amber-700 dark:text-amber-200"
              }`}
            >
              <strong>{alerta.titulo}</strong> · <span className="font-normal">{alerta.motivo}</span>
              <span className="mt-0.5 block text-[10px] font-normal opacity-80">
                {campanha.medirAlertaDesde && campanha.medirAlertaDesde > somarDias(hojeNoFuso(), -13)
                  ? `Desde ${campanha.medirAlertaDesde.slice(8, 10)}/${campanha.medirAlertaDesde.slice(5, 7)}`
                  : "Últimos 14 dias"}
              </span>
            </div>
          ))}
        </div>
      ) : null}

      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500">Sobrou no período</p>
          <p className={`mt-1 text-3xl font-bold tracking-tight ${COR_DO_RESULTADO[etiqueta.tom]}`}>{formatarMoeda(m.resultado)}</p>
          <p className="mt-0.5 text-[11px] text-slate-500">depois do anúncio, taxas e custo dos atendimentos</p>
        </div>
        <div className="text-right">
          {m.roas === null ? (
            <p className="text-xs text-slate-500">Sem custo</p>
          ) : (
            <>
              <p className="text-[11px] text-slate-500">Retorno para cada R$ 1 gasto</p>
              <p className="mt-1 text-sm">
                <span className="text-slate-500">Só serviço </span>
                <strong className={`text-lg ${(m.roasServico ?? 0) >= 1 ? "text-emerald-600" : "text-rose-600"}`}>{formatarMoeda(m.roasServico ?? 0)}</strong>
              </p>
              <p className="text-sm">
                <span className="text-slate-500">Com tudo </span>
                <strong className={`text-lg ${m.roas >= 1 ? "text-emerald-600" : "text-rose-600"}`}>{formatarMoeda(m.roas)}</strong>
              </p>
            </>
          )}
        </div>
      </div>

      <div className="grid gap-2.5">
        <div className="flex items-center gap-3">
          <span className="w-12 shrink-0 text-xs text-slate-500">Entrou</span>
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-white/10">
            <div className="flex h-full overflow-hidden rounded-full" style={{ width: `${largura(m.receitaBruta)}%` }}>
              <div className="h-full" style={{ width: `${parteServico}%`, backgroundColor: "#10b981" }} />
              <div className="h-full" style={{ width: `${100 - parteServico}%`, backgroundColor: "#38bdf8" }} />
            </div>
          </div>
          <button
            type="button"
            onClick={onVerReceita}
            title="Ver o que compõe este valor"
            className="w-28 shrink-0 text-right text-sm font-semibold text-emerald-200 underline decoration-dotted underline-offset-4 hover:text-emerald-100"
          >
            {formatarMoeda(m.receitaBruta)}
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pl-[60px] text-xs">
          <span className="inline-flex items-center gap-1.5 text-slate-500">
            <span className="size-2 rounded-full" style={{ backgroundColor: "#10b981" }} />
            Serviço <strong className="text-emerald-200">{formatarMoeda(m.receitaServico)}</strong>
          </span>
          <span className="inline-flex items-center gap-1.5 text-slate-500">
            <span className="size-2 rounded-full" style={{ backgroundColor: "#38bdf8" }} />
            Produto <strong className="text-cyan-200">{formatarMoeda(m.receitaProduto)}</strong>
          </span>
        </div>
        <div className="flex items-center gap-3">
          <span className="w-12 shrink-0 text-xs text-slate-500">Gastou</span>
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-white/10">
            <div className="h-full rounded-full" style={{ width: `${largura(m.custoReal)}%`, backgroundColor: "#fb7185" }} />
          </div>
          <span className="w-28 shrink-0 text-right text-sm font-semibold text-rose-200">{formatarMoeda(m.custoReal)}</span>
        </div>
        {m.impostosMeta > 0 ? (
          <p className="pl-[60px] text-xs text-slate-500">
            Anúncio <strong className="text-slate-300">{formatarMoeda(m.custoReal - m.impostosMeta)}</strong>
            {" + "}Impostos <strong className="text-slate-300">{formatarMoeda(m.impostosMeta)}</strong>
            {" = "}Custo real <strong className="text-rose-200">{formatarMoeda(m.custoReal)}</strong>
          </p>
        ) : null}
        <AvisoGastoGoogle crm={m.custoReal - m.impostosMeta} google={gastoGoogle} />
        {m.custoAtendimentos > 0 ? (
          <p className="pl-[60px] text-xs text-slate-500" title="Custo por atendimento de cada procedimento (Configurações > Serviços) + custo dos produtos vendidos">
            Custo dos atendimentos (material, tempo e produtos) <strong className="text-rose-200">{formatarMoeda(m.custoAtendimentos)}</strong>
          </p>
        ) : null}
        {m.sinais > 0 ? (
          <p className="pl-[60px] text-xs text-slate-500" title="Sinal de agendamento: só entra em Entrou quando a cliente for atendida">
            Sinais recebidos: <strong className="text-slate-300">{formatarMoeda(m.sinais)}</strong> (entram quando a cliente for atendida)
          </p>
        ) : null}
        {veredicto ? <p className={`pl-[60px] text-xs font-semibold ${veredicto.classe}`}>{veredicto.texto}</p> : null}
      </div>

      <LimitePorCliente
        campanhaId={campanha.id}
        limite={campanha.limitePorCliente ?? null}
        desde={campanha.medirAlertaDesde ?? null}
        podeGerenciar={podeGerenciar}
      />

      <div className="grid grid-cols-2 gap-x-3 gap-y-4 border-t border-white/[0.08] pt-4 sm:grid-cols-4">
        <div>
          <p className="text-base font-semibold text-white">{m.clientes}</p>
          <p className="text-[11px] text-slate-500">Clientes atendidas e pagas</p>
          {m.agendadas > 0 ? <p className="mt-0.5 text-[11px] text-sky-300">+{m.agendadas} agendada{m.agendadas === 1 ? "" : "s"}</p> : null}
          {m.clientesPorIndicacao > 0 ? (
            <p className="mt-0.5 text-[11px] text-slate-500" title="Indicadas por clientes do anúncio: não entram no custo por cliente">
              +{m.clientesPorIndicacao} por indicação
            </p>
          ) : null}
        </div>
        <div>
          <p className="text-base font-semibold text-white">{m.leads}</p>
          <p className="text-[11px] text-slate-500">Leads</p>
        </div>
        <div>
          <p className="text-base font-semibold text-white">{custoCliente === null ? "—" : formatarMoeda(custoCliente)}</p>
          <p className="text-[11px] text-slate-500">Anúncio por cliente paga</p>
        </div>
        <div>
          <p className="text-base font-semibold text-white">{custoLead === null ? "—" : formatarMoeda(custoLead)}</p>
          <p className="text-[11px] text-slate-500">Custo por lead</p>
        </div>
      </div>

      {funil ? (
        <button
          type="button"
          onClick={onVerPessoas}
          title="Ver cada pessoa que veio do anúncio e a situação dela"
          className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-violet-300/20 bg-violet-400/8 px-3 py-2 text-left text-xs text-slate-300 transition hover:bg-violet-400/15"
        >
          <span className="font-semibold text-violet-200">Do anúncio até hoje:</span>
          <span><strong className="text-emerald-300">{funil.fecharam}</strong> fecharam</span>
          <span><strong className="text-sky-300">{funil.agendados}</strong> agendados</span>
          <span><strong className="text-white">{funil.conversa}</strong> em conversa</span>
          {funil.perdidos > 0 ? <span><strong className="text-slate-400">{funil.perdidos}</strong> perdidos</span> : null}
          <span className="ml-auto font-semibold text-violet-200 underline decoration-dotted underline-offset-4">Ver pessoas</span>
        </button>
      ) : null}

      {m.clientesSoPagina > 0 || m.leadsSoPagina > 0 || m.receitaSoPagina > 0 ? (
        <p className="rounded-xl bg-slate-100 px-3 py-2 text-[11px] leading-4 text-slate-600 dark:bg-white/[0.06] dark:text-slate-400" title="Caíram na página da campanha mas vieram de outra origem (Direto, Orgânico, Instagram, Perfil da Empresa). Não entram nos números da campanha paga.">
          Só pela página (outra origem, fora dos números acima): {m.clientesSoPagina} cliente(s), {m.leadsSoPagina} lead(s)
          {m.receitaSoPagina > 0 ? ` e ${formatarMoeda(m.receitaSoPagina)} em vendas` : ""}.
        </p>
      ) : null}

      <div className="mt-auto flex items-end justify-between gap-3">
        <div className="min-w-0 text-xs text-slate-500">
          <p>
            Orçamento {formatarMoeda(campanha.investimento)}
            {m.taxasPagamento > 0 ? ` · Taxas ${formatarMoeda(m.taxasPagamento)}` : ""}
          </p>
          <AvisoOrcamento orcamento={campanha.investimento} gasto30={gasto30} className="mt-0.5" />
        </div>
        {podeGerenciar ? (
          <div className="flex shrink-0 items-center gap-2">
            <button type="button" onClick={onEditar} disabled={disabled} className="rounded-xl border border-violet-300/15 bg-violet-400/10 px-3 py-2 text-xs font-semibold text-violet-100">Editar</button>
            <MenuAcoesCampanha
              disabled={disabled}
              onVincularCliente={onVincularCliente}
              onLancarCusto={onLancarCusto}
              onVincularReceita={onVincularReceita}
              onExcluir={onExcluir}
            />
          </div>
        ) : null}
      </div>
    </article>
  );
}

const COR_DO_RESULTADO: Record<TomDaEtiqueta, string> = {
  bom: "text-emerald-600",
  atencao: "text-amber-600",
  ruim: "text-rose-600",
  neutro: "text-slate-400",
};

function MenuAcoesCampanha({ disabled, onVincularCliente, onLancarCusto, onVincularReceita, onExcluir }: {
  disabled: boolean;
  onVincularCliente: () => void;
  onLancarCusto: () => void;
  onVincularReceita: () => void;
  onExcluir: () => void;
}) {
  const botaoRef = useRef<HTMLButtonElement>(null);
  const [aberto, setAberto] = useState<{
    top?: number;
    bottom?: number;
    right: number;
    maxAltura: number;
    destino: Element;
  } | null>(null);

  useEffect(() => {
    if (!aberto) return;
    const abriuEm = Date.now();
    const fechar = () => setAberto(null);
    const aoRolar = () => {
      // Ignora a rolagem que acabou de acontecer para chegar ate o botao.
      if (Date.now() - abriuEm > 300) fechar();
    };
    const aoTecla = (event: KeyboardEvent) => {
      if (event.key === "Escape") fechar();
    };
    window.addEventListener("resize", fechar);
    window.addEventListener("scroll", aoRolar, true);
    window.addEventListener("keydown", aoTecla);
    return () => {
      window.removeEventListener("resize", fechar);
      window.removeEventListener("scroll", aoRolar, true);
      window.removeEventListener("keydown", aoTecla);
    };
  }, [aberto]);

  function alternar() {
    if (aberto) {
      setAberto(null);
      return;
    }
    const botao = botaoRef.current;
    if (!botao) return;
    const caixa = botao.getBoundingClientRect();
    // O menu tem uns 210px de altura. Se nao couber embaixo do botao (linha
    // no fim da tela), abre para CIMA; se faltar espaco dos dois lados, usa o
    // maior e deixa rolar dentro do menu - nunca fica cortado.
    const margem = 12;
    const espacoAbaixo = window.innerHeight - caixa.bottom - margem;
    const espacoAcima = caixa.top - margem;
    const abrirParaBaixo = espacoAbaixo >= 210 || espacoAbaixo >= espacoAcima;
    const destino = botao.closest(".app-shell") ?? document.body;

    setAberto(
      abrirParaBaixo
        ? {
            top: caixa.bottom + 6,
            right: window.innerWidth - caixa.right,
            maxAltura: Math.max(120, espacoAbaixo),
            destino,
          }
        : {
            bottom: window.innerHeight - caixa.top + 6,
            right: window.innerWidth - caixa.right,
            maxAltura: Math.max(120, espacoAcima),
            destino,
          },
    );
  }

  function escolher(acao: () => void) {
    setAberto(null);
    acao();
  }

  const itemClasse = "block w-full rounded-xl bg-transparent px-3 py-2 text-left font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:text-slate-200 dark:hover:bg-white/[0.08]";

  return (
    <>
      <button
        ref={botaoRef}
        type="button"
        onClick={alternar}
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={Boolean(aberto)}
        className="inline-flex items-center gap-1 rounded-xl border border-white/[0.10] bg-white/[0.06] px-3 py-2 text-xs font-semibold text-slate-300 hover:bg-white/[0.10] disabled:opacity-50"
      >
        Mais
        <ChevronDown className="size-3.5" />
      </button>
      {aberto
        ? createPortal(
            <>
              <div className="fixed inset-0 z-[90]" onClick={() => setAberto(null)} />
              <div
                role="menu"
                style={{
                  top: aberto.top,
                  bottom: aberto.bottom,
                  right: aberto.right,
                  maxHeight: aberto.maxAltura,
                }}
                className="fixed z-[100] w-56 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-1.5 text-sm shadow-xl dark:border-white/10 dark:bg-[#1d2437]"
              >
                <button type="button" role="menuitem" onClick={() => escolher(onVincularCliente)} className={itemClasse}>Vincular cliente</button>
                <button type="button" role="menuitem" onClick={() => escolher(onLancarCusto)} className={itemClasse}>Lançar custo</button>
                <button type="button" role="menuitem" onClick={() => escolher(onVincularReceita)} className={itemClasse}>Vincular receita</button>
                <div className="my-1 border-t border-slate-200 dark:border-white/10" />
                <button type="button" role="menuitem" onClick={() => escolher(onExcluir)} className="block w-full rounded-xl bg-transparent px-3 py-2 text-left font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-400/10">Excluir campanha</button>
              </div>
            </>,
            aberto.destino,
          )
        : null}
    </>
  );
}

function CampaignInsight({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="flex flex-col justify-center rounded-2xl border border-white/[0.10] bg-white/[0.055] px-4 py-3">
      <div className="flex items-center justify-between gap-4">
        <span className="text-sm text-slate-400">{label}</span>
        <strong className="text-sm text-white">{value}</strong>
      </div>
      {detail ? <p className="mt-1 text-xs text-slate-500">{detail}</p> : null}
    </div>
  );
}

function VincularClienteCampanhaModal({ campanha, clientes, disabled, onClose, onSubmit }: {
  campanha: MarketingCampanha | null;
  clientes: MarketingClienteOption[];
  disabled: boolean;
  onClose: () => void;
  onSubmit: (clienteId: number, vincularReceitasExistentes: boolean) => void;
}) {
  const [busca, setBusca] = useState("");
  const [clienteId, setClienteId] = useState("");
  const [retroativo, setRetroativo] = useState(true);
  useEffect(() => { if (campanha) { setBusca(""); setClienteId(""); setRetroativo(true); } }, [campanha]);
  if (!campanha) return null;
  const encontrados = filtrarPorBusca(
    clientes,
    busca,
    (cliente) => `${cliente.nome} ${cliente.telefone} ${cliente.whatsapp || ""}`,
    (cliente) => `${cliente.telefone} ${cliente.whatsapp || ""}`,
  );
  const filtrados = encontrados.slice(0, 300);
  return (
    <Modal title="Vincular cliente à campanha" description={campanha.nome} onClose={onClose}>
      <div className="grid gap-4">
        <Input label="Buscar cliente" value={busca} onChange={setBusca} placeholder="Nome, telefone ou WhatsApp" />
        <label className="grid gap-2 text-sm font-medium text-slate-300">Cliente<select value={clienteId} onChange={(event) => setClienteId(event.target.value)} className="premium-input w-full bg-[#1d2437]"><option value="">Selecione</option>{filtrados.map((cliente) => <option key={cliente.id} value={cliente.id}>{cliente.nome}{cliente.campanhaAquisicaoId ? " · já possui campanha" : ""}</option>)}</select><AvisoBusca encontrados={encontrados.length} exibidos={filtrados.length} total={clientes.length} rotulo="cliente" /></label>
        <label className="flex items-start gap-3 rounded-2xl border border-cyan-300/15 bg-cyan-400/8 p-4 text-sm text-cyan-100"><input type="checkbox" checked={retroativo} onChange={(event) => setRetroativo(event.target.checked)} className="mt-1" /><span><strong className="block">Vincular receitas existentes sem campanha</strong><span className="mt-1 block text-xs leading-5 text-cyan-100/70">Use para os três clientes já cadastrados. O sistema atribui vendas e entradas existentes que ainda não possuem campanha, sem criar nova receita.</span></span></label>
        <div className="flex justify-end gap-3"><Button type="button" variant="outline" onClick={onClose}>Cancelar</Button><Button type="button" disabled={disabled || !clienteId} onClick={() => onSubmit(Number(clienteId), retroativo)}>{disabled ? "Vinculando..." : "Confirmar vínculo"}</Button></div>
      </div>
    </Modal>
  );
}

function TrocarClienteLeadModal({ lead, clientes, disabled, onClose, onSubmit }: {
  lead: MarketingLead | null;
  clientes: MarketingClienteOption[];
  disabled: boolean;
  onClose: () => void;
  onSubmit: (clienteId: number) => void;
}) {
  const [busca, setBusca] = useState("");
  const [clienteId, setClienteId] = useState("");
  useEffect(() => { if (lead) { setBusca(""); setClienteId(""); } }, [lead]);
  if (!lead) return null;

  const encontrados = filtrarPorBusca(
    clientes,
    busca,
    (cliente) => `${cliente.nome} ${cliente.telefone} ${cliente.whatsapp || ""}`,
    (cliente) => `${cliente.telefone} ${cliente.whatsapp || ""}`,
  );
  const filtrados = encontrados.slice(0, 300);

  return (
    <Modal title="Trocar cliente vinculado" description={lead.nome} onClose={onClose}>
      <div className="grid gap-4">
        <p className="rounded-2xl border border-amber-300/15 bg-amber-400/8 p-3 text-xs leading-5 text-amber-100">
          Use quando o lead ficou ligado ao cliente errado - por exemplo, um
          cadastro duplicado criado porque o telefone não bateu com o cliente
          que já existia. O código de atendimento e o GCLID deste lead
          continuam preservados, só o cliente vinculado muda.
        </p>
        <Input label="Buscar cliente" value={busca} onChange={setBusca} placeholder="Nome, telefone ou WhatsApp" />
        <label className="grid gap-2 text-sm font-medium text-slate-300">
          Cliente correto
          <select value={clienteId} onChange={(event) => setClienteId(event.target.value)} className="premium-input w-full bg-[#1d2437]">
            <option value="">Selecione</option>
            {filtrados.map((cliente) => <option key={cliente.id} value={cliente.id}>{cliente.nome}</option>)}
          </select>
          <AvisoBusca encontrados={encontrados.length} exibidos={filtrados.length} total={clientes.length} rotulo="cliente" />
        </label>
        <div className="flex justify-end gap-3">
          <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
          <Button type="button" disabled={disabled || !clienteId} onClick={() => onSubmit(Number(clienteId))}>{disabled ? "Vinculando..." : "Confirmar troca"}</Button>
        </div>
      </div>
    </Modal>
  );
}

function ReceitaCampanhaModal({ campanha, receitas, disabled, onClose, onSubmit }: {
  campanha: MarketingCampanha | null;
  receitas: MarketingReceitaOption[];
  disabled: boolean;
  onClose: () => void;
  onSubmit: (lancamentoId: number) => void;
}) {
  const [busca, setBusca] = useState("");
  const [lancamentoId, setLancamentoId] = useState("");
  useEffect(() => {
    if (campanha) {
      setBusca("");
      setLancamentoId("");
    }
  }, [campanha]);
  if (!campanha) return null;
  const encontradas = filtrarPorBusca(
    receitas,
    busca,
    (item) => `${item.descricao} ${item.clienteNome || ""} ${item.valor}`,
  );
  const filtradas = encontradas.slice(0, 300);

  return (
    <Modal title="Vincular receita existente" description={campanha.nome} onClose={onClose}>
      <div className="grid gap-4">
        <Input label="Buscar receita" value={busca} onChange={setBusca} placeholder="Cliente, descrição ou valor" />
        <label className="grid gap-2 text-sm font-medium text-slate-300">
          Receita sem campanha
          <select value={lancamentoId} onChange={(event) => setLancamentoId(event.target.value)} className="premium-input w-full bg-[#1d2437]">
            <option value="">Selecione</option>
            {filtradas.map((item) => (
              <option key={item.id} value={item.id}>
                {formatarData(item.data)} · {item.clienteNome || "Sem cliente vinculado"} · {item.descricao} · {formatarMoeda(item.valor)}
              </option>
            ))}
          </select>
          <AvisoBusca
            encontrados={encontradas.length}
            exibidos={filtradas.length}
            total={receitas.length}
            rotulo="lançamento"
          />
        </label>
        <div className="rounded-2xl border border-emerald-300/15 bg-emerald-400/8 p-3 text-xs leading-5 text-emerald-100">O vínculo apenas atribui a receita já existente. Nenhum lançamento novo será criado.</div>
        <div className="flex justify-end gap-3">
          <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
          <Button type="button" disabled={disabled || !lancamentoId} onClick={() => onSubmit(Number(lancamentoId))}>{disabled ? "Vinculando..." : "Vincular receita"}</Button>
        </div>
      </div>
    </Modal>
  );
}

const GRUPOS_PESSOAS: Array<{ chave: "fecharam" | "agendados" | "conversa" | "perdidos"; titulo: string; descricao: string; cor: string }> = [
  { chave: "fecharam", titulo: "Fecharam", descricao: "Foram atendidas e pagaram", cor: "text-emerald-600 dark:text-emerald-300" },
  { chave: "agendados", titulo: "Agendados", descricao: "Marcaram e ainda não foram atendidas", cor: "text-sky-600 dark:text-sky-300" },
  { chave: "conversa", titulo: "Em conversa", descricao: "Chamaram, ainda sem horário", cor: "text-slate-800 dark:text-white" },
  { chave: "perdidos", titulo: "Perdidos", descricao: "Desistiram", cor: "text-slate-500" },
];

function grupoDoLead(lead: MarketingLead) {
  if (lead.etapa === "Convertido") return "fecharam";
  if (lead.etapa === "Agendado") return "agendados";
  if (lead.etapa === "Perdido") return "perdidos";
  return "conversa";
}

function PessoasCampanhaModal({ campanha, leads, onClose, onAbrirLead }: {
  campanha: MarketingCampanha;
  leads: MarketingLead[];
  onClose: () => void;
  onAbrirLead: (lead: MarketingLead) => void;
}) {
  const ordenados = [...leads].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const porGrupo = new Map(GRUPOS_PESSOAS.map((grupo) => [grupo.chave, ordenados.filter((lead) => grupoDoLead(lead) === grupo.chave)]));
  const fecharam = porGrupo.get("fecharam")?.length ?? 0;
  const agendados = porGrupo.get("agendados")?.length ?? 0;

  return (
    <Modal
      title="Quem veio do anúncio"
      description={`${campanha.nome} · só clique pago (sem o orgânico)`}
      onClose={onClose}
      wide
    >
      <div className="grid gap-4">
        <div className="rounded-2xl border border-emerald-300/15 bg-emerald-400/8 p-3 text-sm leading-5 text-emerald-100">
          O anúncio já trouxe <strong>{fecharam + agendados}</strong> {fecharam + agendados === 1 ? "cliente" : "clientes"}: {fecharam} {fecharam === 1 ? "fechou" : "fecharam"} e {agendados} {agendados === 1 ? "está agendada" : "estão agendadas"}. Ao todo, {leads.length} {leads.length === 1 ? "pessoa chamou" : "pessoas chamaram"} pelo anúncio.
        </div>

        {leads.length === 0 ? (
          <p className="rounded-2xl border border-white/[0.10] bg-white/[0.04] p-6 text-center text-sm text-slate-500">
            Ninguém com clique pago nesta campanha ainda.
          </p>
        ) : (
          GRUPOS_PESSOAS.map((grupo) => {
            const lista = porGrupo.get(grupo.chave) ?? [];
            if (lista.length === 0) return null;
            return (
              <section key={grupo.chave}>
                <h3 className={`text-sm font-bold ${grupo.cor}`}>
                  {grupo.titulo} ({lista.length})
                  <span className="ml-2 text-xs font-normal text-slate-500">{grupo.descricao}</span>
                </h3>
                <ul className="mt-2 divide-y divide-white/[0.06] rounded-2xl border border-white/[0.10]">
                  {lista.map((lead) => (
                    <li key={lead.id}>
                      <button
                        type="button"
                        onClick={() => onAbrirLead(lead)}
                        className="flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2 text-left hover:bg-white/[0.05]"
                      >
                        <span className="min-w-0">
                          <span className="text-sm font-semibold text-slate-900 dark:text-white">{lead.cliente?.nome || lead.nome}</span>
                          <span className="ml-2 text-xs text-slate-500">chamou em {formatarData(lead.createdAt)}</span>
                        </span>
                        <span className="text-xs text-slate-500">
                          {lead.etapa === "Agendado" && lead.agendamento
                            ? `${formatarData(lead.agendamento.data)} · ${lead.agendamento.procedimento}`
                            : lead.etapa}
                          {lead.receitaRastreada > 0 ? ` · ${formatarMoeda(lead.receitaRastreada)}` : ""}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })
        )}
        <p className="text-[11px] leading-4 text-slate-500">
          Clique numa pessoa para abrir os detalhes. No Pipeline, o filtro &quot;Todas as campanhas&quot; também mostra só quem veio do anúncio, separado por etapa.
        </p>
      </div>
    </Modal>
  );
}

function ReceitaDetalheModal({ campanha, itens, periodo, podeGerenciar, disabled, erro, onClose, onDesvincular }: {
  campanha: MarketingCampanha | null;
  itens: ItemReceitaCampanha[];
  periodo: { de: string; ate: string };
  podeGerenciar: boolean;
  disabled: boolean;
  erro: string | null;
  onClose: () => void;
  onDesvincular: (item: ItemReceitaCampanha) => void;
}) {
  // Abre sempre mostrando so o que conta (o modal e recriado a cada campanha).
  const [mostrarTodos, setMostrarTodos] = useState(false);
  if (!campanha) return null;

  const { inicio, fim } = limitesDoPeriodo(periodo.de, periodo.ate);
  const doPeriodo = itens.filter((item) => {
    if (item.campanhaId !== campanha.id) return false;
    const tempo = new Date(item.data).getTime();
    return tempo >= inicio && tempo <= fim;
  });
  const contam = doPeriodo.filter((item) => item.conta);
  const naoContam = doPeriodo.filter((item) => !item.conta);
  const total = contam.reduce((soma, item) => soma + item.valor, 0);
  const lista = mostrarTodos ? doPeriodo : contam;

  function tirar(item: ItemReceitaCampanha) {
    const quem = item.clienteNome ? ` de ${item.clienteNome}` : "";
    const ok = window.confirm(
      `Tirar ${formatarMoeda(item.valor)}${quem} desta campanha?\n\nO dinheiro continua no Financeiro; só deixa de contar como resultado da campanha.`,
    );
    if (ok) onDesvincular(item);
  }

  return (
    <Modal
      title="O que entrou nesta campanha"
      description={`${campanha.nome} · ${formatarDiaCurto(periodo.de)} a ${formatarDiaCurto(periodo.ate)}`}
      onClose={onClose}
      wide
    >
      <div className="grid gap-4">
        <div className="rounded-2xl border border-emerald-300/15 bg-emerald-400/8 p-3 text-sm leading-5 text-emerald-100">
          <p>
            <strong>{formatarMoeda(total)}</strong> em {contam.length} {contam.length === 1 ? "item" : "itens"}. Só entra venda fechada e paga de cliente que veio de clique pago.
          </p>
          {naoContam.length > 0 ? (
            <p className="mt-1 text-xs text-emerald-200/80">
              Outros {naoContam.length} {naoContam.length === 1 ? "item ligado" : "itens ligados"} a esta campanha no período não {naoContam.length === 1 ? "entra" : "entram"} na conta (sinal, a receber ou origem orgânica).
            </p>
          ) : null}
        </div>

        {erro ? <div className="rounded-2xl border border-rose-300/20 bg-rose-400/10 p-3 text-sm text-rose-100">{erro}</div> : null}

        {naoContam.length > 0 ? (
          <div className="flex gap-2" role="group" aria-label="O que mostrar">
            {([
              [false, `Só o que conta (${contam.length})`],
              [true, `Tudo ligado à campanha (${doPeriodo.length})`],
            ] as const).map(([valor, rotulo]) => (
              <button
                key={String(valor)}
                type="button"
                aria-pressed={mostrarTodos === valor}
                onClick={() => setMostrarTodos(valor)}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold ${mostrarTodos === valor ? "border-violet-300/15 bg-violet-400/10 text-violet-100" : "border-white/[0.10] bg-white/[0.06] text-slate-300 hover:bg-white/[0.10]"}`}
              >
                {rotulo}
              </button>
            ))}
          </div>
        ) : null}

        {lista.length === 0 ? (
          <p className="rounded-2xl border border-white/[0.10] bg-white/[0.04] p-6 text-center text-sm text-slate-500">
            Nada ligado a esta campanha no período.
          </p>
        ) : (
          <ul className="grid gap-2">
            {lista.map((item) => (
              <li
                key={item.chave}
                className={`rounded-2xl border p-3 ${item.conta ? "border-white/[0.10] bg-white/[0.04]" : "border-dashed border-slate-300/30 bg-transparent opacity-80"}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">
                      {item.clienteNome || "Sem cliente ligado"}
                      <span className="ml-2 text-xs font-normal text-slate-500">{formatarData(item.data)}</span>
                    </p>
                    <p className="mt-0.5 truncate text-xs text-slate-500" title={item.descricao}>{item.descricao}</p>
                    <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] font-semibold">
                      <span className={`rounded-full px-2 py-0.5 ${item.fechado ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : "bg-amber-500/15 text-amber-700 dark:text-amber-300"}`}>
                        {item.fechado ? "Fechado" : "Em aberto"} · {item.situacao}
                      </span>
                      <span className={`rounded-full px-2 py-0.5 ${item.cliquePago ? "bg-violet-500/15 text-violet-700 dark:text-violet-300" : "bg-slate-500/15 text-slate-600 dark:text-slate-300"}`}>
                        {item.clienteId
                          ? item.cliquePago
                            ? `Clique pago${item.origemCliente ? ` · ${item.origemCliente}` : ""}`
                            : `Sem clique pago · ${item.origemCliente || "origem não informada"}`
                          : "Sem cliente: ligado à mão"}
                      </span>
                    </div>
                    {item.motivo ? (
                      <p className="mt-2 text-xs text-slate-500">Não conta: {item.motivo}</p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-2">
                    <strong className={`text-sm ${item.conta ? "text-emerald-600 dark:text-emerald-300" : "text-slate-400 line-through"}`}>
                      {formatarMoeda(item.valor)}
                    </strong>
                    {podeGerenciar ? (
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => tirar(item)}
                        className="rounded-xl border border-rose-300/30 px-2.5 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-500/10 disabled:opacity-50 dark:text-rose-300"
                      >
                        Tirar da campanha
                      </button>
                    ) : null}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}

        <p className="text-[11px] leading-4 text-slate-500">
          Tirar da campanha não apaga nada: o valor continua no Financeiro. Se a cliente estiver ligada a esta campanha, as próximas receitas dela continuam entrando aqui; para isso não acontecer, mude a campanha na ficha da cliente.
        </p>
      </div>
    </Modal>
  );
}

function LeadInstagramModal({ campanhas, onClose, onSalvo }: { campanhas: MarketingCampanha[]; onClose: () => void; onSalvo: () => void }) {
  // Campanhas de Instagram ativas. Com mais de uma, precisa escolher (nada
  // marcado de inicio, para o lead nao cair na campanha errada).
  const opcoesCampanha = useMemo(
    () =>
      campanhas
        .filter((item) => item.status === "Ativa" && campanhaEhInstagram(item))
        .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")),
    [campanhas],
  );
  const [campanhaId, setCampanhaId] = useState(() =>
    opcoesCampanha.length === 1 ? String(opcoesCampanha[0].id) : "",
  );
  const [telefone, setTelefone] = useState("");
  const [nome, setNome] = useState("");
  const [interesse, setInteresse] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [resultado, setResultado] = useState<ResultadoLeadInstagram | null>(null);
  const [salvando, startSalvar] = useTransition();

  function salvar() {
    setErro(null);
    startSalvar(async () => {
      try {
        const feito = await registrarLeadInstagram({ telefone, nome, interesse, campanhaId: Number(campanhaId) });
        setResultado(feito);
        onSalvo();
      } catch (error) {
        setErro(error instanceof Error ? error.message : "Não foi possível lançar o lead.");
      }
    });
  }

  function outro() {
    setTelefone("");
    setNome("");
    setInteresse("");
    setErro(null);
    setResultado(null);
  }

  return (
    <Modal
      title="Lead do Instagram"
      description="Quem chamou no WhatsApp pelo anúncio do Instagram. Cole o número; o resto o CRM faz."
      onClose={onClose}
    >
      {resultado ? (
        <div className="grid gap-4">
          <div className="rounded-2xl border border-emerald-300/20 bg-emerald-400/10 p-4 text-sm leading-6 text-emerald-800 dark:text-emerald-100">
            {resultado.mensagem}
          </div>
          <div className="flex justify-end gap-3">
            <Button type="button" variant="outline" onClick={onClose}>Fechar</Button>
            <Button type="button" onClick={outro}>Lançar outro</Button>
          </div>
        </div>
      ) : (
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!salvando) salvar();
          }}
        >
          <Input
            label="Número do WhatsApp"
            value={telefone}
            onChange={setTelefone}
            placeholder="Cole aqui, ex.: +55 11 91234-5678"
            inputMode="tel"
            autoFocus
            required
          />
          <label className="grid gap-2 text-sm font-semibold text-slate-700 dark:text-slate-300">
            Campanha
            <select
              value={campanhaId}
              onChange={(event) => setCampanhaId(event.target.value)}
              className="premium-input w-full"
              required
            >
              {opcoesCampanha.length !== 1 ? <option value="">Escolha o anúncio de onde ela veio</option> : null}
              {opcoesCampanha.map((item) => (
                <option key={item.id} value={String(item.id)}>{item.nome}</option>
              ))}
            </select>
            {opcoesCampanha.length === 0 ? (
              <span className="text-xs font-normal text-amber-700 dark:text-amber-200">
                Nenhuma campanha de Instagram ativa. Cadastre em Campanhas (canal Instagram).
              </span>
            ) : null}
          </label>
          <Input label="Nome (se souber)" value={nome} onChange={setNome} placeholder="Pode deixar em branco" />
          <Input label="Interesse (opcional)" value={interesse} onChange={setInteresse} placeholder="Se deixar em branco, usa o da campanha" />
          <p className="rounded-2xl border border-violet-300/15 bg-violet-400/8 p-3 text-xs leading-5 text-slate-600 dark:text-violet-100">
            Entra com origem Instagram Ads (clique pago), na campanha escolhida. Se o número já estiver no CRM, não cria outro lead: só registra o contato.
          </p>
          {erro ? <div className="rounded-2xl border border-rose-300/20 bg-rose-400/10 p-3 text-sm text-rose-700 dark:text-rose-100">{erro}</div> : null}
          <div className="flex justify-end gap-3">
            <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
            <Button type="submit" disabled={salvando || !telefone.trim() || !campanhaId}>{salvando ? "Lançando..." : "Lançar lead"}</Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

function CustoCampanhaModal({ campanha, contas, disabled, onClose, onSubmit }: {
  campanha: MarketingCampanha | null;
  contas: MarketingContaOption[];
  disabled: boolean;
  onClose: () => void;
  onSubmit: (dados: { descricao: string; valor: number; data: string; dataFim?: string | null; contaFinanceiraId: number | null; observacoes?: string }) => void;
}) {
  const [descricao, setDescricao] = useState("");
  const [valor, setValor] = useState("");
  const [data, setData] = useState(hojeInput());
  // Opcional: ultimo dia do periodo. Com ele o valor e dividido pelos dias.
  const [dataFim, setDataFim] = useState("");
  const [contaId, setContaId] = useState("");
  const [observacoes, setObservacoes] = useState("");
  useEffect(() => { if (campanha) { setDescricao(`Investimento em Ads · ${campanha.nome}`); setValor(""); setData(hojeInput()); setDataFim(""); setContaId(contas.find((item) => item.principal)?.id ? String(contas.find((item) => item.principal)?.id) : ""); setObservacoes(""); } }, [campanha, contas]);
  if (!campanha) return null;
  return (
    <Modal title="Lançar custo da campanha" description="O valor será registrado como saída de Marketing no financeiro." onClose={onClose}>
      <div className="grid gap-4">
        <Input label="Descrição" value={descricao} onChange={setDescricao} />
        <div className="grid gap-4 sm:grid-cols-3"><Input label="Valor pago" type="number" min="0.01" step="0.01" value={valor} onChange={setValor} /><Input label={dataFim ? "De (primeiro dia)" : "Data"} type="date" value={data} onChange={setData} /><Input label="Até (opcional)" type="date" value={dataFim} onChange={setDataFim} /></div>
        {dataFim && dataFim > data ? <div className="rounded-2xl border border-sky-300/15 bg-sky-400/8 p-3 text-xs leading-5 text-sky-100">O valor será dividido por igual entre os {Math.round((new Date(`${dataFim}T12:00:00`).getTime() - new Date(`${data}T12:00:00`).getTime()) / 86400000) + 1} dias do período (um lançamento por dia), para aparecer no dia certo nas telas de período.</div> : dataFim ? <div className="rounded-2xl border border-rose-300/15 bg-rose-400/8 p-3 text-xs leading-5 text-rose-100">O &quot;Até&quot; precisa ser depois do primeiro dia.</div> : null}
        {campanha.gastoAutomaticoDesde ? <div className="rounded-2xl border border-rose-300/15 bg-rose-400/8 p-3 text-xs leading-5 text-rose-100">Esta campanha recebe o gasto do Google Ads sozinha desde {campanha.gastoAutomaticoDesde.split("-").reverse().join("/")}. Não lance à mão o gasto do Google desses dias, senão ele conta em dobro.</div> : null}
        <label className="grid gap-2 text-sm font-medium text-slate-300">Conta financeira<select value={contaId} onChange={(event) => setContaId(event.target.value)} className="premium-input w-full bg-[#1d2437]"><option value="">Selecione a conta</option>{contas.map((conta) => <option key={conta.id} value={conta.id}>{conta.nome}{conta.banco ? ` · ${conta.banco}` : ""}{conta.principal ? " · principal" : ""}</option>)}</select></label>
        <Textarea label="Observações" value={observacoes} onChange={setObservacoes} />
        {contas.length === 0 ? <div className="rounded-2xl border border-rose-300/15 bg-rose-400/8 p-3 text-xs leading-5 text-rose-100">Cadastre primeiro a conta corrente na área Financeiro.</div> : null}
        <div className="rounded-2xl border border-amber-300/15 bg-amber-400/8 p-3 text-xs leading-5 text-amber-100">O orçamento previsto da campanha não substitui o custo real. Registre cada cobrança do Ads apenas uma vez.</div>
        <div className="flex justify-end gap-3"><Button type="button" variant="outline" onClick={onClose}>Cancelar</Button><Button type="button" disabled={disabled || !descricao.trim() || Number(valor) <= 0 || !contaId || Boolean(dataFim && dataFim <= data)} onClick={() => onSubmit({ descricao, valor: Number(valor), data, dataFim: dataFim || null, contaFinanceiraId: contaId ? Number(contaId) : null, observacoes })}>{disabled ? "Salvando..." : "Lançar custo"}</Button></div>
      </div>
    </Modal>
  );
}

function TemplatesView() {
  return (
    <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {WHATSAPP_MARKETING_TEMPLATE_OPTIONS.map((template) => (
        <article key={template.id} className="premium-card-soft p-5">
          <div className="mb-4 flex size-11 items-center justify-center rounded-2xl bg-emerald-400/10 text-emerald-200 ring-1 ring-emerald-300/15"><MessageCircle className="size-5" /></div>
          <h2 className="font-semibold text-white">{template.title}</h2>
          <p className="mt-2 text-sm leading-6 text-slate-400">{template.description}</p>
          <div className="mt-4 rounded-2xl border border-white/[0.08] bg-black/10 p-3 text-xs leading-5 text-slate-400">Ao abrir o WhatsApp pelo CRM, o contato fica registrado no histórico do lead.</div>
        </article>
      ))}
    </section>
  );
}

function PerdaLeadModal({
  lead,
  disabled,
  motivosCadastrados,
  onClose,
  onSubmit,
}: {
  lead: MarketingLead | null;
  disabled: boolean;
  motivosCadastrados: MotivoPerdaOption[];
  onClose: () => void;
  onSubmit: (
    motivo: string,
    detalhe?: string,
  ) => void;
}) {
  const [motivo, setMotivo] = useState("");
  const [outroMotivo, setOutroMotivo] = useState("");
  const [detalhe, setDetalhe] = useState("");

  useEffect(() => {
    if (!lead) return;

    setMotivo("");
    setOutroMotivo("");
    setDetalhe("");
  }, [lead?.id]);

  if (!lead) return null;

  // Os motivos vem do cadastro em Configuracoes. "Outro" fica sempre por
  // ultimo e nao e cadastravel - e a saida para o caso que nao se encaixa
  // em nenhum motivo existente.
  // O que acontece depois (a ultima chamada automatica so sai para "Sem resposta").
  const efeitoDoMotivo = (nome: string) => {
    const chave = nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
    if (chave === "sem resposta") return "Sumiu e não respondeu: recebe a última chamada automática (1 vez).";
    if (chave === "sem interesse") return "Disse que não quer: não recebe mais mensagem automática.";
    return "";
  };
  const motivos = [
    ...motivosCadastrados.map((item) => ({
      value: item.nome,
      description: [item.descricao || "", efeitoDoMotivo(item.nome)].filter(Boolean).join(" "),
      naoChamou: item.naoChamou,
    })),
    {
      value: "Outro",
      description:
        "Use quando nenhum dos motivos acima representar o caso.",
      naoChamou: false,
    },
  ];

  const motivoFinal =
    motivo === "Outro"
      ? outroMotivo.trim()
      : motivo;

  return (
    <Modal
      title="Encerrar oportunidade"
      description={`Lead: ${lead.nome}`}
      onClose={onClose}
    >
      <div className="space-y-5">
        <div className="rounded-2xl border border-rose-300/20 bg-rose-400/[0.08] p-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 size-5 shrink-0 text-rose-300" />

            <div>
              <p className="text-sm font-bold text-rose-100">
                Marcar como Perdido
              </p>

              <p className="mt-1 text-xs leading-5 text-rose-200/70">
                O lead será removido do funil ativo e ficará disponível em Encerrados. Nenhum histórico será apagado.
              </p>
            </div>
          </div>
        </div>

        <div>
          <p className="mb-3 text-sm font-bold text-slate-200">
            Qual foi o principal motivo?
          </p>

          <div className="grid gap-2 sm:grid-cols-2">
            {motivos.map((item) => {
              const selecionado =
                motivo === item.value;

              return (
                <button
                  key={item.value}
                  type="button"
                  onClick={() =>
                    setMotivo(item.value)
                  }
                  disabled={disabled}
                  className={`rounded-2xl border p-3 text-left transition ${
                    selecionado
                      ? "border-rose-400/50 bg-rose-400/15 ring-1 ring-rose-400/20"
                      : "border-white/[0.10] bg-white/[0.05] hover:bg-white/[0.08]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-sm font-bold ${
                        selecionado
                          ? "text-rose-100"
                          : "text-slate-200"
                      }`}
                    >
                      {item.value}
                    </span>

                    {selecionado ? (
                      <CheckCircle2 className="size-4 text-rose-300" />
                    ) : null}
                  </div>

                  <p className="mt-1 text-xs leading-5 text-slate-500">
                    {item.description}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {motivo === "Outro" ? (
          <label className="grid gap-2 text-sm font-medium text-slate-300">
            Motivo
            <input
              value={outroMotivo}
              onChange={(event) =>
                setOutroMotivo(
                  event.target.value,
                )
              }
              placeholder="Ex.: mudou de cidade"
              className="premium-input w-full"
              autoFocus
            />
          </label>
        ) : null}

        <label className="grid gap-2 text-sm font-medium text-slate-300">
          Detalhe adicional
          <textarea
            value={detalhe}
            onChange={(event) =>
              setDetalhe(event.target.value)
            }
            placeholder="Opcional. Ex.: achou o valor acima do orçamento e decidiu pesquisar outras clínicas."
            className="min-h-24 rounded-3xl border border-white/[0.10] bg-[#1d2437] p-4 text-sm text-slate-100 outline-none focus:border-violet-400/40"
          />
          <span className="text-xs leading-5 text-slate-500">
            O detalhe fica no histórico, mas não interfere no relatório do motivo principal.
          </span>
        </label>

        <div className="flex flex-col-reverse gap-2 border-t border-white/[0.08] pt-4 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={disabled}
          >
            Cancelar
          </Button>

          <Button
            type="button"
            onClick={() =>
              onSubmit(
                motivoFinal,
                detalhe,
              )
            }
            disabled={
              disabled ||
              !motivoFinal.trim()
            }
            className="bg-rose-600 text-white hover:bg-rose-700"
          >
            {disabled
              ? "Salvando..."
              : "Confirmar perda"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function LeadModal({
  open,
  lead,
  campanhas,
  procedimentosInteresse,
  onClose,
  onSubmit,
  podeAgendar: podeAgendarAgenda,
  disabled,
}: {
  open: boolean;
  lead: MarketingLead | null;
  campanhas: MarketingCampanha[];
  procedimentosInteresse: string[];
  onClose: () => void;
  onSubmit: (dados: LeadFormData, agendar?: boolean) => void;
  podeAgendar?: boolean;
  disabled: boolean;
}) {
  // Qual botao foi tocado: "Salvar e agendar" ou "So salvar".
  const agendarRef = useRef(false);
  const mostrarAgendar = Boolean(podeAgendarAgenda) && (!lead || isLeadAberto(lead));
  const [form, setForm] = useState<LeadFormData>({ nome: "", telefone: "", origem: "Instagram", interesse: "", etapa: "Novo", valorPrevisto: 0, observacoes: "", campanhaId: null, codigoAtendimento: "" });

  useEffect(() => {
    if (!open) return;
    setForm(lead ? {
      nome: lead.nome,
      telefone: lead.telefone || "",
      origem: lead.origem || "Instagram",
      interesse: lead.interesse || "",
      etapa: lead.etapa as LeadEtapa,
      valorPrevisto: lead.valorPrevisto,
      observacoes: lead.observacoes || "",
      campanhaId: lead.campanhaId || null,
      codigoAtendimento: lead.codigoAtendimento || "",
    } : { nome: "", telefone: "", origem: "Instagram", interesse: "", etapa: "Novo", valorPrevisto: 0, observacoes: "", campanhaId: null, codigoAtendimento: "" });
  }, [open, lead]);

  if (!open) return null;

  return (
    <Modal title={lead ? "Editar lead" : "Novo lead"} description={lead ? "Atualize os dados comerciais sem perder o histórico." : "Cadastre uma oportunidade e acompanhe todo o ciclo comercial."} onClose={onClose}>
      <form onSubmit={(event) => { event.preventDefault(); onSubmit(form, agendarRef.current); agendarRef.current = false; }} className="grid gap-4">
        <Input label="Nome" value={form.nome} onChange={(value) => setForm((prev) => ({ ...prev, nome: value }))} required />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Telefone / WhatsApp" value={form.telefone} onChange={(value) => setForm((prev) => ({ ...prev, telefone: formatarTelefoneDigitado(value) }))} placeholder="(11) 91234-5678" />
          <Select label="Origem" value={form.origem} onChange={(value) => setForm((prev) => ({ ...prev, origem: value }))} options={CAMPANHA_CANAIS.map((item) => item)} />
        </div>
        <label className="grid gap-2 text-sm font-medium text-slate-300">
          Campanha vinculada
          <select value={form.campanhaId || ""} onChange={(event) => setForm((prev) => ({ ...prev, campanhaId: event.target.value ? Number(event.target.value) : null }))} className="premium-input w-full bg-[#1d2437]">
            <option value="">Sem campanha específica</option>
            {campanhas.map((campanha) => <option key={campanha.id} value={campanha.id}>{campanha.nome} · {campanha.canal}</option>)}
          </select>
        </label>
        <Input label="Código de atendimento" value={form.codigoAtendimento} onChange={(value) => setForm((prev) => ({ ...prev, codigoAtendimento: value }))} placeholder="Ex: SR-LIM-GPTPJ" />
        <div className="grid gap-2 text-sm font-medium text-slate-300">
          Interesse
          <ProcedimentoSearchSelect
            name="interesse"
            options={procedimentosInteresse}
            value={form.interesse}
            onChange={(value) => setForm((prev) => ({ ...prev, interesse: value }))}
            placeholder="Digite para buscar um procedimento"
            inputClassName="premium-input w-full min-h-12"
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {/* A etapa inicial deixou de ser escolha: "Contato" nao existe
              mais como etapa propria, entao todo lead novo comeca em
              "Novo" - sem opcao pra confundir. */}
          <div />
          <ValorInput label="Valor previsto" value={form.valorPrevisto} onChange={(value) => setForm((prev) => ({ ...prev, valorPrevisto: value }))} />
        </div>
        <Textarea label="Observações" value={form.observacoes} onChange={(value) => setForm((prev) => ({ ...prev, observacoes: value }))} />
        <div className="rounded-2xl border border-cyan-300/15 bg-cyan-400/8 p-3 text-xs leading-5 text-cyan-100">O CRM compara o telefone com leads ativos e clientes existentes para reduzir cadastros duplicados.</div>
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
          <Button type="submit" variant={mostrarAgendar ? "outline" : "default"} disabled={disabled} onClick={() => { agendarRef.current = false; }}>
            {disabled ? "Salvando..." : mostrarAgendar ? "Só salvar" : lead ? "Salvar alterações" : "Salvar lead"}
          </Button>
          {mostrarAgendar ? (
            <Button
              type="submit"
              disabled={disabled}
              onClick={() => { agendarRef.current = true; }}
              className="h-12 bg-emerald-600 text-base font-bold text-white hover:bg-emerald-700"
            >
              <CalendarPlus className="size-5" />
              {disabled ? "Salvando..." : lead?.agendamento ? "Salvar e remarcar" : "Salvar e agendar"}
            </Button>
          ) : null}
        </div>
      </form>
    </Modal>
  );
}

function TelefoneDuplicadoModal({
  conflito,
  disabled,
  onCorrigir,
  onVincular,
  onPessoaDiferente,
}: {
  conflito: ConflitoTelefoneLead | null;
  disabled: boolean;
  onCorrigir: () => void;
  onVincular: () => void;
  onPessoaDiferente: () => void;
}) {
  if (!conflito) return null;

  const { dados, clienteExistente, leadAtivo } = conflito;
  const telefoneEncontrado = clienteExistente?.whatsapp || clienteExistente?.telefone || leadAtivo?.telefone || dados.telefone;

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/80 p-0 backdrop-blur-md sm:items-center sm:p-4">
      <div className="w-full max-w-2xl rounded-t-[2rem] border border-amber-300/20 bg-[#171d2a] p-5 shadow-2xl shadow-black/50 sm:rounded-[2rem] sm:p-6">
        <div className="flex items-start gap-4">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl border border-amber-300/20 bg-amber-400/10 text-amber-200">
            <AlertTriangle className="size-5" />
          </div>
          <div>
            <h3 className="text-xl font-semibold text-white">Telefone já cadastrado</h3>
            <p className="mt-1 text-sm leading-6 text-slate-400">
              O CRM encontrou este número em outro cadastro. Confirme a identidade antes de criar o lead para evitar misturar clientes, prontuários, agenda ou financeiro.
            </p>
          </div>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-white/[0.10] bg-white/[0.05] p-4">
            <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">Novo lead informado</span>
            <strong className="mt-2 block text-base text-white">{dados.nome}</strong>
            <span className="mt-1 block text-sm text-slate-400">{dados.telefone || "Telefone não informado"}</span>
          </div>

          <div className="rounded-2xl border border-amber-300/15 bg-amber-400/8 p-4">
            <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-amber-200/60">Cadastro encontrado</span>
            {clienteExistente ? (
              <>
                <strong className="mt-2 block text-base text-white">Cliente: {clienteExistente.nome}</strong>
                <span className="mt-1 block text-sm text-amber-100/70">{telefoneEncontrado}</span>
              </>
            ) : leadAtivo ? (
              <>
                <strong className="mt-2 block text-base text-white">Lead ativo: {leadAtivo.nome}</strong>
                <span className="mt-1 block text-sm text-amber-100/70">Etapa: {leadAtivo.etapa}</span>
              </>
            ) : null}
            {clienteExistente && leadAtivo ? <span className="mt-2 block text-xs text-amber-100/60">Também existe um lead ativo com este telefone: {leadAtivo.nome} ({leadAtivo.etapa}).</span> : null}
          </div>
        </div>

        <div className="mt-5 rounded-2xl border border-cyan-300/10 bg-cyan-400/7 p-4 text-sm leading-6 text-cyan-100/80">
          {leadAtivo
            ? `Já existe uma oportunidade ativa com este telefone: ${leadAtivo.nome} (${leadAtivo.etapa}). Corrija os dados ou escolha pessoa diferente somente quando o número for realmente compartilhado.`
            : clienteExistente
              ? "Vincule somente se for realmente a mesma pessoa. Se o número for compartilhado por familiares, casal ou equipe, escolha cadastrar como pessoa diferente."
              : "Confirme os dados antes de continuar."}
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          {clienteExistente && !leadAtivo ? (
            <Button type="button" onClick={onVincular} disabled={disabled} className="sm:col-span-2">
              <Link2 className="size-4" /> Vincular ao cliente {clienteExistente.nome}
            </Button>
          ) : null}
          <Button type="button" variant="outline" onClick={onCorrigir} disabled={disabled}>
            <Pencil className="size-4" /> Corrigir os dados
          </Button>
          <Button type="button" variant="outline" onClick={onPessoaDiferente} disabled={disabled} className="border-amber-300/20 text-amber-100 hover:bg-amber-400/10">
            <UsersRound className="size-4" /> Cadastrar como pessoa diferente
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * Converte a data que vem do banco (objeto Date, ou string ISO) para o
 * formato "aaaa-mm-dd" que o <input type="date"> exige. O bug anterior
 * fazia String(dataDoBanco).slice(0,10), que num objeto Date produz algo
 * como "Sat Aug 01" - texto invalido, que quebrava ao salvar de volta.
 */
function paraDataInput(valor: string | Date | null | undefined) {
  if (!valor) return "";

  const data = new Date(valor);
  if (Number.isNaN(data.getTime())) return "";

  const ano = data.getFullYear();
  const mes = String(data.getMonth() + 1).padStart(2, "0");
  const dia = String(data.getDate()).padStart(2, "0");

  return `${ano}-${mes}-${dia}`;
}

function CampanhaModal({ open, campanha, servicos = [], onClose, onSubmit, disabled }: { open: boolean; campanha?: MarketingCampanha | null; servicos?: MarketingServico[]; onClose: () => void; onSubmit: (dados: CampanhaFormData) => void; disabled: boolean }) {
  const [form, setForm] = useState<CampanhaFormData>({ nome: "", canal: "Instagram", utmCampaign: "", investimento: 0, leads: 0, status: "Ativa", inicio: "", fim: "", observacoes: "", procedimentoServicoId: null });

  useEffect(() => {
    if (!open) return;

    // Editando: carrega o que ja existe. Criando: comeca em branco.
    if (campanha) {
      setForm({
        nome: campanha.nome,
        canal: campanha.canal,
        utmCampaign: campanha.utmCampaign || "",
        investimento: campanha.investimento || 0,
        leads: campanha.leads || 0,
        status: campanha.status,
        inicio: paraDataInput(campanha.inicio),
        fim: paraDataInput(campanha.fim),
        observacoes: campanha.observacoes || "",
        procedimentoServicoId: campanha.procedimentoServicoId ?? null,
      });
      return;
    }

    setForm({ nome: "", canal: "Instagram", utmCampaign: "", investimento: 0, leads: 0, status: "Ativa", inicio: "", fim: "", observacoes: "", procedimentoServicoId: null });
  }, [open, campanha]);

  if (!open) return null;

  return (
    <Modal title={campanha ? "Editar campanha" : "Nova campanha"} description={campanha ? "Atualize os dados da campanha. O histórico de custos e vínculos é preservado." : "Crie a campanha e vincule os leads reais a ela no CRM."} onClose={onClose}>
      <form onSubmit={(event) => { event.preventDefault(); onSubmit(form); }} className="grid gap-4">
        <Input label="Nome da campanha" value={form.nome} onChange={(value) => setForm((prev) => ({ ...prev, nome: value }))} required />
        <div className="grid gap-1">
          <Input label="Identificador do anúncio (utm_campaign)" value={form.utmCampaign} onChange={(value) => setForm((prev) => ({ ...prev, utmCampaign: value }))} placeholder="Ex: pesq_limpeza_pele_taboao" />
          <p className="text-xs leading-5 text-slate-400">
            É o que aparece na coluna UTM Campaign da planilha de rastreamento. Com ele preenchido, o lead que chega pelo anúncio já entra vinculado a esta campanha sozinho.
          </p>
        </div>
        <label className="grid gap-2 text-sm font-semibold text-slate-700 dark:text-slate-300">
          Procedimento da campanha
          <select
            value={form.procedimentoServicoId ? String(form.procedimentoServicoId) : ""}
            onChange={(event) => setForm((prev) => ({ ...prev, procedimentoServicoId: event.target.value ? Number(event.target.value) : null }))}
            className="premium-input w-full"
          >
            <option value="">Não escolhido (o Ranking tenta pelo nome)</option>
            {[...servicos].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")).map((servico) => (
              <option key={servico.id} value={servico.id}>{servico.nome}</option>
            ))}
          </select>
          <span className="text-xs font-normal leading-5 text-slate-400">Usado no Ranking dos procedimentos (Relatórios) para dividir o custo deste anúncio.</span>
        </label>
        <div className="grid gap-4 sm:grid-cols-2"><Select label="Canal" value={form.canal} onChange={(value) => setForm((prev) => ({ ...prev, canal: value }))} options={CAMPANHA_CANAIS.map((item) => item)} /><Select label="Status" value={form.status} onChange={(value) => setForm((prev) => ({ ...prev, status: value }))} options={CAMPANHA_STATUS.map((item) => item)} /></div>
        <Input label="Orçamento previsto" type="number" step="0.01" value={String(form.investimento)} onChange={(value) => setForm((prev) => ({ ...prev, investimento: Number(value || 0) }))} />
        <div className="grid gap-4 sm:grid-cols-2"><Input label="Início" type="date" value={form.inicio} onChange={(value) => setForm((prev) => ({ ...prev, inicio: value }))} /><Input label="Fim" type="date" value={form.fim} onChange={(value) => setForm((prev) => ({ ...prev, fim: value }))} /></div>
        <Textarea label="Observações" value={form.observacoes} onChange={(value) => setForm((prev) => ({ ...prev, observacoes: value }))} />
        <p className="rounded-2xl border border-white/[0.08] bg-white/[0.04] p-3 text-xs leading-5 text-slate-400">A quantidade de leads e a conversão deixam de ser digitadas manualmente. O sistema calcula pelos leads realmente vinculados à campanha.</p>
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end"><Button type="button" variant="outline" onClick={onClose}>Cancelar</Button><Button type="submit" disabled={disabled}>{disabled ? "Salvando..." : campanha ? "Salvar alterações" : "Salvar campanha"}</Button></div>
      </form>
    </Modal>
  );
}

function MarketingMessageModal({ lead, onClose, onUpdated, podeGerenciar }: { lead: MarketingLead | null; onClose: () => void; onUpdated: () => void; podeGerenciar: boolean }) {
  const [template, setTemplate] = useState<WhatsAppMarketingTemplateType>("firstContact");
  const [copied, setCopied] = useState(false);
  const [followUp, setFollowUp] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (lead) {
      setTemplate("firstContact");
      setFollowUp(lead.proximoContatoEm ? dataInput(lead.proximoContatoEm) : "");
      setErro(null);
    }
  }, [lead]);

  if (!lead) return null;

  const leadId = lead.id;
  const message = buildMarketingWhatsAppMessage({ template, leadName: lead.nome, interest: lead.interesse });
  const url = buildWhatsAppUrl(lead.telefone, message);

  async function copiarMensagem() {
    await navigator.clipboard.writeText(message);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

  function abrirWhatsapp() {
    if (!url) {
      setErro("O lead não possui telefone válido para WhatsApp.");
      return;
    }

    const abrir = () => window.open(url, "_blank", "noopener,noreferrer");
    if (!podeGerenciar) {
      abrir();
      return;
    }

    startTransition(async () => {
      try {
        await registrarContatoLead(leadId, followUp || null);
        abrir();
        onUpdated();
      } catch (error) {
        setErro(error instanceof Error ? error.message : "Não foi possível registrar o contato.");
      }
    });
  }

  return (
    <Modal title="Mensagem para WhatsApp" description={`Lead: ${lead.nome}`} onClose={onClose}>
      <div className="grid gap-4">
        {erro ? <div className="rounded-2xl border border-rose-300/20 bg-rose-400/10 p-3 text-sm text-rose-100">{erro}</div> : null}
        <div className="grid gap-3 sm:grid-cols-2">
          {WHATSAPP_MARKETING_TEMPLATE_OPTIONS.map((option) => (
            <button key={option.id} type="button" onClick={() => setTemplate(option.id)} className={`rounded-2xl border p-4 text-left transition ${template === option.id ? "border-emerald-300/30 bg-emerald-400/10 text-white" : "border-white/[0.10] bg-white/[0.055] text-slate-300 hover:bg-white/[0.08]"}`}>
              <p className="text-sm font-semibold">{option.title}</p><p className="mt-1 text-xs leading-5 text-slate-500">{option.description}</p>
            </button>
          ))}
        </div>
        <textarea value={message} readOnly className="min-h-52 rounded-3xl border border-white/[0.10] bg-[#171d2d] p-4 text-sm leading-6 text-slate-100 outline-none" />
        {podeGerenciar ? <Input label="Próximo contato, opcional" type="date" value={followUp} onChange={setFollowUp} /> : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <Button type="button" variant="outline" onClick={copiarMensagem}>{copied ? <CheckCircle2 className="size-4" /> : <Copy className="size-4" />}{copied ? "Copiado" : "Copiar mensagem"}</Button>
          <Button type="button" onClick={abrirWhatsapp} disabled={pending} className="bg-emerald-500 hover:bg-emerald-400"><MessageCircle className="size-4" />{pending ? "Registrando..." : "Abrir WhatsApp"}</Button>
        </div>
      </div>
    </Modal>
  );
}

function LeadDetailsModal({
  lead,
  onClose,
  onEdit,
  onSchedule,
  onDelete,
  onUpdated,
  onTrocarCliente,
  podeGerenciarMarketing,
  podeGerenciarAgenda,
  vinculoClique,
}: {
  vinculoClique?: VinculoDoLead;
  lead: MarketingLead | null;
  onClose: () => void;
  onEdit: (lead: MarketingLead) => void;
  onSchedule: (lead: MarketingLead) => void;
  onDelete: (id: number) => void;
  onUpdated: () => void;
  onTrocarCliente: (lead: MarketingLead) => void;
  podeGerenciarMarketing: boolean;
  podeGerenciarAgenda: boolean;
}) {
  const [followUp, setFollowUp] = useState("");
  const [nota, setNota] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (lead) {
      setFollowUp(lead.proximoContatoEm ? dataInput(lead.proximoContatoEm) : "");
      setNota("");
      setErro(null);
    }
  }, [lead]);

  if (!lead) return null;

  const leadId = lead.id;

  function salvarFollowUp() {
    startTransition(async () => {
      try {
        await definirProximoContatoLead(leadId, followUp || null);
        onUpdated();
      } catch (error) {
        setErro(error instanceof Error ? error.message : "Não foi possível salvar o próximo contato.");
      }
    });
  }

  function trazerDeVolta() {
    startTransition(async () => {
      try {
        await reabrirLeadPerdido(leadId);
        onUpdated();
      } catch (error) {
        setErro(error instanceof Error ? error.message : "Não foi possível trazer o lead de volta.");
      }
    });
  }

  function adicionarNota() {
    startTransition(async () => {
      try {
        await registrarObservacaoLead(leadId, nota);
        setNota("");
        onUpdated();
      } catch (error) {
        setErro(error instanceof Error ? error.message : "Não foi possível registrar a observação.");
      }
    });
  }

  return (
    <Modal title={lead.nome} description={`${lead.interesse || "Interesse não informado"} · ${lead.etapa}`} onClose={onClose} wide>
      <div className="grid gap-5 lg:grid-cols-[0.9fr_1.1fr]">
        <div className="space-y-4">
          {erro ? <div className="rounded-2xl border border-rose-300/20 bg-rose-400/10 p-3 text-sm text-rose-100">{erro}</div> : null}
          <section className="rounded-3xl border border-white/[0.10] bg-white/[0.055] p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Detail label="Telefone" value={lead.telefone || "Não informado"} />
              <Detail label="Origem" value={getOrigemLabel(lead.origem)} />
              <Detail label="Campanha" value={lead.campanha?.nome || "Sem campanha"} />
              <Detail label="Código de atendimento" value={lead.codigoAtendimento ? (lead.codigosExtras ? `${lead.codigoAtendimento} (também ${lead.codigosExtras})` : lead.codigoAtendimento) : "Não informado"} />
              {lead.codigoAtendimento ? (
                <Detail label="Chamou no WhatsApp" value={lead.chamouWhatsapp} />
              ) : null}
              <Detail label="Valor previsto" value={formatarMoeda(lead.valorPrevisto)} />
              <Detail label="Último contato" value={lead.ultimoContatoEm ? formatarDataHora(lead.ultimoContatoEm) : "Ainda não registrado"} />
              <Detail label="Próximo contato" value={lead.proximoContatoEm ? formatarData(lead.proximoContatoEm) : "Não programado"} />
            </div>
            {lead.observacoes ? <div className="mt-4 rounded-2xl bg-black/10 p-3 text-sm leading-6 text-slate-300">{lead.observacoes}</div> : null}
            {lead.motivoPerda ? <div className="mt-4 rounded-2xl border border-rose-300/15 bg-rose-400/8 p-3 text-sm text-rose-100"><strong>Motivo da perda:</strong> {lead.motivoPerda}</div> : null}
            {lead.ignorarVinculoTelefone ? <div className="mt-4 rounded-2xl border border-amber-300/20 bg-amber-400/10 p-3 text-sm leading-6 text-amber-100"><strong>Telefone compartilhado:</strong> este lead foi confirmado como uma pessoa diferente. O CRM não reutilizará automaticamente outro cliente apenas por este número.</div> : null}
          </section>

          <VinculoCliquePainel
            key={lead.id}
            leadId={lead.id}
            vinculo={vinculoClique}
            podeGerenciar={podeGerenciarMarketing}
            onAtualizado={onClose}
          />

          <section className="rounded-3xl border border-white/[0.10] bg-white/[0.055] p-4">
            <h4 className="flex items-center gap-2 font-semibold text-white"><Link2 className="size-4 text-cyan-900" />Vínculos</h4>
            <div className="mt-3 grid gap-2">
              {lead.cliente ? <Link href={`/clientes/${lead.cliente.id}`} className="flex items-center justify-between rounded-2xl border border-white/[0.08] bg-black/10 px-3 py-2 text-sm text-slate-200 hover:bg-white/[0.08]"><span>Cliente: {lead.cliente.nome}</span><ExternalLink className="size-4" /></Link> : <p className="rounded-2xl border border-dashed border-white/[0.10] p-3 text-xs text-slate-500">Ainda não há cliente vinculado.</p>}
              {podeGerenciarMarketing ? (
                <button type="button" onClick={() => onTrocarCliente(lead)} className="mt-2 text-xs font-semibold text-violet-300 hover:text-violet-200">
                  {lead.cliente ? "Trocar cliente vinculado" : "Vincular a um cliente existente"}
                </button>
              ) : null}
              {lead.agendamento ? <Link href="/agenda" className="rounded-2xl border border-cyan-300/10 bg-cyan-400/8 px-3 py-3 text-sm text-cyan-100 hover:bg-cyan-400/12"><div className="flex items-center justify-between"><strong>{formatarDataHora(lead.agendamento.data)}</strong><ExternalLink className="size-4" /></div><p className="mt-1 text-xs text-cyan-900">{lead.agendamento.procedimento} · {lead.agendamento.status}</p></Link> : null}
              {lead.receitaRastreada > 0 ? <div className="rounded-2xl border border-emerald-300/10 bg-emerald-400/8 px-3 py-3 text-sm text-emerald-200">Receita rastreada do agendamento: <strong>{formatarMoeda(lead.receitaRastreada)}</strong></div> : null}
            </div>
          </section>

          {podeGerenciarMarketing && isLeadAberto(lead) ? (
            <section className="rounded-3xl border border-white/[0.10] bg-white/[0.055] p-4">
              <h4 className="font-semibold text-white">Próxima ação</h4>
              <div className="mt-3 grid gap-3"><Input label="Próximo contato" type="date" value={followUp} onChange={setFollowUp} /><Button type="button" variant="outline" onClick={salvarFollowUp} disabled={pending}><Clock3 className="size-4" />Salvar follow-up</Button></div>
            </section>
          ) : null}

          {podeGerenciarMarketing && lead.etapa === "Perdido" ? (
            <section className="rounded-3xl border border-violet-300/20 bg-violet-400/[0.08] p-4">
              <h4 className="font-semibold text-white">Voltou a conversar?</h4>
              <p className="mt-1 text-xs leading-5 text-slate-400">
                Traz este lead de volta para o funil (Aguardando resposta). Depois é só tocar em Agendar.
              </p>
              <Button type="button" onClick={trazerDeVolta} disabled={pending} className="mt-3 w-full">
                <RefreshCw className="size-4" />Trazer de volta
              </Button>
            </section>
          ) : null}

          {podeGerenciarMarketing ? (
            <div className="grid gap-2 sm:grid-cols-2">
              <Button type="button" variant="outline" onClick={() => onEdit(lead)}><Pencil className="size-4" />Editar</Button>
              {podeGerenciarAgenda && isLeadAberto(lead) ? <Button type="button" variant="outline" onClick={() => onSchedule(lead)}><CalendarPlus className="size-4" />{lead.agendamento ? "Novo horário" : "Agendar"}</Button> : null}
              <Button type="button" variant="outline" onClick={() => onDelete(leadId)} className="text-rose-200"><Trash2 className="size-4" />Excluir lead</Button>
            </div>
          ) : null}
        </div>

        <div className="space-y-4">
          <section className="rounded-3xl border border-white/[0.10] bg-white/[0.055] p-4">
            <div className="flex items-center justify-between"><h4 className="flex items-center gap-2 font-semibold text-white"><History className="size-4 text-violet-300" />Histórico comercial</h4><span className="text-xs text-slate-500">Últimos {lead.interacoes.length}</span></div>
            <div className="mt-4 space-y-3">
              {lead.interacoes.length ? lead.interacoes.map((item) => (
                <div key={item.id} className="relative border-l border-white/[0.12] pl-4">
                  <span className="absolute -left-1 top-1 size-2 rounded-full bg-violet-400" />
                  <div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-sm text-slate-100">{item.tipo}</strong><span className="text-[11px] text-slate-500">{formatarDataHora(item.createdAt)}</span></div>
                  {item.descricao ? <p className="mt-1 text-xs leading-5 text-slate-400">{item.descricao}</p> : null}
                </div>
              )) : <p className="rounded-2xl border border-dashed border-white/[0.10] p-4 text-center text-xs text-slate-500">Ainda não há interações registradas.</p>}
            </div>
          </section>

          {podeGerenciarMarketing ? (
            <section className="rounded-3xl border border-white/[0.10] bg-white/[0.055] p-4">
              <h4 className="flex items-center gap-2 font-semibold text-white"><FileText className="size-4 text-violet-300" />Registrar observação</h4>
              <textarea value={nota} onChange={(event) => setNota(event.target.value)} placeholder="Ex: cliente pediu retorno após conversar com a família..." className="mt-3 min-h-28 w-full rounded-2xl border border-white/[0.10] bg-[#171d2d] p-3 text-sm text-slate-100 outline-none focus:border-violet-400/40" />
              <Button type="button" onClick={adicionarNota} disabled={pending || !nota.trim()} className="mt-3 w-full">Adicionar ao histórico</Button>
            </section>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}

function AgendarAvaliacaoModal({
  lead,
  profissionais,
  servicos,
  sinalPadrao,
  onClose,
  onSuccess,
}: {
  lead: MarketingLead | null;
  profissionais: MarketingProfissional[];
  servicos: MarketingServico[];
  sinalPadrao: number;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const avaliacao = servicos.find((servico) => normalizarTexto(servico.nome) === "avaliacao") || servicos[0];
  // Lead do anuncio "Limpeza de pele": ja abre com Limpeza de pele (nao Avaliacao).
  const doInteresse = lead ? servicoDoInteresse(lead.interesse, servicos) : null;
  const servicoPadraoLead = doInteresse || avaliacao;
  const [profissionalId, setProfissionalId] = useState("");
  const [servicoId, setServicoId] = useState("");
  const [data, setData] = useState(hojeInput());
  const [hora, setHora] = useState("");
  const [duracao, setDuracao] = useState("30");
  const [valor, setValor] = useState("0");
  const [sinalPago, setSinalPago] = useState(false);
  const [valorSinal, setValorSinal] = useState(() => textoSinalPadrao(sinalPadrao));
  // Encaixe sem intervalo sempre liberado (aparece marcado como "encaixe").
  const permitirEncaixeSemIntervalo = true;
  const [horarios, setHorarios] = useState<
    {
      hora: string;
      disponivel: boolean;
      motivo?: string;
      tipo?: "livre" | "agendamento" | "bloqueio" | "intervalo";
      encaixe?: boolean;
    }[]
  >([]);
  const [erro, setErro] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [loadingHorarios, startHorariosTransition] = useTransition();

  useEffect(() => {
    if (!lead) return;
    const servicoInicial = servicoPadraoLead;
    setProfissionalId(profissionais[0]?.id ? String(profissionais[0].id) : "");
    setServicoId(servicoInicial?.id ? String(servicoInicial.id) : "");
    setData(hojeInput());
    setHora("");
    setDuracao(String(servicoInicial?.duracaoPadrao || 30));
    setValor(String(servicoInicial?.valorPadrao || 0));
    setSinalPago(false);
    setErro(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lead, profissionais, servicoPadraoLead?.id]);

  useEffect(() => {
    if (!lead || !profissionalId || !data) {
      setHorarios([]);
      return;
    }

    startHorariosTransition(async () => {
      try {
        const resultado = await buscarDisponibilidadeAgenda({
          profissionalId: Number(profissionalId),
          data,
          duracao: Number(duracao) || 30,
          permitirEncaixeSemIntervalo,
        });
        setHorarios(resultado);

        // Mantem o horario somente se ele continuar disponivel.
        // Quando muda data, profissional ou duracao, a pessoa escolhe
        // conscientemente um dos horarios livres exibidos na tela.
        setHora((atual) =>
          resultado.some(
            (item) =>
              item.hora === atual &&
              item.disponivel,
          )
            ? atual
            : "",
        );
      } catch {
        setHorarios([]);
        setHora("");
      }
    });
  }, [lead, profissionalId, data, duracao, permitirEncaixeSemIntervalo]);

  if (!lead) return null;

  const leadId = lead.id;
  const servicoSelecionado = servicos.find((servico) => String(servico.id) === servicoId) || avaliacao;
  const disponiveis = horarios.filter((item) => item.disponivel);
  const encaixesDisponiveis = disponiveis.filter((item) => item.encaixe);
  const ocupados = horarios.filter((item) => !item.disponivel).slice(0, 8);
  // Duracao em texto ("5h", "1h30") e o horario em que o atendimento terminaria.
  const minutosAtendimento = Number(duracao) || 30;
  const duracaoTexto =
    minutosAtendimento >= 60
      ? `${Math.floor(minutosAtendimento / 60)}h${minutosAtendimento % 60 ? String(minutosAtendimento % 60).padStart(2, "0") : ""}`
      : `${minutosAtendimento} min`;
  const terminaria = (hora: string) => {
    const [h, m] = hora.split(":").map(Number);
    const total = h * 60 + m + minutosAtendimento;
    return `${String(Math.floor(total / 60) % 24).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
  };

  function escolherServico(id: string) {
    setServicoId(id);
    const servico = servicos.find((item) => String(item.id) === id);
    if (servico) {
      setDuracao(String(servico.duracaoPadrao));
      setValor(String(servico.valorPadrao));
    }
  }

  function salvar() {
    setErro(null);
    if (!profissionalId || !data || !hora || !servicoSelecionado) {
      setErro("Escolha profissional, serviço, data e um horário disponível.");
      return;
    }

    const servicoParaAgendar = servicoSelecionado;

    startTransition(async () => {
      try {
        await agendarAvaliacaoLead({
          leadId,
          profissionalId: Number(profissionalId),
          procedimento: servicoParaAgendar.nome,
          data,
          hora,
          duracao: Number(duracao) || servicoParaAgendar.duracaoPadrao,
          valor: Number(valor) || 0,
          sinalPago,
          valorSinal: sinalPago
            ? Number(valorSinal.replace(/\./g, "").replace(",", ".")) || 0
            : 0,
          permitirEncaixeSemIntervalo,
        });
        onSuccess();
      } catch (error) {
        setErro(error instanceof Error ? error.message : "Não foi possível criar o agendamento.");
      }
    });
  }

  return (
    <Modal title="Agendar pelo CRM" description={`Lead: ${lead.nome}`} onClose={onClose}>
      <div className="grid gap-4">
        {lead.agendamento ? (
          <div className="rounded-2xl border border-cyan-200 bg-cyan-50 p-3 text-sm leading-5 text-cyan-900 dark:border-cyan-400/20 dark:bg-cyan-400/10 dark:text-cyan-100">
            <strong>Agendamento atual:</strong> {formatarDataHora(lead.agendamento.data)}. Se ainda estiver ativo, o mesmo registro será reagendado sem criar duplicidade. Atendimentos já finalizados ou cancelados são preservados e um novo agendamento será criado.
          </div>
        ) : null}
        {erro ? (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-3 text-sm font-medium text-rose-800 dark:border-rose-400/20 dark:bg-rose-400/10 dark:text-rose-100">
            {erro}
          </div>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="grid gap-2 text-sm font-semibold text-slate-700 dark:text-slate-300">
            Profissional
            <select value={profissionalId} onChange={(event) => setProfissionalId(event.target.value)} className="premium-input w-full">
              <option value="">Selecione</option>
              {profissionais.map((item) => <option key={item.id} value={item.id}>{item.nome}</option>)}
            </select>
          </label>
          <label className="grid gap-2 text-sm font-semibold text-slate-700 dark:text-slate-300">
            Serviço
            <select value={servicoId} onChange={(event) => escolherServico(event.target.value)} className="premium-input w-full">
              <option value="">Selecione</option>
              {servicos.map((item) => <option key={item.id} value={item.id}>{item.nome}</option>)}
            </select>
            {doInteresse && String(doInteresse.id) === servicoId ? (
              <span className="text-xs font-normal text-emerald-700 dark:text-emerald-300">Preenchido pelo interesse do lead. Troque se for outro.</span>
            ) : lead.interesse && !doInteresse ? (
              <span className="text-xs font-normal text-amber-700 dark:text-amber-300">Interesse do lead: {lead.interesse}. Confira o serviço.</span>
            ) : null}
          </label>
        </div>
        <div className="grid gap-4 sm:grid-cols-3"><Input label="Data" type="date" min={hojeInput()} value={data} onChange={setData} /><Input label="Duração, min" type="number" min="15" step="5" value={duracao} onChange={setDuracao} /><Input label="Valor" type="number" min="0" step="0.01" value={valor} onChange={setValor} /></div>

        <div className="grid gap-2">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                Horários disponíveis
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                Escolha um dos horários livres abaixo.
              </p>
            </div>

            {!loadingHorarios && disponiveis.length > 0 ? (
              <span className="shrink-0 rounded-full border border-violet-200 bg-violet-50 px-2.5 py-1 text-[11px] font-bold text-violet-700 dark:border-violet-400/20 dark:bg-violet-400/10 dark:text-violet-200">
                {disponiveis.length} livre(s)
                {encaixesDisponiveis.length > 0
                  ? ` · ${encaixesDisponiveis.length} encaixe(s)`
                  : ""}
              </span>
            ) : null}
          </div>

          {loadingHorarios ? (
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-center text-sm font-medium text-slate-500 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-slate-400">
              Consultando agenda...
            </div>
          ) : disponiveis.length > 0 ? (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
              {disponiveis.map((item) => {
                const selecionado =
                  hora === item.hora;

                return (
                  <button
                    key={item.hora}
                    type="button"
                    onClick={() =>
                      setHora(item.hora)
                    }
                    className={`min-h-11 rounded-xl border px-2 py-2 text-sm font-bold transition ${
                      selecionado
                        ? item.encaixe
                          ? "border-amber-600 bg-amber-600 text-white shadow-md shadow-amber-500/20 ring-2 ring-amber-200"
                          : "border-violet-500 bg-violet-600 text-white shadow-md shadow-violet-500/20 ring-2 ring-violet-200"
                        : item.encaixe
                          ? "border-amber-300 bg-amber-50 text-amber-900 hover:border-amber-400 hover:bg-amber-100 dark:border-amber-400/30 dark:bg-amber-400/10 dark:text-amber-100"
                          : "border-slate-200 bg-white text-slate-700 hover:border-violet-300 hover:bg-violet-50 hover:text-violet-800 dark:border-white/[0.10] dark:bg-white/[0.05] dark:text-slate-200 dark:hover:border-violet-400/30 dark:hover:bg-violet-400/10"
                    }`}
                  >
                    <span className="block">{item.hora}</span>
                    {item.encaixe ? (
                      <span className={`mt-0.5 block text-[9px] uppercase tracking-wide ${selecionado ? "text-white/90" : "text-amber-700 dark:text-amber-200"}`}>
                        encaixe
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-center dark:border-amber-400/20 dark:bg-amber-400/10">
              <p className="text-sm font-bold text-amber-900 dark:text-amber-100">
                Nenhum horário disponível
              </p>

              <p className="mt-1 text-xs text-amber-700 dark:text-amber-200/70">
                Escolha outra data, profissional ou ajuste a duração.
              </p>
            </div>
          )}

          {hora ? (
            <div className="flex items-center gap-2 rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 text-xs font-semibold text-violet-800 dark:border-violet-400/20 dark:bg-violet-400/10 dark:text-violet-200">
              <CheckCircle2 className="size-4" />
              Horário selecionado: {hora}
              {horarios.find((item) => item.hora === hora)?.encaixe
                ? " · encaixe: fica sem o intervalo de 30 min (pode salvar)"
                : ""}
            </div>
          ) : null}
        </div>

        <label className="flex cursor-pointer items-center justify-between gap-4 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3.5 transition hover:bg-emerald-100 dark:border-emerald-400/20 dark:bg-emerald-400/[0.08] dark:hover:bg-emerald-400/[0.12]">
          <span className="min-w-0">
            <span className="block text-sm font-bold text-emerald-900 dark:text-emerald-200">
              Pagou sinal
            </span>
            <span className="mt-0.5 block text-xs leading-5 text-emerald-700 dark:text-emerald-200/70">
              Marque quando o cliente já tiver pago o sinal da reserva. O marcador aparecerá automaticamente na agenda.
            </span>
          </span>

          <input
            type="checkbox"
            checked={sinalPago}
            onChange={(event) => setSinalPago(event.target.checked)}
            className="size-5 shrink-0 accent-emerald-600"
          />
        </label>

        {sinalPago ? (
          <label className="block rounded-2xl border border-emerald-200 bg-white px-4 py-3 dark:border-emerald-400/20 dark:bg-white/[0.04]">
            <span className="block text-xs font-bold text-slate-700 dark:text-slate-200">
              Valor do sinal (R$)
            </span>
            <input
              type="text"
              inputMode="decimal"
              value={valorSinal}
              onChange={(event) => setValorSinal(event.target.value)}
              placeholder={textoSinalPadrao(sinalPadrao)}
              className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-900 outline-none focus:border-emerald-400 dark:border-white/10 dark:bg-white/[0.06] dark:text-white"
            />
            <span className="mt-1.5 block text-[11px] leading-4 text-slate-500 dark:text-slate-400">
              O sinal entra no Financeiro e é descontado do total quando a cliente for atendida.
            </span>
          </label>
        ) : null}

        {ocupados.length ? (
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 dark:border-white/[0.08] dark:bg-white/[0.04]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                  Também indisponíveis
                </p>
                <p className="mt-0.5 text-xs leading-5 text-slate-500">
                  Com {duracaoTexto} de atendimento, começar nestes horários faria a sessão terminar em cima
                  de outro compromisso (ou sem o intervalo de 30 min). Ao lado: até que horas iria e com o
                  que bateria.
                </p>
                {minutosAtendimento >= 180 ? (
                  <p className="mt-1 text-xs font-semibold text-amber-700">
                    A duração está em {duracaoTexto}. Se estiver errada, corrija no campo &quot;Duração&quot; e
                    os horários livres mudam na hora.
                  </p>
                ) : null}
              </div>

              <span className="shrink-0 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-600 dark:border-white/[0.10] dark:bg-white/[0.06] dark:text-slate-300">
                {ocupados.length} indisponível(is)
              </span>
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              {ocupados.map((item) => (
                <span
                  key={item.hora}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium ${
                    item.tipo === "intervalo"
                      ? "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-400/20 dark:bg-amber-400/10 dark:text-amber-100"
                      : "border-slate-200 bg-white text-slate-600 dark:border-white/[0.10] dark:bg-white/[0.05] dark:text-slate-300"
                  }`}
                >
                  <span className="font-bold">
                    {item.hora}–{terminaria(item.hora)}
                  </span>
                  <span className={item.tipo === "intervalo" ? "text-amber-500" : "text-slate-400"}>·</span>
                  <span>
                    {item.tipo === "intervalo"
                      ? item.motivo || "sem o intervalo de 30 min"
                      : `bate com ${item.motivo || "outro compromisso"}`}
                  </span>
                </span>
              ))}
            </div>
          </div>
        ) : null}
        <div className="rounded-2xl border border-cyan-200 bg-cyan-50 p-3 text-xs leading-5 text-cyan-900 dark:border-cyan-400/20 dark:bg-cyan-400/10 dark:text-cyan-100">
          Ao salvar, o sistema reutiliza um cliente existente pelo telefone ou cria o cadastro necessário, gera o agendamento real e move o lead para Agendado.
          {sinalPago ? " O sinal será marcado como pago na agenda." : ""}
        </div>
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end"><Button type="button" variant="outline" onClick={onClose}>Cancelar</Button><Button type="button" onClick={salvar} disabled={pending || loadingHorarios || !hora}><CalendarPlus className="size-4" />{pending ? "Agendando..." : "Criar agendamento"}</Button></div>
      </div>
    </Modal>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return <div><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</p><p className="mt-1 text-sm font-semibold text-slate-800 dark:text-slate-200">{value}</p></div>;
}

function Modal({ title, description, children, onClose, wide = false }: { title: string; description: string; children: React.ReactNode; onClose: () => void; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 backdrop-blur-sm sm:items-center sm:p-4" style={{ backgroundColor: "rgba(2, 6, 23, 0.55)" }}>
      <div className={`max-h-[92vh] w-full overflow-y-auto rounded-t-[2rem] border border-slate-200 bg-white p-5 text-slate-900 shadow-2xl shadow-slate-950/20 scrollbar-premium dark:border-white/[0.12] dark:bg-[#171d2a] dark:text-slate-100 dark:shadow-black/40 sm:rounded-[2rem] sm:p-6 ${wide ? "sm:max-w-6xl" : "sm:max-w-3xl"}`}>
        <div className="mb-6 flex items-start justify-between gap-4">
          <div>
            <h3 className="text-xl font-bold text-slate-950 dark:text-white">{title}</h3>
            <p className="mt-1 text-sm font-medium text-slate-500 dark:text-slate-400">{description}</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-2xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:border-violet-200 hover:bg-violet-50 hover:text-violet-800 dark:border-white/[0.10] dark:bg-white/[0.06] dark:text-slate-300 dark:hover:bg-white/[0.10]">Fechar</button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Input({ label, onChange, ...props }: Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange"> & { label: string; onChange: (value: string) => void }) {
  return <label className="grid gap-2 text-sm font-semibold text-slate-700 dark:text-slate-300">{label}<input {...props} onChange={(event) => onChange(event.target.value)} className="premium-input w-full" /></label>;
}

function Select({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (value: string) => void }) {
  return <label className="grid gap-2 text-sm font-semibold text-slate-700 dark:text-slate-300">{label}<select value={value} onChange={(event) => onChange(event.target.value)} className="premium-input w-full">{options.map((option) => <option key={option} value={option}>{option}</option>)}</select></label>;
}

function Textarea({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <label className="grid gap-2 text-sm font-semibold text-slate-700 dark:text-slate-300">{label}<textarea value={value} onChange={(event) => onChange(event.target.value)} className="min-h-28 rounded-3xl border border-slate-200 bg-white p-4 text-sm text-slate-900 outline-none focus:border-violet-400 focus:ring-4 focus:ring-violet-100 dark:border-white/[0.10] dark:bg-[#1d2437] dark:text-slate-100 dark:focus:border-violet-400/40 dark:focus:ring-violet-500/15" /></label>;
}