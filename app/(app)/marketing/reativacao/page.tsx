import { canAccess, requirePagePermission } from "@/lib/auth";
import { carregarReativacao, lerFiltros } from "@/lib/reativacao-perdidos-dados";

import ReativacaoClient from "./components/ReativacaoClient";
import CorrigirSemInteresse from "./components/CorrigirSemInteresse";
import { listarSemInteresseQueSumiram } from "@/lib/corrigir-sem-interesse";

export const dynamic = "force-dynamic";

type Props = {
  searchParams?: Promise<Record<string, string | undefined>> | Record<string, string | undefined>;
};

export default async function ReativacaoPage({ searchParams }: Props) {
  const usuario = await requirePagePermission("marketing.visualizar");
  const params = (await searchParams) ?? {};
  const podeGerenciar = canAccess(usuario, "marketing.gerenciar");
  const [dados, candidatos] = await Promise.all([
    carregarReativacao(lerFiltros(params)),
    podeGerenciar ? listarSemInteresseQueSumiram().catch(() => []) : Promise.resolve([]),
  ]);

  return (
    <div className="min-w-0 space-y-4">
      <CorrigirSemInteresse candidatos={candidatos} />
      <ReativacaoClient dados={dados} podeGerenciar={podeGerenciar} />
    </div>
  );
}
