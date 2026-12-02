#!/usr/bin/env node
/*
 * // whatsapp-modelos-premium.mjs — Prepara a troca para os modelos novos da confirmação (com título e rodapé).
 * // Os nomes dos modelos aprovados entram pelo Railway (WHATSAPP_TEMPLATE_CONFIRMACAO e WHATSAPP_TEMPLATE_DEPILACAO);
 * // sem essas variáveis continua usando os modelos atuais. A data vai sem o ano ("quarta-feira, 02/12"). Sem mudança no banco.
 *
 * Pode rodar mais de uma vez; se algum trecho nao for encontrado, NADA e
 * gravado.
 *
 * Uso: node whatsapp-modelos-premium.mjs
 */
import fs from "node:fs";
import path from "node:path";

const DATA = {"novosArquivos":{},"arquivos":[{"arquivo":"lib/whatsapp-api.ts","obrigatorio":true,"patches":[{"nome":"ajuste 1","antes":"export function templateDaConfirmacao(procedimento: string) {\n  return procedimentoEhDepilacao(procedimento) ? TEMPLATE_CONFIRMACAO_DEPILACAO : TEMPLATE_CONFIRMACAO;","depois":"// Modelos novos (depois de aprovados pela Meta) entram pelo Railway, sem mexer no codigo:\n//   WHATSAPP_TEMPLATE_CONFIRMACAO / WHATSAPP_TEMPLATE_DEPILACAO\nexport function templateDaConfirmacao(procedimento: string) {\n  const novoGeral = (process.env.WHATSAPP_TEMPLATE_CONFIRMACAO || \"\").trim();\n  const novoDepilacao = (process.env.WHATSAPP_TEMPLATE_DEPILACAO || \"\").trim();\n  return procedimentoEhDepilacao(procedimento)\n    ? novoDepilacao || TEMPLATE_CONFIRMACAO_DEPILACAO\n    : novoGeral || TEMPLATE_CONFIRMACAO;"}]},{"arquivo":"lib/confirmacao-automatica.ts","obrigatorio":true,"patches":[{"nome":"ajuste 1","antes":"        weekday: \"long\",\n        day: \"2-digit\",\n        month: \"2-digit\",\n        year: \"numeric\",\n        timeZone: FUSO,\n      }).format(agendamento.data),","depois":"        weekday: \"long\",\n        day: \"2-digit\",\n        month: \"2-digit\",\n        timeZone: FUSO,\n      }).format(agendamento.data),"}]}]};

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
