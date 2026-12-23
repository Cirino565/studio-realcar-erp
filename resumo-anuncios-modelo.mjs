#!/usr/bin/env node
/*
 * resumo-anuncios-modelo.mjs
 *
 * O resumo de segunda encaixa no modelo resumo_anuncios_semana do WhatsApp:
 * "Resumo semanal dos anuncios do Studio Realcar: de 14/12 a 20/12: ...".
 * (antes o comeco ficava repetido).
 *
 * So esta mudanca (a alerta-anuncios.mjs precisa ja estar aplicada).
 *
 * Pode rodar mais de uma vez. Se algum arquivo estiver diferente do esperado,
 * NADA e gravado.
 *
 * Uso: node resumo-anuncios-modelo.mjs
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const DATA = {"novos": [], "alterados": [{"arquivo": "lib/resumo-anuncios.ts", "aceitos": ["5dd431a096cd6b3855045d853c49834b09b8e05136d1ea29c6eafdef54d10ac6"], "novo": "import { prisma } from \"@/lib/prisma\";\nimport { agoraSaoPaulo, inicioDia } from \"@/lib/aniversario-automatico\";\nimport { formatarReais, resumoDaSemana, type LinhaDaSemana } from \"@/lib/alerta-anuncios\";\nimport { enviarPush } from \"@/lib/push\";\nimport {\n  enviarModeloTextoLongo,\n  enviarTextoWhatsapp,\n  telefoneInternacional,\n  templateDoResumoAnuncios,\n} from \"@/lib/whatsapp-api\";\n\n/*\n * Toda segunda a partir das 9h: resumo da semana passada de cada campanha\n * ativa no WhatsApp do dono (gasto, clientes, quanto custou cada uma e se esta\n * OK ou precisa pausar). Uma vez por segunda. Vai pelo modelo aprovado; se o\n * modelo ainda nao estiver aprovado, tenta texto normal; se nada sair, vira\n * aviso no celular (push) para ninguem ficar sem o resumo.\n */\n\nexport const HORA_RESUMO_ANUNCIOS = 9;\nconst TIPO_EVENTO = \"resumo-anuncios\";\n\n/** WhatsApp do dono: o de Configuracoes; senao o telefone do usuario administrador. */\nexport async function whatsappDoDono(): Promise<{ telefone: string | null; deOnde: \"configuracoes\" | \"usuario\" | null; nomeUsuario?: string }> {\n  const linhas = await prisma\n    .$queryRaw<Array<{ numero: string | null }>>`SELECT \"whatsappDonoAlertas\" AS \"numero\" FROM \"ConfiguracaoClinica\" ORDER BY \"id\" ASC LIMIT 1`\n    .catch(() => [] as Array<{ numero: string | null }>);\n  const configurado = (linhas[0]?.numero || \"\").trim();\n  if (configurado && telefoneInternacional(configurado)) return { telefone: configurado, deOnde: \"configuracoes\" };\n\n  const dono = await telefoneDoAdministrador();\n  return dono ? { telefone: dono.telefone, deOnde: \"usuario\", nomeUsuario: dono.nome } : { telefone: null, deOnde: null };\n}\n\n/** Telefone do primeiro usuario administrador ativo (o dono). */\nexport async function telefoneDoAdministrador(): Promise<{ nome: string; telefone: string } | null> {\n  const admins = await prisma.usuario.findMany({\n    where: {\n      status: \"Ativo\",\n      telefone: { not: null },\n      OR: [{ tipo: { equals: \"admin\", mode: \"insensitive\" } }, { perfil: { is: { nivel: { gte: 5 } } } }],\n    },\n    select: { nome: true, telefone: true },\n    orderBy: { id: \"asc\" },\n  });\n  const dono = admins.find((usuario) => telefoneInternacional(usuario.telefone));\n  return dono?.telefone ? { nome: dono.nome, telefone: dono.telefone } : null;\n}\n\nfunction diaCurto(dia: string) {\n  return `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;\n}\n\nfunction situacaoEmTexto(linha: LinhaDaSemana) {\n  const vermelho = linha.alertas.find((alerta) => alerta.nivel === \"vermelho\");\n  if (vermelho) return `🔴 Precisa pausar: ${vermelho.titulo.toLowerCase()}`;\n  const amarelo = linha.alertas.find((alerta) => alerta.nivel === \"amarelo\");\n  if (amarelo) return `🟡 Atenção: ${amarelo.titulo.toLowerCase()}`;\n  if (linha.situacao === \"sem-gasto\") return \"sem gasto\";\n  return \"✅ OK\";\n}\n\nfunction linhaDaCampanha(linha: LinhaDaSemana) {\n  const clientes = `${linha.clientes} cliente${linha.clientes === 1 ? \"\" : \"s\"}`;\n  const cada = linha.custoPorCliente === null ? \"\" : `, ${formatarReais(linha.custoPorCliente)} cada`;\n  const google = linha.googleIncompleto ? \" (gasto do Google pode estar incompleto)\" : \"\";\n  return `${linha.nome}: gastou ${formatarReais(linha.gasto)}, ${clientes}${cada}. ${situacaoEmTexto(linha)}${google}`;\n}\n\nexport function montarResumoAnuncios(de: string, ate: string, linhas: LinhaDaSemana[]) {\n  const titulo = `Resumo dos anúncios de ${diaCurto(de)} a ${diaCurto(ate)}`;\n  if (linhas.length === 0) {\n    return { titulo, texto: `📊 ${titulo}\\n\\nNenhuma campanha ativa.`, umaLinha: \"Nenhuma campanha ativa.\" };\n  }\n  const itens = linhas.map(linhaDaCampanha);\n  return {\n    titulo,\n    texto: `📊 *${titulo}*\\n\\n${itens.map((item) => `• ${item}`).join(\"\\n\\n\")}\\n\\n(OK ou pausar olha os últimos 14 dias.)`,\n    umaLinha: itens.join(\" | \"),\n  };\n}\n\nexport async function enviarResumoSemanalAnuncios(agora: Date = new Date()) {\n  const { hojeISO, hora } = agoraSaoPaulo(agora);\n  const diaDaSemana = new Date(`${hojeISO}T12:00:00Z`).getUTCDay();\n  if (diaDaSemana !== 1) return { enviado: false, motivo: \"não é segunda\" };\n  if (hora < HORA_RESUMO_ANUNCIOS || hora >= 21) return { enviado: false, motivo: \"fora do horário\" };\n\n  const jaEnviou = await prisma.whatsappEvento.count({\n    where: { tipo: TIPO_EVENTO, createdAt: { gte: inicioDia(hojeISO) } },\n  });\n  if (jaEnviou > 0) return { enviado: false, motivo: \"já enviado hoje\" };\n  // Marca antes de mandar: duas rodadas juntas nunca mandam duas vezes.\n  const evento = await prisma.whatsappEvento.create({\n    data: { tipo: TIPO_EVENTO, acao: \"preparando\", bruto: \"{}\" },\n  });\n\n  const { de, ate, linhas } = await resumoDaSemana(agora);\n  const resumo = montarResumoAnuncios(de, ate, linhas);\n  const dono = await whatsappDoDono();\n\n  let como = \"push\";\n  let erro = dono.telefone ? \"\" : \"sem WhatsApp do dono cadastrado\";\n  if (dono.telefone) {\n    const modelo = await enviarModeloTextoLongo({\n      template: templateDoResumoAnuncios(),\n      telefone: dono.telefone,\n      // O modelo ja diz \"Resumo semanal dos anuncios do Studio Realcar: {{1}}. ...\"\n      texto: `de ${diaCurto(de)} a ${diaCurto(ate)}: ${resumo.umaLinha.replace(/[.\\s]+$/, \"\")}`,\n    });\n    if (modelo.ok) como = \"modelo\";\n    else {\n      const numero = telefoneInternacional(dono.telefone) || dono.telefone;\n      const texto = await enviarTextoWhatsapp(numero, resumo.texto);\n      if (texto.ok) como = \"texto\";\n      else erro = `${modelo.erro} / ${texto.erro}`;\n    }\n  }\n  if (como === \"push\") {\n    await enviarPush({\n      titulo: resumo.titulo,\n      corpo: resumo.umaLinha.slice(0, 300),\n      url: \"/painel-dono\",\n      tag: TIPO_EVENTO,\n    }).catch(() => undefined);\n  }\n  await prisma.whatsappEvento\n    .update({\n      where: { id: evento.id },\n      data: {\n        telefone: dono.telefone,\n        acao: como === \"push\" ? `push (WhatsApp não saiu: ${erro})` : `enviado por ${como}`,\n      },\n    })\n    .catch(() => undefined);\n  return { enviado: como !== \"push\", motivo: como === \"push\" ? erro : como };\n}\n"}], "remover": [], "binarios": []};

