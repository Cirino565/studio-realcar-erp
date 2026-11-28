#!/usr/bin/env node
/*
 * // quem-marcou-agendamento.mjs — Agenda: o agendamento guarda quem marcou. Nos detalhes aparece
 * // "Marcado por Vivian em 27/11/2026, 15:40". Os antigos mostram só a data e hora em que foram marcados.
 * // Inclui migração do banco (roda sozinha no Railway).
 *
 * Pode rodar mais de uma vez; se algum trecho nao for encontrado, NADA e
 * gravado.
 *
 * Uso: node quem-marcou-agendamento.mjs
 */
import fs from "node:fs";
import path from "node:path";

const DATA = {"novosArquivos":{"prisma/migrations/20261128130000_agendamento_criado_por/migration.sql":"-- Quem marcou o agendamento (nome do usuario). Os antigos ficam vazios.\nALTER TABLE \"Agendamento\" ADD COLUMN IF NOT EXISTS \"criadoPor\" TEXT;\n"},"arquivos":[{"arquivo":"prisma/schema.prisma","obrigatorio":true,"patches":[{"nome":"ajuste 1","antes":"  preReserva           String?\n  createdAt","depois":"  preReserva           String?\n  // Quem marcou (nome do usuario logado). Vazio nos agendamentos antigos.\n  criadoPor            String?\n  createdAt"}]},{"arquivo":"actions/agendamento.actions.ts","obrigatorio":true,"patches":[{"nome":"ajuste 1","antes":"        agendamentoOrigemId,\n        preReserva: dados.preReserva ? \"PENDENTE\" : null,","depois":"        agendamentoOrigemId,\n        preReserva: dados.preReserva ? \"PENDENTE\" : null,\n        criadoPor: usuarioAtual.nome || usuarioAtual.email || null,"},{"nome":"ajuste 2","antes":"          valor: adicional.valor,\n          status: \"Atendido\",\n          naturezaAtendimento: \"PROCEDIMENTO\",","depois":"          valor: adicional.valor,\n          status: \"Atendido\",\n          naturezaAtendimento: \"PROCEDIMENTO\",\n          criadoPor: usuarioAtual.nome || usuarioAtual.email || null,"}]},{"arquivo":"actions/marketing.actions.ts","obrigatorio":true,"patches":[{"nome":"ajuste 1","antes":"export async function agendarAvaliacaoLead(dados: AgendarAvaliacaoLeadInput) {\n  await requirePermission(\"marketing.gerenciar\");\n  await requirePermission(\"agenda.gerenciar\");","depois":"export async function agendarAvaliacaoLead(dados: AgendarAvaliacaoLeadInput) {\n  await requirePermission(\"marketing.gerenciar\");\n  const usuarioAgenda = await requirePermission(\"agenda.gerenciar\");"},{"nome":"ajuste 2","antes":"      : await tx.agendamento.create({\n          data: {\n            ...dadosAgendamento,\n            sinalPago: Boolean(dados.sinalPago),\n          },\n        });","depois":"      : await tx.agendamento.create({\n          data: {\n            ...dadosAgendamento,\n            sinalPago: Boolean(dados.sinalPago),\n            criadoPor: usuarioAgenda.nome || usuarioAgenda.email || null,\n          },\n        });"}]},{"arquivo":"app/(app)/agenda/components/AppointmentDetailsModal.tsx","obrigatorio":true,"patches":[{"nome":"ajuste 1","antes":"  createdAt?: string;\n  updatedAt?: string;\n  cliente: ClienteAtendimentoDetalhes;","depois":"  createdAt?: string;\n  updatedAt?: string;\n  /** Quem marcou (vazio nos agendamentos antigos). */\n  criadoPor?: string | null;\n  cliente: ClienteAtendimentoDetalhes;"},{"nome":"ajuste 2","antes":"                <div className=\"min-w-0\">\n                  <p className=\"truncate text-sm font-bold text-slate-900\">{currentAppointment.profissional?.nome || \"Não definida\"}</p>\n                  <p className=\"truncate text-xs text-slate-500\">{currentAppointment.profissional?.area || \"Área não informada\"}</p>\n                </div>\n              </div>\n            </section>","depois":"                <div className=\"min-w-0\">\n                  <p className=\"truncate text-sm font-bold text-slate-900\">{currentAppointment.profissional?.nome || \"Não definida\"}</p>\n                  <p className=\"truncate text-xs text-slate-500\">{currentAppointment.profissional?.area || \"Área não informada\"}</p>\n                </div>\n              </div>\n              {currentAppointment.createdAt ? (\n                <p className=\"mt-3 border-t border-slate-100 pt-2 text-[11px] text-slate-500\">\n                  Marcado{currentAppointment.criadoPor ? (\n                    <>\n                      {\" \"}por <strong className=\"text-slate-700\">{currentAppointment.criadoPor}</strong>\n                    </>\n                  ) : null}{\" \"}\n                  em{\" \"}\n                  {new Date(currentAppointment.createdAt).toLocaleString(\"pt-BR\", {\n                    timeZone: \"America/Sao_Paulo\",\n                    day: \"2-digit\",\n                    month: \"2-digit\",\n                    year: \"numeric\",\n                    hour: \"2-digit\",\n                    minute: \"2-digit\",\n                  })}\n                </p>\n              ) : null}\n            </section>"}]}]};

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
