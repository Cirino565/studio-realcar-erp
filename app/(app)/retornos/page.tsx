import { requirePagePermission } from "@/lib/auth";
import { listarRetornos } from "@/lib/retornos";
import { saudadesPorDia } from "@/lib/saudade-automatica";
import { modoSaudade } from "@/lib/whatsapp-api";

import RetornosClient from "./components/RetornosClient";

export default async function RetornosPage() {
  await requirePagePermission("clientes.visualizar");

  // Lista unica de clientes para chamar de volta: prazo de retorno de cada
  // procedimento + quem esta ha mais de 60 dias sem visita. Ja respeita a
  // trava de 15 dias entre mensagens (retorno, aniversario, promocao).
  const { itens, pausados } = await listarRetornos();

  // "Saudade de voce" automatico pelo WhatsApp oficial (ligado no Railway).
  const modo = modoSaudade();
  const envioOficial = modo === "desligado" ? null : { modo, porDia: saudadesPorDia() };

  return (
    <RetornosClient itens={itens} pausados={pausados} semConfiguracao={false} envioOficial={envioOficial} />
  );
}
