#!/usr/bin/env node
/*
 * // avisos-desmarcou-e-horario.mjs — O celular da equipe também avisa quando um horário é DESMARCADO,
 * // EXCLUÍDO ou MUDA de dia/hora (menos para quem fez a mudança). Só para hoje em diante. Sem mudança no banco.
 *
 * Pode rodar mais de uma vez; se algum trecho nao for encontrado, NADA e
 * gravado.
 *
 * Uso: node avisos-desmarcou-e-horario.mjs
 */
import fs from "node:fs";
import path from "node:path";

const DATA = {"novosArquivos":{},"arquivos":[{"arquivo":"lib/aviso-agendamento.ts","obrigatorio":true,"patches":[{"nome":"ajuste 1","antes":"    console.error(\"[aviso-agendamento] nao foi possivel avisar\", erro);\n  }\n}\n","depois":"    console.error(\"[aviso-agendamento] nao foi possivel avisar\", erro);\n  }\n}\n\n/**\n * Avisa no celular da equipe (menos de quem mexeu) quando um horario e\n * desmarcado, excluido ou muda de dia/hora. So para hoje em diante: mexer em\n * horario que ja passou nao gera aviso. Nunca atrapalha a agenda.\n */\nexport async function avisarMudancaAgendamento(dados: {\n  tipo: \"desmarcou\" | \"excluido\" | \"horario\";\n  agendamentoId: number;\n  clienteNome: string;\n  procedimento: string;\n  dataAntiga: Date;\n  dataNova?: Date | null;\n  usuarioEmail?: string | null;\n  usuarioNome?: string | null;\n}) {\n  try {\n    const inicioHoje = new Date(`${new Date().toLocaleDateString(\"sv-SE\", { timeZone: FUSO })}T00:00:00-03:00`);\n    const relevante =\n      dados.dataAntiga >= inicioHoje || (dados.dataNova ? dados.dataNova >= inicioHoje : false);\n    if (!relevante) return;\n\n    const quando = (data: Date) =>\n      `${data.toLocaleDateString(\"pt-BR\", { timeZone: FUSO, weekday: \"short\", day: \"2-digit\", month: \"2-digit\" })} às ${data.toLocaleTimeString(\"pt-BR\", { timeZone: FUSO, hour: \"2-digit\", minute: \"2-digit\" })}`;\n    const quem = dados.usuarioNome ? `por ${dados.usuarioNome}` : null;\n\n    const titulo =\n      dados.tipo === \"horario\"\n        ? \"Horário alterado\"\n        : dados.tipo === \"excluido\"\n          ? \"Agendamento excluído\"\n          : \"Agendamento desmarcado\";\n    const linhas =\n      dados.tipo === \"horario\" && dados.dataNova\n        ? [\n            dados.clienteNome,\n            `De ${quando(dados.dataAntiga)}`,\n            `para ${quando(dados.dataNova)}`,\n            dados.procedimento,\n            quem ? `alterado ${quem}` : null,\n          ]\n        : [\n            `${dados.clienteNome} · ${quando(dados.dataAntiga)}`,\n            dados.procedimento,\n            quem ? `${dados.tipo === \"excluido\" ? \"excluído\" : \"desmarcado\"} ${quem}` : null,\n          ];\n\n    const dataDaTela = dados.tipo === \"horario\" && dados.dataNova ? dados.dataNova : dados.dataAntiga;\n    await enviarPush(\n      {\n        titulo,\n        corpo: linhas.filter(Boolean).join(\"\\n\"),\n        url: `/agenda?data=${dataDaTela.toLocaleDateString(\"sv-SE\", { timeZone: FUSO })}`,\n        tag: `mudanca-${dados.agendamentoId}`,\n      },\n      { excetoEmail: dados.usuarioEmail },\n    );\n  } catch (erro) {\n    console.error(\"[aviso-agendamento] nao foi possivel avisar a mudanca\", erro);\n  }\n}\n"}]},{"arquivo":"actions/agendamento.actions.ts","obrigatorio":true,"patches":[{"nome":"ajuste 1","antes":"import { avisarNovoAgendamento } from \"@/lib/aviso-agendamento\";","depois":"import { avisarMudancaAgendamento, avisarNovoAgendamento } from \"@/lib/aviso-agendamento\";"},{"nome":"ajuste 2","antes":"}: NovoAgendamento & { id: number }): Promise<ResultadoSalvarAgenda> {\n  await requirePermission(\"agenda.gerenciar\");\n","depois":"}: NovoAgendamento & { id: number }): Promise<ResultadoSalvarAgenda> {\n  const usuarioAtual = await requirePermission(\"agenda.gerenciar\");\n  let avisoMudanca: Parameters<typeof avisarMudancaAgendamento>[0] | null = null;\n"},{"nome":"ajuste 3","antes":"      select: {\n        id: true,\n        data: true,\n        status: true,\n        profissionalId: true,\n      },\n    });\n\n    // Tirou a marca de pre-reserva na edicao: a cliente confirmou.","depois":"      select: {\n        id: true,\n        data: true,\n        status: true,\n        profissionalId: true,\n        procedimento: true,\n        cliente: { select: { nome: true } },\n      },\n    });\n\n    // Aviso no celular da equipe: desmarcou pela edicao ou mudou o horario.\n    {\n      const saiuAgora =\n        tipoSaidaDoAgendamento(agendamentoAtualizado.status) === \"cancelado\" &&\n        !tipoSaidaDoAgendamento(agendamentoAnterior.status);\n      const ativo =\n        !tipoSaidaDoAgendamento(agendamentoAtualizado.status) &&\n        ![\"atendido\", \"em atendimento\"].includes(normalizarStatusAgendaOperacional(agendamentoAtualizado.status));\n      const mudouHorario = agendamentoAnterior.data.getTime() !== agendamentoAtualizado.data.getTime();\n      if (saiuAgora || (ativo && mudouHorario)) {\n        avisoMudanca = {\n          tipo: saiuAgora ? \"desmarcou\" : \"horario\",\n          agendamentoId: id,\n          clienteNome: agendamentoAtualizado.cliente.nome,\n          procedimento: agendamentoAtualizado.procedimento,\n          dataAntiga: agendamentoAnterior.data,\n          dataNova: saiuAgora ? null : agendamentoAtualizado.data,\n          usuarioEmail: usuarioAtual.email,\n          usuarioNome: usuarioAtual.nome,\n        };\n      }\n    }\n\n    // Tirou a marca de pre-reserva na edicao: a cliente confirmou."},{"nome":"ajuste 4","antes":"  revalidatePath(\"/financeiro\");\n  revalidatePath(\"/\");\n\n  return { ok: true };\n}\n\nexport async function excluirAgendamento(id: number) {\n  await requirePermission(\"agenda.gerenciar\");\n\n  await prisma.$transaction(async (tx) => {\n    const agendamento = await tx.agendamento.findUnique({\n      where: { id },\n      select: {\n        id: true,\n        data: true,\n","depois":"  revalidatePath(\"/financeiro\");\n  revalidatePath(\"/\");\n\n  if (avisoMudanca) void avisarMudancaAgendamento(avisoMudanca);\n\n  return { ok: true };\n}\n\nexport async function excluirAgendamento(id: number) {\n  const usuarioAtual = await requirePermission(\"agenda.gerenciar\");\n  let avisoExclusao: Parameters<typeof avisarMudancaAgendamento>[0] | null = null;\n\n  await prisma.$transaction(async (tx) => {\n    const agendamento = await tx.agendamento.findUnique({\n      where: { id },\n      select: {\n        id: true,\n        data: true,\n        status: true,\n        procedimento: true,\n        cliente: { select: { nome: true } },\n"},{"nome":"ajuste 5","antes":"    await tx.agendamento.delete({\n      where: { id },\n    });\n  });\n","depois":"    await tx.agendamento.delete({\n      where: { id },\n    });\n\n    // Excluiu um horario que ainda estava valendo: avisa a equipe.\n    if (\n      !tipoSaidaDoAgendamento(agendamento.status) &&\n      ![\"atendido\", \"em atendimento\"].includes(normalizarStatusAgendaOperacional(agendamento.status))\n    ) {\n      avisoExclusao = {\n        tipo: \"excluido\",\n        agendamentoId: id,\n        clienteNome: agendamento.cliente.nome,\n        procedimento: agendamento.procedimento,\n        dataAntiga: agendamento.data,\n        usuarioEmail: usuarioAtual.email,\n        usuarioNome: usuarioAtual.nome,\n      };\n    }\n  });\n\n  if (avisoExclusao) void avisarMudancaAgendamento(avisoExclusao);\n"}]},{"arquivo":"actions/remarcacao.actions.ts","obrigatorio":true,"patches":[{"nome":"ajuste 1","antes":"import { requirePermission } from \"@/lib/auth\";\n","depois":"import { requirePermission } from \"@/lib/auth\";\nimport { avisarMudancaAgendamento } from \"@/lib/aviso-agendamento\";\n"},{"nome":"ajuste 2","antes":"  revalidar();\n\n  // Faltou: devolve a mensagem pronta para abrir no WhatsApp da cliente.","depois":"  revalidar();\n\n  // Desmarcou: avisa no celular da equipe (menos de quem desmarcou).\n  if (dados.tipo === \"CANCELOU\" && resultado.cliente) {\n    void avisarMudancaAgendamento({\n      tipo: \"desmarcou\",\n      agendamentoId: id,\n      clienteNome: resultado.cliente.nome,\n      procedimento: resultado.procedimento,\n      dataAntiga: resultado.data,\n      usuarioEmail: usuario.email,\n      usuarioNome: usuario.nome,\n    });\n  }\n\n  // Faltou: devolve a mensagem pronta para abrir no WhatsApp da cliente."}]}]};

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
