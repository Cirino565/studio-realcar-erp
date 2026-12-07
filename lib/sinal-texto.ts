/** Texto para o campo de valor do sinal (ex.: 30 -> "30,00"). Usado nas telas. */
export function textoSinalPadrao(valor: number) {
  const numero = Number.isFinite(valor) && valor > 0 ? valor : 30;
  return numero.toFixed(2).replace(".", ",");
}
