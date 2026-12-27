"use server";

import bcrypt from "bcryptjs";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { getDefaultPathForUser } from "@/lib/auth";
import { isMobileUserAgent } from "@/lib/device";
import {
  createSessionToken,
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SECONDS,
} from "@/lib/session";

export type LoginState = {
  erro?: string;
};

function normalizarIdentificador(valor: FormDataEntryValue | null) {
  return typeof valor === "string" ? valor.trim() : "";
}

function normalizarSenha(valor: FormDataEntryValue | null) {
  return typeof valor === "string" ? valor : "";
}

// Protecao contra quem tenta adivinhar senha: 5 erros seguidos para o mesmo
// usuario (ou do mesmo aparelho/rede) travam novas tentativas por 15 minutos.
const MAX_ERROS = 5;
const TRAVA_MS = 15 * 60 * 1000;
declare global {
  var __errosLogin: Map<string, { erros: number; ate: number }> | undefined;
}
function errosLogin() {
  globalThis.__errosLogin ??= new Map();
  return globalThis.__errosLogin;
}
function travado(chaves: string[]) {
  const agora = Date.now();
  return chaves.some((chave) => {
    const item = errosLogin().get(chave);
    return Boolean(item && item.erros >= MAX_ERROS && item.ate > agora);
  });
}
function anotarErro(chaves: string[]) {
  const agora = Date.now();
  const mapa = errosLogin();
  for (const chave of chaves) {
    const atual = mapa.get(chave);
    const valido = atual && atual.ate > agora ? atual : { erros: 0, ate: 0 };
    mapa.set(chave, { erros: valido.erros + 1, ate: agora + TRAVA_MS });
  }
  if (mapa.size > 5000) {
    for (const [chave, item] of mapa) if (item.ate <= agora) mapa.delete(chave);
  }
}
function limparErros(chaves: string[]) {
  for (const chave of chaves) errosLogin().delete(chave);
}
const ERRO_LOGIN = "Usuário ou senha inválidos.";

export async function login(_state: LoginState, formData: FormData) {
  const identificador = normalizarIdentificador(formData.get("usuario"));
  const senha = normalizarSenha(formData.get("senha"));

  if (!identificador || !senha) {
    return {
      erro: "Informe usuário e senha para acessar.",
    };
  }

  const cabecalhos = await headers();
  const ip = (cabecalhos.get("x-forwarded-for") || "").split(",")[0].trim() || "sem-ip";
  const chavesTrava = [`u:${identificador.toLowerCase()}`, `ip:${ip}`];
  if (travado(chavesTrava)) {
    return {
      erro: "Muitas tentativas erradas. Espere 15 minutos e tente de novo.",
    };
  }

  // O login principal passa a ser pelo nome do usuário, sem diferenciar
  // maiúsculas e minúsculas. O e-mail continua aceito como fallback de
  // segurança, preservando os acessos existentes sem alterar o banco.
  const usuariosEncontrados = await prisma.usuario.findMany({
    where: {
      OR: [
        { nome: { equals: identificador, mode: "insensitive" } },
        { email: identificador.toLowerCase() },
      ],
    },
    include: {
      perfil: {
        include: {
          permissoes: {
            include: {
              permissao: true,
            },
          },
        },
      },
    },
    take: 2,
  });

  if (usuariosEncontrados.length > 1) {
    return {
      erro: "Existe mais de um usuário com esse nome. Procure o administrador para ajustar os cadastros.",
    };
  }

  const user = usuariosEncontrados[0];

  // Mesma mensagem para usuario inexistente, inativo ou senha errada: quem
  // tenta adivinhar nao descobre quais usuarios existem.
  const senhaValida = user ? await bcrypt.compare(senha, user.senha) : false;

  if (!user || user.status !== "Ativo" || !senhaValida) {
    anotarErro(chavesTrava);
    return {
      erro: ERRO_LOGIN,
    };
  }
  limparErros(chavesTrava);

  const token = await createSessionToken({
    uid: user.id,
    email: user.email,
    nome: user.nome,
    tipo: user.tipo,
  });

  const cookieStore = await cookies();

  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });

  await prisma.usuario.update({
    where: { id: user.id },
    data: {
      ultimoAcesso: new Date(),
    },
  });

  const userAgent = cabecalhos.get("user-agent");
  const isMobile = isMobileUserAgent(userAgent);
  const isProfessional = user.cargo?.trim().toLowerCase() === "profissional";

  if (isMobile && isProfessional) {
    redirect("/agenda");
  }

  redirect(getDefaultPathForUser(user));
}

export async function logout() {
  const cookieStore = await cookies();

  cookieStore.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: 0,
    expires: new Date(0),
  });

  redirect("/login");
}