const raiz = process.cwd();
const aGravar = [];
let erros = 0;

const sha = (texto) => crypto.createHash("sha256").update(texto, "utf8").digest("hex");
const ler = (caminho) => {
  const bruto = fs.readFileSync(caminho, "utf8");
  return { texto: bruto.replace(/\r\n/g, "\n"), crlf: bruto.includes("\r\n") };
};

if (!fs.existsSync(path.join(raiz, "package.json")) || !fs.existsSync(path.join(raiz, "prisma"))) {
  console.log("[erro] Rode este comando dentro da pasta do projeto do CRM.");
  console.log("\nNada foi gravado: 1 problema(s). Me mande esta tela.");
  process.exit(1);
}

for (const arq of DATA.novos) {
  const caminho = path.join(raiz, ...arq.arquivo.split("/"));
  if (!fs.existsSync(caminho)) {
    aGravar.push({ caminho, conteudo: arq.novo, pasta: true });
    console.log("[ok] criar " + arq.arquivo);
    continue;
  }
  const atual = ler(caminho);
  if (atual.texto === arq.novo) {
    console.log("[pulou] " + arq.arquivo + " - ja existe igual");
  } else if (arq.aceitos.includes(sha(atual.texto))) {
    aGravar.push({ caminho, conteudo: atual.crlf ? arq.novo.replace(/\n/g, "\r\n") : arq.novo });
    console.log("[ok] atualizar " + arq.arquivo);
  } else {
    console.log("[erro] " + arq.arquivo + " ja existe com outro conteudo");
    erros++;
  }
}

