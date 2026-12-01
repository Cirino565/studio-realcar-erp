#!/usr/bin/env node
/*
 * // orcamento-ultimos-30-dias.mjs — Campanhas: o aviso de orçamento compara o gasto dos ÚLTIMOS 30 DIAS
 * // com o orçamento (não mais o total desde o início). Vermelho se passou, verde se está dentro.
 * // Vale nos cartões e na tabela, qualquer que seja o período escolhido. Sem mudança no banco.
 *
 * Pode rodar mais de uma vez; se algum trecho nao for encontrado, NADA e
 * gravado.
 *
 * Uso: node orcamento-ultimos-30-dias.mjs
 */
import fs from "node:fs";
import path from "node:path";

const DATA = {"novosArquivos":{},"arquivos":[{"arquivo":"app/(app)/marketing/components/MarketingClient.tsx","obrigatorio":true,"patches":[{"nome":"ajuste 1","antes":"  const visiveis = useMemo(\n    () => (situacao === \"Todas\" ? campanhas : campanhas.filter((campanha) => campanha.status === situacao)),","depois":"  // Orcamento: compara sempre o gasto dos ULTIMOS 30 DIAS (nao o total desde o\n  // inicio, que so cresce em campanha continua), qualquer que seja o filtro.\n  const gasto30Dias = useMemo(() => {\n    const trinta = periodoDoAtalho(\"30d\");\n    const { inicio, fim } = limitesDoPeriodo(trinta.de, trinta.ate);\n    return new Map(\n      campanhas.map((campanha) => [\n        campanha.id,\n        calcularMetricasPeriodo({ campanhaId: campanha.id, inicio, fim, movimentos, leads, clientes }).custoReal,\n      ]),\n    );\n  }, [campanhas, movimentos, leads, clientes]);\n\n  const visiveis = useMemo(\n    () => (situacao === \"Todas\" ? campanhas : campanhas.filter((campanha) => campanha.status === situacao)),"},{"nome":"ajuste 2","antes":"                m={metricasPeriodo.get(campanha.id) ?? METRICAS_PERIODO_VAZIAS}\n                podeGerenciar={podeGerenciar}","depois":"                m={metricasPeriodo.get(campanha.id) ?? METRICAS_PERIODO_VAZIAS}\n                gasto30={gasto30Dias.get(campanha.id) ?? 0}\n                podeGerenciar={podeGerenciar}"},{"nome":"ajuste 3","antes":"              const passouOrcamento = campanha.investimento > 0 && campanha.metricas.custoReal > campanha.investimento;\n              return (","depois":"              const gasto30 = gasto30Dias.get(campanha.id) ?? 0;\n              return ("},{"nome":"ajuste 4","antes":"                    {passouOrcamento ? <p className=\"mt-0.5 text-xs font-semibold text-amber-600 dark:text-amber-300\">Gasto total passou do orçamento</p> : null}\n                  </td>","depois":"                    <AvisoOrcamento orcamento={campanha.investimento} gasto30={gasto30} className=\"mt-0.5 text-xs\" />\n                  </td>"},{"nome":"ajuste 5","antes":"function CartaoCampanha({ campanha, m, podeGerenciar, disabled, onEditar, onVincularCliente, onLancarCusto, onVincularReceita, onVerReceita, funil, onVerPessoas, onExcluir }: {\n  funil?: { fecharam: number; agendados: number; conversa: number; perdidos: number };","depois":"/**\n * Orcamento x gasto dos ultimos 30 dias: vermelho se passou, verde se esta\n * dentro. Sem orcamento cadastrado, nao mostra nada.\n */\nfunction AvisoOrcamento({ orcamento, gasto30, className = \"\" }: { orcamento: number; gasto30: number; className?: string }) {\n  if (!(orcamento > 0)) return null;\n  const passou = gasto30 > orcamento;\n  return (\n    <p className={`font-semibold ${passou ? \"text-rose-600 dark:text-rose-300\" : \"text-emerald-600 dark:text-emerald-300\"} ${className}`}>\n      {passou\n        ? `Últimos 30 dias: gasto de ${formatarMoeda(gasto30)} passou do orçamento`\n        : `Últimos 30 dias: ${formatarMoeda(gasto30)} gastos, dentro do orçamento`}\n    </p>\n  );\n}\n\nfunction CartaoCampanha({ campanha, m, gasto30, podeGerenciar, disabled, onEditar, onVincularCliente, onLancarCusto, onVincularReceita, onVerReceita, funil, onVerPessoas, onExcluir }: {\n  /** Gasto dos ultimos 30 dias (base do aviso de orcamento). */\n  gasto30: number;\n  funil?: { fecharam: number; agendados: number; conversa: number; perdidos: number };"},{"nome":"ajuste 6","antes":"  const custoLead = custoPor(m.custoReal, m.leads);\n  const passouOrcamento = campanha.investimento > 0 && campanha.metricas.custoReal > campanha.investimento;\n  const escala = Math.max(m.receitaBruta, m.custoReal);","depois":"  const custoLead = custoPor(m.custoReal, m.leads);\n  const escala = Math.max(m.receitaBruta, m.custoReal);"},{"nome":"ajuste 7","antes":"          {passouOrcamento ? <p className=\"mt-0.5 font-semibold text-amber-600 dark:text-amber-300\">Gasto total passou do orçamento</p> : null}","depois":"          <AvisoOrcamento orcamento={campanha.investimento} gasto30={gasto30} className=\"mt-0.5\" />"}]}]};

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
