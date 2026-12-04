"use server";

import { requirePermission } from "@/lib/auth";
import { enviarPush } from "@/lib/push";

/** Manda um aviso de teste para TODOS os aparelhos com avisos ativados. */
export async function testarAvisoTodosAparelhos() {
  const usuario = await requirePermission("configuracoes.gerenciar");
  const enviados = await enviarPush({
    titulo: "Teste de aviso do CRM",
    corpo: `${usuario.nome || "Equipe"} mandou um teste. Se você está lendo isto, este celular recebe os avisos (agendamento novo, cliente quer agendar etc.).`,
    url: "/",
    tag: "teste-todos",
  });
  return { enviados };
}
