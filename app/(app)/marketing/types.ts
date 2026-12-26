import type { AlertaAnuncio } from "@/lib/alerta-anuncios";
import type { CampanhaMarketing, Lead, LeadInteracao } from "@prisma/client";

export type LeadEtapa = "Novo" | "Aguardando resposta" | "Agendado" | "Convertido" | "Perdido";

export type MarketingLead = Lead & {
  cliente: {
    id: number;
    nome: string;
  } | null;
  agendamento: {
    id: number;
    data: Date;
    status: string;
    procedimento: string;
    profissional: {
      id: number;
      nome: string;
    } | null;
  } | null;
  campanha: {
    id: number;
    nome: string;
    canal: string;
  } | null;
  interacoes: LeadInteracao[];
  receitaRastreada: number;
  // Teve clique pago (codigo do clique ou origem Google Ads).
  cliquePago: boolean;
};

export type MarketingCampanha = CampanhaMarketing & {
  /** Maximo que aceita pagar de anuncio por cliente (null = padrao R$ 130). */
  limitePorCliente?: number | null;
  /** Alertas so contam a partir deste dia (null = ultimos 14 dias). */
  medirAlertaDesde?: string | null;
  /** Alertas dos ultimos 14 dias (so campanhas ativas; calculados uma vez por dia). */
  alertasAnuncio?: AlertaAnuncio[];
  metricas: {
    leads: number;
    convertidos: number;
    clientes: number;
    // Cairam na pagina da campanha mas nao tiveram clique pago: ficam fora dos numeros.
    leadsSoPagina: number;
    clientesSoPagina: number;
    receitaSoPagina: number;
    receitaBruta: number;
    taxasPagamento: number;
    receitaLiquida: number;
    custoReal: number;
    resultado: number;
    roas: number | null;
  };
};

export type MarketingClienteOption = {
  id: number;
  nome: string;
  telefone: string;
  whatsapp: string | null;
  campanhaAquisicaoId: number | null;
  // Teve clique pago (codigo do clique ou origem Google Ads).
  cliquePago: boolean;
  createdAt: Date;
};


export type { ItemReceitaCampanha } from "@/lib/receita-campanha";

export type MarketingReceitaOption = {
  id: number;
  descricao: string;
  valor: number;
  data: Date;
  clienteId: number | null;
  clienteNome: string | null;
  vendaId: number | null;
};

export type MarketingContaOption = {
  id: number;
  nome: string;
  banco: string | null;
  principal: boolean;
};

export type MarketingProfissional = {
  id: number;
  nome: string;
};

export type MarketingServico = {
  id: number;
  nome: string;
  duracaoPadrao: number;
  valorPadrao: number;
};

export type LeadFormData = {
  nome: string;
  telefone: string;
  origem: string;
  interesse: string;
  etapa: LeadEtapa;
  valorPrevisto: number;
  observacoes: string;
  campanhaId: number | null;
  codigoAtendimento: string;
};

export type CampanhaFormData = {
  nome: string;
  canal: string;
  utmCampaign: string;
  investimento: number;
  leads: number;
  status: string;
  inicio: string;
  fim: string;
  observacoes: string;
  procedimentoServicoId: number | null;
};

export type MarketingResumo = {
  totalLeads: number;
  leadsAtivos: number;
  leadsPendentesDeAcao: number;
  leadsConvertidos: number;
  leadsPerdidos: number;
  avaliacoesAgendadas: number;
  pipelineTotal: number;
  pipelineAtivo: number;
  ticketMedioPrevisto: number;
  campanhasAtivas: number;
  investimentoTotal: number;
  custoRealTotal: number;
  custoPorCliente: number;
  taxaConversao: number;
  receitaRastreada: number;
  receitaLiquida: number;
  resultadoMarketing: number;
  leadsComCodigo: number;
  leadsChamaramWhatsapp: number;
  taxaChamouWhatsapp: number | null;
};

export const LEAD_ETAPAS: { value: LeadEtapa; label: string; description: string }[] = [
  { value: "Novo", label: "Novo", description: "Chegou o lead, ainda não virou nada" },
  { value: "Aguardando resposta", label: "Aguardando resposta", description: "Conversou e ficou de retornar, ou está decidindo" },
  { value: "Agendado", label: "Agendado", description: "Tem data marcada na agenda" },
  { value: "Convertido", label: "Convertido", description: "Virou cliente ou fechou oportunidade" },
  { value: "Perdido", label: "Perdido", description: "Oportunidade encerrada sem avanço" },
];

export const CAMPANHA_STATUS = ["Ativa", "Pausada", "Finalizada"] as const;

export const CAMPANHA_CANAIS = [
  "Instagram",
  "WhatsApp",
  "Google Ads",
  "Meta Ads",
  "Indicação",
  "Orgânico",
  "Parceria",
  "Outro",
] as const;