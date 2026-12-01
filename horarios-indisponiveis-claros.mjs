#!/usr/bin/env node
/*
 * // horarios-indisponiveis-claros.mjs — Agendar pelo CRM (funil): a lista "Também indisponíveis" agora
 * // mostra até que horas a sessão iria ("09:30–14:30 · bate com Rosana Alves 14:00 às 17:00") e avisa
 * // quando a duração está muito longa. Sem mudança no banco.
 *
 * Pode rodar mais de uma vez; se algum trecho nao for encontrado, NADA e
 * gravado.
 *
 * Uso: node horarios-indisponiveis-claros.mjs
 */
import fs from "node:fs";
import path from "node:path";

const DATA = {"novosArquivos":{},"arquivos":[{"arquivo":"app/(app)/marketing/components/MarketingClient.tsx","obrigatorio":true,"patches":[{"nome":"ajuste 1","antes":"  const ocupados = horarios.filter((item) => !item.disponivel).slice(0, 8);","depois":"  const ocupados = horarios.filter((item) => !item.disponivel).slice(0, 8);\n  // Duracao em texto (\"5h\", \"1h30\") e o horario em que o atendimento terminaria.\n  const minutosAtendimento = Number(duracao) || 30;\n  const duracaoTexto =\n    minutosAtendimento >= 60\n      ? `${Math.floor(minutosAtendimento / 60)}h${minutosAtendimento % 60 ? String(minutosAtendimento % 60).padStart(2, \"0\") : \"\"}`\n      : `${minutosAtendimento} min`;\n  const terminaria = (hora: string) => {\n    const [h, m] = hora.split(\":\").map(Number);\n    const total = h * 60 + m + minutosAtendimento;\n    return `${String(Math.floor(total / 60) % 24).padStart(2, \"0\")}:${String(total % 60).padStart(2, \"0\")}`;\n  };"},{"nome":"ajuste 2","antes":"                <p className=\"mt-0.5 text-xs text-slate-500\">\n                  Horários ocupados, bloqueados ou reservados pelo intervalo padrão de 30 min.\n                </p>","depois":"                <p className=\"mt-0.5 text-xs leading-5 text-slate-500\">\n                  Com {duracaoTexto} de atendimento, começar nestes horários faria a sessão terminar em cima\n                  de outro compromisso (ou sem o intervalo de 30 min). Ao lado: até que horas iria e com o\n                  que bateria.\n                </p>\n                {minutosAtendimento >= 180 ? (\n                  <p className=\"mt-1 text-xs font-semibold text-amber-700\">\n                    A duração está em {duracaoTexto}. Se estiver errada, corrija no campo &quot;Duração&quot; e\n                    os horários livres mudam na hora.\n                  </p>\n                ) : null}"},{"nome":"ajuste 3","antes":"                  <span className=\"font-bold\">{item.hora}</span>\n                  <span className={item.tipo === \"intervalo\" ? \"text-amber-500\" : \"text-slate-400\"}>·</span>\n                  <span>{item.motivo || \"indisponível\"}</span>","depois":"                  <span className=\"font-bold\">\n                    {item.hora}–{terminaria(item.hora)}\n                  </span>\n                  <span className={item.tipo === \"intervalo\" ? \"text-amber-500\" : \"text-slate-400\"}>·</span>\n                  <span>\n                    {item.tipo === \"intervalo\"\n                      ? item.motivo || \"sem o intervalo de 30 min\"\n                      : `bate com ${item.motivo || \"outro compromisso\"}`}\n                  </span>"}]}]};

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
