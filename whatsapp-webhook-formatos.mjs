#!/usr/bin/env node
/*
 * // whatsapp-webhook-formatos.mjs — O aviso do WhatsApp passa a ser entendido nos dois formatos
 * // (Telnyx e Meta/WABA, qualquer tipo de evento) e TODO aviso que chega vai para o log do Railway
 * // ("[whatsapp-webhook] chegou aviso ..."), mesmo sem assinatura. Sem mudança no banco.
 *
 * Pode rodar mais de uma vez; se algum trecho nao for encontrado, NADA e
 * gravado.
 *
 * Uso: node whatsapp-webhook-formatos.mjs
 */
import fs from "node:fs";
import path from "node:path";

const DATA = {"novosArquivos":{},"arquivos":[{"arquivo":"lib/resposta-whatsapp.ts","obrigatorio":true,"patches":[{"nome":"ajuste 1","antes":"type Evento = {\n  data?: {\n    event_type?: string;\n    id?: string;\n    payload?: {\n      id?: string;\n      direction?: string;\n      from?: { phone_number?: string };\n    };\n  };\n};\n","depois":"type MensagemMeta = { id?: string; from?: string };\ntype Evento = {\n  event_type?: string;\n  data?: {\n    event_type?: string;\n    id?: string;\n    payload?: {\n      id?: string;\n      direction?: string;\n      from?: { phone_number?: string } | string;\n      messages?: MensagemMeta[];\n    };\n  };\n  // Formato da Meta (webhook da conta do WhatsApp): entry[].changes[].value.messages[]\n  entry?: { changes?: { field?: string; value?: { messages?: MensagemMeta[]; statuses?: unknown[] } }[] }[];\n};\n\n/**\n * Le o aviso nos dois formatos possiveis: o da Telnyx (data.payload) e o da\n * Meta repassado pela conta do WhatsApp (entry/changes/value/messages).\n */\nfunction lerEvento(evento: Evento) {\n  const payload = evento.data?.payload;\n  const mensagemMeta =\n    evento.entry?.flatMap((item) => item.changes ?? []).flatMap((mudanca) => mudanca.value?.messages ?? [])[0] ??\n    payload?.messages?.[0];\n  const tipo =\n    texto(evento.data?.event_type) ||\n    texto(evento.event_type) ||\n    (evento.entry ? (mensagemMeta ? \"meta.message.received\" : \"meta.status\") : \"desconhecido\");\n  const deTelnyx = typeof payload?.from === \"string\" ? payload.from : texto(payload?.from?.phone_number);\n  const telefone = deTelnyx || texto(mensagemMeta?.from) || null;\n  const mensagemId = texto(mensagemMeta?.id) || texto(payload?.id) || texto(evento.data?.id) || null;\n  // Mensagem recebida da cliente (nao status de entrega nem envio nosso).\n  const recebida =\n    payload?.direction !== \"outbound\" && (Boolean(mensagemMeta) || /received|inbound/i.test(tipo));\n  return { tipo, telefone, mensagemId, recebida };\n}\n"},{"nome":"ajuste 2","antes":"  const tipo = texto(evento.data?.event_type) || \"desconhecido\";\n  const payload = evento.data?.payload;\n  const mensagemId = texto(payload?.id) || texto(evento.data?.id) || null;\n  const telefone = texto(payload?.from?.phone_number) || null;\n","depois":"  const { tipo, telefone, mensagemId, recebida } = lerEvento(evento);\n"},{"nome":"ajuste 3","antes":"  if (tipo === \"message.received\" && payload?.direction !== \"outbound\") {","depois":"  if (recebida) {"},{"nome":"ajuste 4","antes":"/** Assinatura da Telnyx (Ed25519 sobre \"timestamp|corpo\"). */","depois":"/** Guarda um aviso que nao passou na assinatura (so para conferir; nada e feito). */\nexport async function registrarAvisoNaoAssinado(corpo: string, motivo: string) {\n  await prisma.whatsappEvento\n    .create({ data: { tipo: \"nao-assinado\", acao: `ignorado: ${motivo}`, bruto: corpo.slice(0, 20000) } })\n    .catch(() => undefined);\n}\n\n/** Assinatura da Telnyx (Ed25519 sobre \"timestamp|corpo\"). */"}]},{"arquivo":"app/api/whatsapp/webhook/route.ts","obrigatorio":true,"patches":[{"nome":"ajuste 1","antes":"import { assinaturaTelnyxValida, processarEventoWhatsapp } from \"@/lib/resposta-whatsapp\";","depois":"import {\n  assinaturaTelnyxValida,\n  processarEventoWhatsapp,\n  registrarAvisoNaoAssinado,\n} from \"@/lib/resposta-whatsapp\";"},{"nome":"ajuste 2","antes":"  const corpo = await req.text();\n  const valido = assinaturaTelnyxValida(\n    corpo,\n    req.headers.get(\"telnyx-signature-ed25519\"),\n    req.headers.get(\"telnyx-timestamp\"),\n  );\n  if (!valido) {\n    return NextResponse.json({ ok: false }, { status: 401 });\n  }\n","depois":"  const corpo = await req.text();\n  const assinatura = req.headers.get(\"telnyx-signature-ed25519\");\n  const timestamp = req.headers.get(\"telnyx-timestamp\");\n  // Log do que chegou (para conferir o formato no primeiro teste).\n  console.log(\n    `[whatsapp-webhook] chegou aviso (assinatura: ${assinatura ? \"sim\" : \"não\"}, meta: ${\n      req.headers.get(\"x-hub-signature-256\") ? \"sim\" : \"não\"\n    }): ${corpo.slice(0, 1500)}`,\n  );\n\n  const valido = assinaturaTelnyxValida(corpo, assinatura, timestamp);\n  if (!valido) {\n    // Fica guardado para conferencia, mas nao confirma nada.\n    await registrarAvisoNaoAssinado(corpo, assinatura ? \"assinatura inválida\" : \"sem assinatura da Telnyx\");\n    console.warn(\"[whatsapp-webhook] aviso recusado: assinatura da Telnyx ausente ou inválida\");\n    return NextResponse.json({ ok: false }, { status: 401 });\n  }\n"}]}]};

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
