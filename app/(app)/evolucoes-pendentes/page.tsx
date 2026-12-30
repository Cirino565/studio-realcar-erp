import { redirect } from "next/navigation";

// As evoluções pendentes agora ficam junto na tela "Em aberto".
// Este endereço antigo continua funcionando e leva direto para lá.
export default function EvolucoesPendentesPage() {
  redirect("/atendimentos-abertos#evolucoes");
}
