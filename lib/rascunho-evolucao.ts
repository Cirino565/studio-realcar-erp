// Rascunho da evolucao guardado no proprio celular (localStorage) enquanto a
// Vivian escreve. Se a pagina recarregar (ex.: o celular fecha a aba ao abrir
// a camera para as fotos), se der erro ao salvar ou se a janela fechar sem
// querer, o texto volta sozinho ao abrir de novo o mesmo atendimento.
// Apagado quando a evolucao e salva. Rascunhos com mais de 7 dias somem.

const PREFIXO = "rascunho-evolucao:";
const VALIDADE_MS = 7 * 24 * 60 * 60 * 1000;

type Guardado = { texto: string; em: number };

export function chaveRascunho(agendamentoId: number, parte = "principal") {
  return `${PREFIXO}${agendamentoId}:${parte}`;
}

export function lerRascunho(chave: string): string {
  try {
    const bruto = window.localStorage.getItem(chave);
    if (!bruto) return "";
    const guardado = JSON.parse(bruto) as Guardado;
    if (!guardado?.texto || Date.now() - guardado.em > VALIDADE_MS) {
      window.localStorage.removeItem(chave);
      return "";
    }
    return guardado.texto;
  } catch {
    return "";
  }
}

export function guardarRascunho(chave: string, texto: string) {
  try {
    if (texto.trim()) window.localStorage.setItem(chave, JSON.stringify({ texto, em: Date.now() } satisfies Guardado));
    else window.localStorage.removeItem(chave);
  } catch {
    // Sem espaco ou modo privado: segue sem rascunho.
  }
}

/** Apaga o rascunho deste atendimento (todas as partes). */
export function apagarRascunhos(agendamentoId: number) {
  try {
    const inicio = `${PREFIXO}${agendamentoId}:`;
    const chaves: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const chave = window.localStorage.key(i);
      if (chave?.startsWith(inicio)) chaves.push(chave);
    }
    for (const chave of chaves) window.localStorage.removeItem(chave);
  } catch {
    // ignora
  }
}
