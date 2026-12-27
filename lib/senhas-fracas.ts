import bcrypt from "bcryptjs";

import { prisma } from "@/lib/prisma";

/*
 * Aviso de seguranca: usuario ativo com senha padrao/fraca (as senhas de
 * exemplo do projeto sao publicas). Confere no maximo a cada 6 horas.
 */

const SENHAS_FRACAS = ["12345678", "123456", "senha123", "admin123"];
const GUARDA_MS = 6 * 60 * 60 * 1000;

declare global {
  var __senhasFracas: { ate: number; nomes: string[] } | undefined;
}

let conferindo = false;

/**
 * Nomes dos usuarios com senha fraca. Nunca deixa a tela esperar: quando
 * precisa conferir de novo, confere por tras e mostra o resultado na proxima
 * abertura.
 */
export function usuariosComSenhaFraca(): string[] {
  const guardado = globalThis.__senhasFracas;
  if ((!guardado || guardado.ate <= Date.now()) && !conferindo) {
    conferindo = true;
    void conferir()
      .catch((erro) => console.error("[seguranca] conferir senhas", erro))
      .finally(() => {
        conferindo = false;
      });
  }
  return guardado?.nomes ?? [];
}

async function conferir() {
  const usuarios = await prisma.usuario.findMany({
    where: { status: "Ativo" },
    select: { nome: true, email: true, senha: true },
    take: 50,
  });
  const nomes: string[] = [];
  for (const usuario of usuarios) {
    for (const senha of SENHAS_FRACAS) {
      if (await bcrypt.compare(senha, usuario.senha).catch(() => false)) {
        nomes.push(usuario.nome || usuario.email);
        break;
      }
    }
  }
  globalThis.__senhasFracas = { ate: Date.now() + GUARDA_MS, nomes };
}

/** Senha trocada: confere de novo na proxima vez. */
export function esquecerSenhasFracas() {
  globalThis.__senhasFracas = undefined;
}
