#!/usr/bin/env node
/*
 * // whatsapp-teste-a-qualquer-hora.mjs — No modo TESTE a confirmação automática pode sair a qualquer hora
 * // (vai só para o celular de teste). Clientes de verdade continuam só entre 10h e 20h.
 * // Também mostra no registro do Railway o resultado do teste. Sem mudança no banco.
 *
 * Pode rodar mais de uma vez; se algum trecho nao for encontrado, NADA e
 * gravado.
 *
 * Uso: node whatsapp-teste-a-qualquer-hora.mjs
 */
import fs from "node:fs";
import path from "node:path";

const DATA = {"novosArquivos":{},"arquivos":[{"arquivo":"lib/confirmacao-automatica.ts","obrigatorio":true,"patches":[{"nome":"ajuste 1","antes":"  // So em horario comercial (nada de mensagem de madrugada).\n  if (hora < horaEnvioConfirmacao() || hora >= 20) return { enviados: 0, motivo: \"fora do horário\" };","depois":"  // So em horario comercial (nada de mensagem de madrugada).\n  // No modo teste vai so para o celular do dono, entao pode a qualquer hora.\n  if (modo !== \"teste\" && (hora < horaEnvioConfirmacao() || hora >= 20)) return { enviados: 0, motivo: \"fora do horário\" };"},{"nome":"ajuste 2","antes":"    take: modo === \"teste\" ? 1 : LIMITE_POR_RODADA,\n  });\n","depois":"    take: modo === \"teste\" ? 1 : LIMITE_POR_RODADA,\n  });\n\n  if (modo === \"teste\" && agendamentos.length === 0) {\n    console.log(\"[whatsapp] teste: nenhum agendamento 'Agendado' para o próximo dia de atendimento\");\n  }\n"},{"nome":"ajuste 3","antes":"          acao: resultado.ok ? `enviado (${resultado.template})` : `erro: ${resultado.erro}`,\n          bruto: \"{}\",\n        },\n      });\n      if (resultado.ok) enviados += 1;","depois":"          acao: resultado.ok ? `enviado (${resultado.template})` : `erro: ${resultado.erro}`,\n          bruto: \"{}\",\n        },\n      });\n      console.log(`[whatsapp] teste: ${resultado.ok ? `enviado (${resultado.template})` : `erro: ${resultado.erro}`}`);\n      if (resultado.ok) enviados += 1;"}]}]};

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