for (const arq of DATA.alterados) {
  const caminho = path.join(raiz, ...arq.arquivo.split("/"));
  if (!fs.existsSync(caminho)) {
    console.log("[erro] arquivo nao encontrado: " + arq.arquivo);
    erros++;
    continue;
  }
  const atual = ler(caminho);
  if (atual.texto === arq.novo) {
    console.log("[pulou] " + arq.arquivo + " - ja atualizado");
  } else if (arq.aceitos.includes(sha(atual.texto))) {
    aGravar.push({ caminho, conteudo: atual.crlf ? arq.novo.replace(/\n/g, "\r\n") : arq.novo });
    console.log("[ok] atualizar " + arq.arquivo);
  } else {
    console.log("[erro] " + arq.arquivo + " esta diferente da versao que eu analisei (mexeram nele depois?)");
    erros++;
  }
}

const aApagar = [];
for (const arq of DATA.remover || []) {
  const caminho = path.join(raiz, ...arq.arquivo.split("/"));
  if (!fs.existsSync(caminho)) {
    console.log("[pulou] " + arq.arquivo + " - ja foi apagado");
  } else if (arq.aceitos.includes(sha(ler(caminho).texto))) {
    aApagar.push(caminho);
    console.log("[ok] apagar " + arq.arquivo + " (nao e mais usado)");
  } else {
    console.log("[erro] " + arq.arquivo + " esta diferente da versao que eu analisei (mexeram nele depois?)");
    erros++;
  }
}

for (const arq of DATA.binarios || []) {
  const caminho = path.join(raiz, ...arq.arquivo.split("/"));
  if (fs.existsSync(caminho)) {
    const atual = crypto.createHash("sha256").update(fs.readFileSync(caminho)).digest("hex");
    if (atual === arq.sha) console.log("[pulou] " + arq.arquivo + " - ja existe igual");
    else if ((arq.aceitos || []).includes(atual)) {
      aGravar.push({ caminho, conteudo: Buffer.from(arq.base64, "base64") });
      console.log("[ok] atualizar " + arq.arquivo);
    } else { console.log("[erro] " + arq.arquivo + " ja existe com outro conteudo"); erros++; }
    continue;
  }
  aGravar.push({ caminho, conteudo: Buffer.from(arq.base64, "base64"), pasta: true });
  console.log("[ok] criar " + arq.arquivo);
}

if (erros > 0) {
  console.log("\nNada foi gravado: " + erros + " problema(s). Me mande esta tela.");
  process.exit(1);
}
for (const g of aGravar) {
  if (g.pasta) fs.mkdirSync(path.dirname(g.caminho), { recursive: true });
  fs.writeFileSync(g.caminho, g.conteudo, "utf8");
}
for (const caminho of aApagar) fs.unlinkSync(caminho);
console.log("\nConcluido.");
