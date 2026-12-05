"use server";

import { revalidatePath } from "next/cache";

import { requirePermission } from "@/lib/auth";
import { registrarReativacaoNoBanco, type AcaoReativacao } from "@/lib/reativacao-registro";

export type { AcaoReativacao };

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

