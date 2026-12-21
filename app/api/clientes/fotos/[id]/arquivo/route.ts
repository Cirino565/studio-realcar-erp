import { NextResponse } from "next/server";

import { canAccess, getCurrentUser } from "@/lib/auth";
import { ArquivoNaoEncontradoNoDrive, downloadDriveFile } from "@/lib/google-drive";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string }> | { id: string };
};

export async function GET(request: Request, context: RouteContext) {
  const usuario = await getCurrentUser();

  if (!usuario) {
    return NextResponse.json({ erro: "Não autenticado." }, { status: 401 });
  }

  if (!canAccess(usuario, "clientes.clinico")) {
    return NextResponse.json({ erro: "Acesso negado." }, { status: 403 });
  }

  const { id } = await context.params;
  const fotoId = Number(id);

  if (!Number.isInteger(fotoId) || fotoId <= 0) {
    return NextResponse.json({ erro: "Foto inválida." }, { status: 400 });
  }

  const foto = await prisma.clienteFoto.findFirst({
    where: {
      id: fotoId,
      excluidaEm: null,
      armazenamento: "GOOGLE_DRIVE",
      driveFileId: { not: null },
    },
    select: {
      driveFileId: true,
      mimeType: true,
      nomeArquivo: true,
    },
  });

  if (!foto?.driveFileId) {
    return NextResponse.json({ erro: "Foto não encontrada." }, { status: 404 });
  }

  try {
    const driveResponse = await downloadDriveFile(foto.driveFileId);
    const headers = new Headers();
    headers.set("Content-Type", foto.mimeType || "application/octet-stream");
    // A foto de um registro nunca muda: o celular guarda e nao baixa de novo
    // toda vez que abre o prontuario (privado = so no aparelho de quem abriu).
    headers.set("Cache-Control", "private, max-age=604800, immutable");
    headers.set("X-Content-Type-Options", "nosniff");
    // Com ?download=1 o navegador salva o arquivo em vez de so exibir.
    // Sem o parametro, segue funcionando exatamente como antes.
    const querBaixar =
      new URL(request.url).searchParams.get("download") === "1";

    headers.set(
      "Content-Disposition",
      `${querBaixar ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(
        foto.nomeArquivo || "foto-clinica",
      )}`,
    );

    return new Response(driveResponse.body, {
      status: 200,
      headers,
    });
  } catch (error) {
    if (error instanceof ArquivoNaoEncontradoNoDrive) {
      return NextResponse.json({ erro: error.message }, { status: 404 });
    }
    const mensagem = error instanceof Error ? error.message : "Falha ao abrir a foto.";
    console.error("[fotos] falha ao abrir foto", fotoId, mensagem);
    return NextResponse.json({ erro: mensagem }, { status: 502 });
  }
}
