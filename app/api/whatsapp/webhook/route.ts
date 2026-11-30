import { NextResponse } from "next/server";

import { assinaturaTelnyxValida, processarEventoWhatsapp } from "@/lib/resposta-whatsapp";

// Avisos da Telnyx (respostas das clientes no WhatsApp). Sem login: a
// seguranca e a assinatura da Telnyx (TELNYX_PUBLIC_KEY no Railway).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!process.env.TELNYX_PUBLIC_KEY) {
    return NextResponse.json({ ok: false, erro: "não configurado" }, { status: 503 });
  }

  // O corpo BRUTO e o que foi assinado: le antes de qualquer conversao.
  const corpo = await req.text();
  const valido = assinaturaTelnyxValida(
    corpo,
    req.headers.get("telnyx-signature-ed25519"),
    req.headers.get("telnyx-timestamp"),
  );
  if (!valido) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  try {
    const resultado = await processarEventoWhatsapp(corpo);
    console.log(`[whatsapp-webhook] ${resultado.acao}`);
  } catch (erro) {
    console.error("[whatsapp-webhook] erro ao processar", erro);
  }
  // Sempre 200 rapido: a Telnyx nao fica reenviando.
  return NextResponse.json({ ok: true });
}
