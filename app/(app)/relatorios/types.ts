import type { RetornoDados } from "./retorno";

export type PeriodoRelatorio = "todos" | "mes" | "trimestre" | "ano";

export type AbaRelatorio = "financeiro" | "agenda" | "clientes" | "retorno" | "estoque";

export type ClienteRelatorio = {
  id: number;
  nome: string;
  telefone: string;
  whatsapp: string | null;
  status: string;
  procedimento: string | null;
  valorGasto: number;
  ultimaVisita: string | null;
  createdAt: string;
};

export type AgendamentoRelatorio = {
  id: number;
  clienteId: number;
  clienteNome: string;
  clienteTelefone: string;
  clienteWhatsapp: string | null;
  procedimento: string;
  data: string;
  status: string;
};

export type LancamentoRelatorio = {
  id: number;
  descricao: string;
  valor: number;
  tipo: string;
  categoria: string | null;
  data: string;
};

export type ProdutoRelatorio = {
  id: number;
  nome: string;
  categoria: string | null;
  unidade: string;
  quantidade: number;
  estoqueMinimo: number;
  valorCompra: number;
  valorVenda: number;
  status: string;
  fornecedorNome: string | null;
};

export type RelatoriosData = {
  clientes: ClienteRelatorio[];
  agendamentos: AgendamentoRelatorio[];
  lancamentos: LancamentoRelatorio[];
  produtos: ProdutoRelatorio[];
  retorno: RetornoDados;
};
