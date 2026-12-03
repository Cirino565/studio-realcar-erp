export type ClienteAnamneseData = {
  id: number;
  procedimento: string | null;
  queixaPrincipal: string | null;
  alergias: string | null;
  medicamentos: string | null;
  doencasPreExistentes: string | null;
  procedimentosAnteriores: string | null;
  gestante: boolean;
  lactante: boolean;
  usaAcidos: boolean;
  possuiMarcapasso: boolean;
  restricoes: string | null;
  objetivoTratamento: string | null;
  observacoesClinicas: string | null;
  respostasRapidas: string | null;
  assinaturaCliente: string | null;
  assinaturaNome: string | null;
  termoConsentimento: boolean;
  declaracaoTexto: string | null;
  declaracaoVersao: string | null;
  status: string;
  versao: number;
  finalizadaEm: string | null;
  assinadaEm: string | null;
  profissional: string | null;
  dataFicha: string;
  updatedAt: string;
};

export type ClienteFotoData = {
  id: number;
  titulo: string;
  tipo: string;
  procedimento: string | null;
  url: string;
  descricao: string | null;
  dataRegistro: string;
  armazenamento: string;
  nomeArquivo: string | null;
  tamanhoBytes: number | null;
};

export type ClienteDocumentoData = {
  id: number;
  titulo: string;
  tipo: string;
  url: string | null;
  observacoes: string | null;
  dataRegistro: string;
};

export type ClienteProcedimentoData = {
  id: number;
  nome: string;
  profissional: string | null;
  valor: number;
  status: string;
  dataProcedimento: string;
  observacoes: string | null;
};

/** Produtos (e kits) comprados numa venda, para a ficha mostrar o que levou. */
export type ClienteCompraData = {
  id: number;
  data: string;
  itens: { descricao: string; quantidade: number; valorTotal: number }[];
};

export type ClienteEvolucaoData = {
  id: number;
  titulo: string;
  descricao: string;
  profissional: string | null;
  dataRegistro: string;
  // Quantas vezes esta evolução já foi editada depois de salva.
  totalVersoes: number;
};

export type ClienteEvolucaoPendenteData = {
  id: number;
  clienteId: number;
  cliente: string;
  procedimento: string;
  profissional: string | null;
  data: string;
  pendenteDesde: string;
};

export type ClienteClinicoData = {
  id: number;
  nome: string;
  telefone: string;
  whatsapp: string | null;
  anamnese: ClienteAnamneseData | null;
  anamneses: ClienteAnamneseData[];
  fotos: ClienteFotoData[];
  documentos: ClienteDocumentoData[];
  procedimentos: ClienteProcedimentoData[];
  compras: ClienteCompraData[];
  evolucoes: ClienteEvolucaoData[];
  evolucoesPendentes: ClienteEvolucaoPendenteData[];
  podeRegistrarEvolucao: boolean;
  anamneseModelos: ClienteAnamneseModeloData[];
  anamneseRespostas: ClienteAnamneseRespostaData[];
  driveConfigurado: boolean;
  pacotes: ClientePacoteData[];
  /**
   * Sinais ja pagos de horarios que ainda nao foram finalizados (ou em que ela
   * faltou e o sinal ficou retido). Entra no "Investimento": e dinheiro ja
   * recebido. Ao finalizar, o sinal vira parte do procedimento (nao conta 2x).
   */
  sinaisPagos?: number;
  /** Procedimentos ativos para escolher ao criar pacote (os de "Pacote" primeiro). */
  procedimentosPacote?: { id: number; nome: string; valorPadrao: number }[];
  formasPagamento: ClienteFormaPagamentoOption[];
  contas: ClienteContaFinanceiraOption[];
};

export type ClientePacoteData = {
  id: number;
  descricao: string;
  valorTotal: number;
  valorPago: number;
  status: string;
  observacoes: string | null;
  createdAt: string;
  /** Numero de sessoes (null = sem controle) e quantas ja foram feitas. */
  sessoes: number | null;
  sessoesFeitas: number;
  /** O dinheiro entrou pela venda do atendimento, nao pelo pacote. */
  pagoNoAtendimento: boolean;
};

export type ClienteFormaPagamentoOption = {
  id: number;
  nome: string;
};

export type ClienteContaFinanceiraOption = {
  id: number;
  nome: string;
  principal: boolean;
};

export type ClienteAnamnesePerguntaModelo = {
  id: number;
  modeloId: number;
  pergunta: string;
  tipo: string;
  opcoes: string | null;
  obrigatoria: boolean;
  ativa: boolean;
  ordem: number;
};

export type ClienteAnamneseModeloData = {
  id: number;
  nome: string;
  procedimentoNome: string | null;
  status: string;
  perguntas: ClienteAnamnesePerguntaModelo[];
};

export type ClienteAnamneseRespostaData = {
  id: number;
  anamneseId: number | null;
  perguntaId: number | null;
  procedimento: string | null;
  perguntaTexto: string;
  tipo: string;
  resposta: string | null;
  observacao: string | null;
  profissional: string | null;
  dataResposta: string;
};
