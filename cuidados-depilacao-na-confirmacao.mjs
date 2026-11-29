#!/usr/bin/env node
/*
 * // cuidados-depilacao-na-confirmacao.mjs — Confirmação (e lembrete) de depilação já vai com os
 * // "Cuidados pré-depilação a laser". No "Confirmar amanhã" aparece o aviso no cartão. Sem mudança no banco.
 *
 * Pode rodar mais de uma vez; se algum trecho nao for encontrado, NADA e
 * gravado.
 *
 * Uso: node cuidados-depilacao-na-confirmacao.mjs
 */
import fs from "node:fs";
import path from "node:path";

const DATA = {"novosArquivos":{},"arquivos":[{"arquivo":"lib/whatsapp.ts","obrigatorio":true,"patches":[{"nome":"ajuste 1","antes":"export function buildWhatsAppMessage({","depois":"// Cuidados antes da depilacao a laser: vao junto da confirmacao/lembrete\n// sempre que o procedimento for de depilacao (ninguem precisa lembrar).\nconst CUIDADOS_PRE_DEPILACAO = [\n  \"*CUIDADOS PRÉ-DEPILAÇÃO A LASER*\",\n  \"\",\n  \"• Evite exposição solar e bronzeamento antes da sessão.\",\n  \"• Não utilize cera, pinça ou outros métodos que arranquem os pelos pela raiz.\",\n  \"• Raspe os pelos com lâmina, preferencialmente 24 horas antes.\",\n  \"• Compareça com a pele limpa, sem cremes, óleos ou desodorantes na região.\",\n  \"• Evite esfoliações e produtos irritantes nos dias anteriores.\",\n  \"• Informe sobre medicamentos em uso, alterações na pele ou procedimentos recentes.\",\n  \"• Não realize a sessão se a pele estiver queimada, irritada ou lesionada sem avaliação profissional.\",\n  \"\",\n  \"Em caso de dúvidas, entre em contato antes da sessão.\",\n].join(\"\\n\");\n\n/** O procedimento e de depilacao? (Depilação, depilacao, DEPILAÇÃO a laser...) */\nexport function procedimentoEhDepilacao(procedimento?: string | null) {\n  return (procedimento || \"\")\n    .normalize(\"NFD\")\n    .replace(/[\\u0300-\\u036f]/g, \"\")\n    .toLowerCase()\n    .includes(\"depila\");\n}\n\nexport function buildWhatsAppMessage({"},{"nome":"ajuste 2","antes":"    returnVisit: `Olá, ${firstName}! Tudo bem?\\n\\nPassando para lembrar que podemos programar seu retorno/manutenção do procedimento de ${procedure} no ${clinicName}.\\n\\nQuando quiser, me chama por aqui para vermos o melhor horário para você.`,\n  };\n\n  return templates[template];\n}","depois":"    returnVisit: `Olá, ${firstName}! Tudo bem?\\n\\nPassando para lembrar que podemos programar seu retorno/manutenção do procedimento de ${procedure} no ${clinicName}.\\n\\nQuando quiser, me chama por aqui para vermos o melhor horário para você.`,\n  };\n\n  if ((template === \"confirmation\" || template === \"reminder\") && procedimentoEhDepilacao(procedure)) {\n    return `${templates[template]}\\n\\n${CUIDADOS_PRE_DEPILACAO}`;\n  }\n  return templates[template];\n}"}]},{"arquivo":"app/(app)/page.tsx","obrigatorio":true,"patches":[{"nome":"ajuste 1","antes":"  buildWhatsAppMessage,\n  buildWhatsAppUrl,\n} from \"@/lib/whatsapp\";","depois":"  buildWhatsAppMessage,\n  buildWhatsAppUrl,\n  procedimentoEhDepilacao,\n} from \"@/lib/whatsapp\";"},{"nome":"ajuste 2","antes":"    profissional: agendamento.profissional?.nome || null,\n    whatsappUrl: buildWhatsAppUrl(\n      agendamento.cliente.whatsapp || agendamento.cliente.telefone,\n      buildWhatsAppMessage({\n        template: \"confirmation\",","depois":"    profissional: agendamento.profissional?.nome || null,\n    comCuidadosDepilacao: procedimentoEhDepilacao(formatarProcedimentoAgendamento(agendamento)),\n    whatsappUrl: buildWhatsAppUrl(\n      agendamento.cliente.whatsapp || agendamento.cliente.telefone,\n      buildWhatsAppMessage({\n        template: \"confirmation\","}]},{"arquivo":"components/dashboard/CentralDoDiaClient.tsx","obrigatorio":true,"patches":[{"nome":"ajuste 1","antes":"  profissional: string | null;\n  whatsappUrl: string;\n};\n\ntype Props = {\n  confirmacoes: ConfirmacaoItem[];","depois":"  profissional: string | null;\n  /** Depilacao: a mensagem ja leva os cuidados pre-depilacao. */\n  comCuidadosDepilacao?: boolean;\n  whatsappUrl: string;\n};\n\ntype Props = {\n  confirmacoes: ConfirmacaoItem[];"},{"nome":"ajuste 2","antes":"              <p className=\"mt-0.5 truncate text-sm text-slate-500\">\n                {item.procedimento}\n              </p>","depois":"              <p className=\"mt-0.5 truncate text-sm text-slate-500\">\n                {item.procedimento}\n              </p>\n              {item.comCuidadosDepilacao ? (\n                <p className=\"mt-1 text-[11px] font-semibold text-violet-700\">\n                  + cuidados pré-depilação na mensagem\n                </p>\n              ) : null}"}]}]};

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
