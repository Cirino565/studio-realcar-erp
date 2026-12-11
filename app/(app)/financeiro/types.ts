export type TipoLancamento = "ENTRADA" | "SAIDA";

/** Periodo que a tela carrega do banco (so ele, para ficar leve). */
export type PeriodoCarregado = "mes" | "anterior" | "ano" | "tudo";

export type PeriodoFinanceiro =
  | "todos"
  | "hoje"
  | "semana"
  | "mes"
  | "ano";

export type ContaFinanceiraData = {
  id: number;
  nome: string;
  banco: string | null;
  tipo: string;
  saldoInicial: number;
  saldoBancoInformado: number | null;
  conciliadoEm: Date | null;
  diferencaConciliacao: number | null;
  principal: boolean;
  status: string;
  observacoes: string | null;
  createdAt: Date;
  saldoCalculado: number;
  entradasLiquidas: number;
  saidas: number;
};

export type FormaPagamentoConfigData = {
  id: number;
  nome: string;
  taxaPercentual: number;
  taxaFixa: number;
  prazoDias: number;
  status: string;
  ordem: number;
};

export type CampanhaFinanceiroOption = {
  id: number;
  nome: string;
  canal: string;
  status: string;
};

export type ClienteFinanceiroOption = {
  id: number;
  nome: string;
  telefone: string;
  whatsapp: string | null;
};

export type LancamentoFinanceiro = {
  id: number;
  descricao: string;
  valor: number;
  valorLiquido?: number | null;
  taxaPagamento?: number;
  taxaPercentualAplicada?: number;
  taxaFixaAplicada?: number;
  tipo: string;
  categoria: string | null;
  observacoes: string | null;
  data: Date;
  formaPagamento?: string | null;
  formaPagamentoConfigId?: number | null;
  contaFinanceiraId?: number | null;
  campanhaId?: number | null;
  statusPagamento?: string | null;
  origem?: string | null;
  agendamentoId?: number | null;
  clienteId?: number | null;
  contaFinanceira?: { id: number; nome: string } | null;
  campanha?: { id: number; nome: string } | null;
  venda?: {
    id: number;
    situacao: string;
  } | null;
  // Conta fixa: de qual conta e de qual mes ("2026-10") e quando vence.
  contaFixaId?: number | null;
  competencia?: string | null;
  vencimento?: Date | null;
  // Parcela adiada: o vencimento normal daquele mes.
  vencimentoOriginal?: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type ContaFixaData = {
  id: number;
  nome: string;
  valor: number;
  diaVencimento: number;
  categoria: string | null;
  formaPagamento: string | null;
  contaFinanceiraId: number | null;
  valorVariavel: boolean;
  status: string;
  inicioCompetencia: string;
  observacoes: string | null;
};

export type FinanceiroResumoData = {
  entradas: number;
  entradasLiquidas: number;
  taxasPagamento: number;
  saidas: number;
  saldo: number;
  quantidadeEntradas: number;
  quantidadeSaidas: number;
  totalLancamentos: number;
  ticketMedioEntrada: number;
  maiorEntrada: number;
  maiorSaida: number;
};
