/**
 * Acha o servico da agenda que corresponde ao "interesse" do lead
 * (ex.: lead do anuncio "Limpeza de pele" -> servico "Limpeza de pele").
 * Funcao pura (sem banco): pode ser usada na tela.
 *
 * 1) Nome igual (sem ligar para acento/maiuscula) -> esse.
 * 2) Senao, o UNICO servico (sem "pacote" no nome) que comeca com o interesse.
 * Na duvida (mais de um possivel) ou sem interesse: null.
 */
function chave(texto?: string | null) {
  return (texto || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function servicoDoInteresse<T extends { nome: string }>(
  interesse: string | null | undefined,
  servicos: T[],
): T | null {
  const alvo = chave(interesse);
  if (!alvo) return null;
  const exatos = servicos.filter((item) => chave(item.nome) === alvo);
  if (exatos.length === 1) return exatos[0];
  if (exatos.length > 1) return null;
  const parecidos = servicos.filter((item) => {
    const nome = chave(item.nome);
    return !nome.includes("pacote") && (nome.startsWith(`${alvo} `) || nome.startsWith(`${alvo}(`));
  });
  return parecidos.length === 1 ? parecidos[0] : null;
}
