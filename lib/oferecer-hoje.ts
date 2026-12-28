import { prisma } from "@/lib/prisma";

/*
 * Configuracoes > Mensagens: a atendente virtual oferece (ou nao) horario para
 * o mesmo dia. Desligado: ela nunca oferece hoje, nem se a cliente pedir.
 * Coluna nova (lida direto do banco); sem a coluna, vale "oferece".
 */
export async function ofereceHorarioHoje(): Promise<boolean> {
  const linhas = await prisma
    .$queryRaw<Array<{ valor: boolean | null }>>`SELECT "atendimentoIaOfereceHoje" AS "valor" FROM "ConfiguracaoClinica" ORDER BY "id" ASC LIMIT 1`
    .catch(() => [] as Array<{ valor: boolean | null }>);
  return linhas[0]?.valor !== false;
}
