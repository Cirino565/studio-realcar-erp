#!/usr/bin/env node
/*
 * // whatsapp-perfil-telnyx.mjs — Envio do WhatsApp passa a informar o "perfil de mensagens" da Telnyx
 * // (variável TELNYX_MESSAGING_PROFILE_ID no Railway), exigido para número que não é da Telnyx.
 * // No modo teste, um envio com erro não conta: o sistema tenta de novo a cada 15 minutos. Sem mudança no banco.
 *
 * Pode rodar mais de uma vez; se algum trecho nao for encontrado, NADA e
 * gravado.
 *
 * Uso: node whatsapp-perfil-telnyx.mjs
 */
import fs from "node:fs";
import path from "node:path";

const DATA = {"novosArquivos":{},"arquivos":[{"arquivo":"lib/whatsapp-api.ts","obrigatorio":true,"patches":[{"nome":"ajuste 1","antes":"//   WHATSAPP_CONFIRMACAO_HORA hora a partir da qual envia (padrao 10)\n","depois":"//   WHATSAPP_CONFIRMACAO_HORA hora a partir da qual envia (padrao 10)\n//   TELNYX_MESSAGING_PROFILE_ID  perfil de mensagens da Telnyx (obrigatorio\n//                             quando o numero do WhatsApp nao e da Telnyx)\n"},{"nome":"ajuste 2","antes":"  const corpo = {\n    from: de,\n    to: para,\n","depois":"  const perfil = (process.env.TELNYX_MESSAGING_PROFILE_ID || \"\").trim();\n  const corpo = {\n    from: de,\n    to: para,\n    ...(perfil ? { messaging_profile_id: perfil } : {}),\n"}]},{"arquivo":"lib/confirmacao-automatica.ts","obrigatorio":true,"patches":[{"nome":"ajuste 1","antes":"      where: { tipo: \"teste-enviado\", createdAt: { gte: inicioDia(hojeISO) } },","depois":"      // Teste que deu erro nao conta: tenta de novo na proxima rodada.\n      where: { tipo: \"teste-enviado\", acao: { startsWith: \"enviado\" }, createdAt: { gte: inicioDia(hojeISO) } },"}]}]};

const raiz = process.cwd();
const aGravar = [];
let erros = 0;
let avisos = 0;

for (const [relativo, conteudo] of Object.entries(DATA.novosArquivos)) {
  const caminho = path.join(raiz, ...relativo.split("/"));
  const existente = fs.existsSync(caminho) ? fs.readFileSync(caminho, "utf8").replace(/\r\n/g, "\n") : null;
  if (existente === conteudo) {
    console.log("[pulou] " + relativo + " - ja existe igual");
  } else {
    aGravar.push({ caminho, conteudo, pasta: true });
    console.log((existente === null ? "[ok] criar " : "[ok] atualizar ") + relativo);
  }
}

for (const arq of DATA.arquivos) {
  const caminho = path.join(raiz, ...arq.arquivo.split("/"));
  if (!fs.existsSync(caminho)) {
    if (arq.obrigatorio) { console.log("[erro] arquivo nao encontrado: " + arq.arquivo + ". Rode na pasta do projeto."); erros++; }
    else { console.log("[aviso] arquivo nao encontrado, mantido: " + arq.arquivo); avisos++; }
    continue;
  }
  const bruto = fs.readFileSync(caminho, "utf8");
  const crlf = bruto.includes("\r\n");
  let texto = bruto.replace(/\r\n/g, "\n");
  let mudou = false;

  for (const p of arq.patches) {
    const ocorrencias = texto.split(p.antes).length - 1;
    if (p.modo === "remover") {
      // trecho a ser tirado: se ainda existe, tira; se nao existe, ja foi feito
      if (ocorrencias === 1) {
        texto = texto.replace(p.antes, () => p.depois);
        mudou = true;
        console.log("[ok] " + p.nome + " (" + arq.arquivo + ")");
      } else if (ocorrencias === 0) {
        console.log("[pulou] " + p.nome + " (" + arq.arquivo + ") - ja feito ou trecho diferente");
      } else {
        console.log("[aviso] " + p.nome + " (" + arq.arquivo + ") - aparece mais de uma vez, mantido");
        avisos++;
      }
      continue;
    }
    if (texto.includes(p.depois)) {
      console.log("[pulou] " + p.nome + " (" + arq.arquivo + ") - ja aplicado");
    } else if (ocorrencias === 1) {
      texto = texto.replace(p.antes, () => p.depois);
      mudou = true;
      console.log("[ok] " + p.nome + " (" + arq.arquivo + ")");
    } else {
      console.log("[erro] " + p.nome + " (" + arq.arquivo + ") - trecho nao encontrado");
      erros++;
    }
  }
  if (mudou) aGravar.push({ caminho, conteudo: crlf ? texto.replace(/\n/g, "\r\n") : texto });
}

if (erros > 0) {
  console.log("\nNada foi gravado: " + erros + " problema(s). Me mande esta tela.");
  process.exit(1);
}
for (const g of aGravar) {
  if (g.pasta) fs.mkdirSync(path.dirname(g.caminho), { recursive: true });
  fs.writeFileSync(g.caminho, g.conteudo, "utf8");
}
if (avisos > 0) console.log("\n" + avisos + " aviso(s): trechos opcionais que ficaram como estavam (nada quebra).");
console.log("\nConcluido.");
