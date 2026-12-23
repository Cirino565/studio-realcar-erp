/**
 * Custo do atendimento de uma venda: o custo por atendimento ATUAL de cada
 * procedimento (Configuracoes > Servicos; assim, mudar o valor la ja muda a
 * conta) + o custo dos produtos que ja ficou gravado na venda. Retorno sem
 * cobranca (valor zero) nao soma custo de procedimento.
 */
export function custoDoAtendimento(
  custoTotalDaVenda: number,
  itensDeServico: Array<{
    quantidade: number;
    valorTotal: number;
    custoTotal: number;
    procedimentoServico: { custoPadrao: number } | null;
  }>,
) {
  const custoServicosGravado = itensDeServico.reduce((total, item) => total + Math.max(0, item.custoTotal || 0), 0);
  const custoProdutos = Math.max(0, (custoTotalDaVenda || 0) - custoServicosGravado);
  const custoServicos = itensDeServico.reduce((total, item) => {
    if (!(item.valorTotal > 0)) return total;
    const porAtendimento = item.procedimentoServico
      ? Math.max(0, item.procedimentoServico.custoPadrao || 0) * Math.max(1, item.quantidade || 1)
      : Math.max(0, item.custoTotal || 0);
    return total + porAtendimento;
  }, 0);
  return Math.round((custoProdutos + custoServicos) * 100) / 100;
}
