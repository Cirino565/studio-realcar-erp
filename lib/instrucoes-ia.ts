/*
 * Instrucoes da atendente virtual, separadas por assunto (tela de
 * Configuracoes > Mensagens). Ficam guardadas juntas num texto (JSON). Textos
 * antigos (tudo num bloco so) sao separados pelas primeiras palavras de cada
 * linha. Funcao pura: serve para a tela e para o servidor.
 */

export type InstrucoesIa = {
  endereco: string;
  mapa: string;
  sinal: string;
  pagamento: string;
  regras: string;
  promocoes: string;
  outras: string;
};

export const SECOES_IA: { campo: keyof InstrucoesIa; titulo: string; ajuda: string; linhas: number }[] = [
  {
    campo: "endereco",
    titulo: "📍 Endereço e como chegar",
    ajuda: "Endereço, referência e orientação de chegada (ex.: cadastro na recepção do prédio).",
    linhas: 3,
  },
  { campo: "mapa", titulo: "🗺️ Link do Google Maps", ajuda: "Cole o link de Compartilhar do Google Maps.", linhas: 1 },
  {
    campo: "sinal",
    titulo: "💎 Sinal, cancelamento e faltas",
    ajuda: "Valor do sinal, como é pago, prazo para remarcar sem perder e o que acontece se faltar.",
    linhas: 3,
  },
  { campo: "pagamento", titulo: "💳 Formas de pagamento", ajuda: "Pix, cartão, parcelamento...", linhas: 1 },
  {
    campo: "regras",
    titulo: "✨ Regras e detalhes dos procedimentos",
    ajuda: "Uma regra por linha. Ex.: depilação só para mulheres; avaliação gratuita; tolerância de 15 minutos.",
    linhas: 5,
  },
  {
    campo: "promocoes",
    titulo: "🎁 Promoções do momento",
    ajuda: "Só o que está valendo agora, com a data final. Em branco = nenhuma promoção (ela nunca inventa desconto).",
    linhas: 2,
  },
  { campo: "outras", titulo: "📝 Outras instruções", ajuda: "Qualquer outra orientação para ela.", linhas: 3 },
];

export function instrucoesVazias(): InstrucoesIa {
  return { endereco: "", mapa: "", sinal: "", pagamento: "", regras: "", promocoes: "", outras: "" };
}

/** Le o que esta guardado (JSON novo ou texto antigo num bloco so). */
export function lerInstrucoes(texto?: string | null): InstrucoesIa {
  const vazio = instrucoesVazias();
  const valor = (texto || "").trim();
  if (!valor) return vazio;
  if (valor.startsWith("{")) {
    try {
      const dados = JSON.parse(valor) as Partial<InstrucoesIa>;
      for (const chave of Object.keys(vazio) as (keyof InstrucoesIa)[]) {
        vazio[chave] = typeof dados[chave] === "string" ? dados[chave]!.trim() : "";
      }
      return vazio;
    } catch {
      // texto que so comeca com "{": trata como antigo
    }
  }
  const juntar = (campo: keyof InstrucoesIa, linha: string) => {
    vazio[campo] = vazio[campo] ? `${vazio[campo]}\n${linha}` : linha;
  };
  for (const bruta of valor.split(/\r?\n/)) {
    const linha = bruta.trim();
    if (!linha) continue;
    const minuscula = linha.toLowerCase();
    if (/^https?:\/\/(maps\.|goo\.gl|www\.google\.[a-z.]+\/maps|maps\.app)/.test(minuscula)) juntar("mapa", linha);
    else if (/^endere[cç]o\s*:/.test(minuscula)) juntar("endereco", linha.replace(/^endere[cç]o\s*:\s*/i, ""));
    else if (/^(sinal|cancelar|cancelamento|falta)/.test(minuscula)) juntar("sinal", linha);
    else if (/^(aceitamos|pagamento|formas de pagamento)/.test(minuscula)) juntar("pagamento", linha);
    else if (/^(promo|desconto)/.test(minuscula)) juntar("promocoes", linha);
    else juntar("regras", linha);
  }
  return vazio;
}

export function guardarInstrucoes(dados: InstrucoesIa): string | null {
  const limpo = instrucoesVazias();
  let algum = false;
  for (const chave of Object.keys(limpo) as (keyof InstrucoesIa)[]) {
    limpo[chave] = String(dados[chave] ?? "").trim().slice(0, 2000);
    if (limpo[chave]) algum = true;
  }
  return algum ? JSON.stringify(limpo) : null;
}

/** Texto para a IA, organizado por assunto. */
export function instrucoesParaIa(texto?: string | null): string {
  const dados = lerInstrucoes(texto);
  const partes: string[] = [];
  for (const secao of SECOES_IA) {
    const valor = dados[secao.campo].trim();
    if (!valor) continue;
    const titulo = secao.titulo.replace(/^\S+\s/, "");
    partes.push(`${titulo}:\n${valor}`);
  }
  if (!dados.promocoes.trim()) partes.push("Promoções do momento:\nNenhuma. Não ofereça desconto nem promoção.");
  return partes.join("\n\n");
}
