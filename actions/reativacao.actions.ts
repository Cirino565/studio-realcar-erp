"use server";

import { revalidatePath } from "next/cache";

import { requirePermission } from "@/lib/auth";
import { registrarReativacaoNoBanco, type AcaoReativacao as Acao } from "@/lib/reativacao-registro";

// Arquivo "use server": so pode exportar funcoes. Tipo declarado aqui (um
// "export type { ... }" vira exportacao de valor e quebra todas as acoes).
export type AcaoReativacao = Acao;

export async function registrarReativacao(
  clienteId: number,
  acao: AcaoReativacao,
  meses?: number,
  mensagem?: string,
) {
  const usuario = await requirePermission("dashboard.visualizar");
  const resultado = await registrarReativacaoNoBanco(clienteId, acao, meses, mensagem, usuario.email);

  revalidatePath("/");
  revalidatePath("/comunicacoes");
  revalidatePath("/retornos");

  return resultado;
}

