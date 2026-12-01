import { NextResponse } from "next/server";

import {
  assinaturaTelnyxValida,
  processarEventoWhatsapp,
  registrarAvisoNaoAssinado,
} from "@/lib/resposta-whatsapp";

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
  const assinatura = req.headers.get("telnyx-signature-ed25519");
  const timestamp = req.headers.get("telnyx-timestamp");
  // Log do que chegou (para conferir o formato no primeiro teste).
  console.log(
    `[whatsapp-webhook] chegou aviso (assinatura: ${assinatura ? "sim" : "não"}, meta: ${
      req.headers.get("x-hub-signature-256") ? "sim" : "não"
    }): ${corpo.slice(0, 1500)}`,
  );

  const valido = assinaturaTelnyxValida(corpo, assinatura, timestamp);
  if (!valido) {
    // Fica guardado para conferencia, mas nao confirma nada.
    await registrarAvisoNaoAssinado(corpo, assinatura ? "assinatura inválida" : "sem assinatura da Telnyx");
    console.warn("[whatsapp-webhook] aviso recusado: assinatura da Telnyx ausente ou inválida");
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
