// Frase que entra no {{2}} do modelo "Saudade de voce":
// "...ja esta na epoca de {{2}} aqui no Studio Realcar."
// Sem banco de dados: pode ser usada na tela (previa) e no envio.

const SEM_PROCEDIMENTO = "Último atendimento";

function normalizar(texto: string) {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

export function fraseDaSaudade(procedimento: string | null | undefined) {
  const nome = (procedimento || "").trim();
  const chave = normalizar(nome);
  if (!nome || nome === SEM_PROCEDIMENTO || chave.includes("avaliac")) return "cuidar de você de novo";
  if (chave.includes("limpeza")) return "repetir a sua limpeza de pele";
  // "Depilação a laser" vira "depilação a laser"; sigla (PEIM) fica igual.
  const segunda = nome.charAt(1);
  const ehSigla = segunda !== "" && segunda === segunda.toLocaleUpperCase("pt-BR") && segunda !== segunda.toLocaleLowerCase("pt-BR");
  const texto = ehSigla ? nome : `${nome.charAt(0).toLocaleLowerCase("pt-BR")}${nome.slice(1)}`;
  return `fazer a sua próxima sessão de ${texto}`;
}
