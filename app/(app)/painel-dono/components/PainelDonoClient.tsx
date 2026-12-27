"use client";

import { useEffect, useState } from "react";
import AvisoMetaAds from "./AvisoMetaAds";
import type { AvisoMeta } from "@/lib/gasto-meta-ads";
import { GRUPOS_ORIGEM, NOMES_ORIGEM } from "@/lib/taxa-retorno-nomes";
import type { RetornoProcedimento } from "@/lib/taxa-retorno";
import type { ResultadoSaudade, ResultadoTentativa } from "@/lib/resultado-saudade";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, ChevronDown, Clock3 } from "lucide-react";

import { formatarData, formatarMoeda } from "@/lib/format";
import type { Canal, Numero, PainelDono } from "@/lib/painel-dono";
import { resumirMes, type ComoEstaOMes } from "@/lib/painel-mes-resumo";
import type { FalhaWhatsapp } from "@/lib/falhas-whatsapp";

type Detalhe = {
  titulo: string;
  subtitulo?: string;
  numero: Numero;
  /** Lista de pessoas/atendimentos (conta quantos) em vez de somar valores. */
  contagem?: boolean;
};

type AbrirDetalhe = (detalhe: Detalhe) => void;

/* ------------------------------------------------------------- pecas */

function Valor({
  numero,
  titulo,
  subtitulo,
  contagem,
  abrir,
  className = "",
  texto,
}: {
  numero: Numero;
  titulo: string;
  subtitulo?: string;
  contagem?: boolean;
  abrir: AbrirDetalhe;
  className?: string;
  texto?: string;
}) {
  return (
    <button
      type="button"
      onClick={() => abrir({ titulo, subtitulo, numero, contagem })}
      title="Ver de onde veio"
      className={`text-left underline decoration-dotted decoration-1 underline-offset-4 hover:opacity-80 ${className}`}
    >
      {texto ?? (contagem ? String(numero.valor) : formatarMoeda(numero.valor))}
    </button>
  );
}

function Linha({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-t border-slate-100 py-1.5 text-sm first:border-t-0">
      <span className="min-w-0 text-slate-600">{rotulo}</span>
      <span className="shrink-0 font-semibold text-slate-900">{children}</span>
    </div>
  );
}

// Bloco recolhivel: fechado mostra so o titulo e uma linha de resumo; o
// detalhe abre ao tocar (sem carregar nada a mais).
function Bloco({
  titulo,
  descricao,
  resumo,
  aberto = false,
  children,
}: {
  titulo: string;
  descricao?: string;
  resumo?: string;
  aberto?: boolean;
  children: React.ReactNode;
}) {
  return (
    <details open={aberto} className="group rounded-3xl border border-slate-200 bg-white shadow-sm">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 sm:p-5 [&::-webkit-details-marker]:hidden">
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-slate-950">{titulo}</h2>
          {resumo ? <p className="mt-0.5 text-sm font-semibold text-slate-600">{resumo}</p> : null}
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-bold text-slate-600">
          <span className="group-open:hidden">Ver</span>
          <span className="hidden group-open:inline">Fechar</span>
          <ChevronDown className="size-4 transition group-open:rotate-180" />
        </span>
      </summary>
      <div className="border-t border-slate-100 px-4 pb-4 pt-3 sm:px-5 sm:pb-5">
        {descricao ? <p className="mb-3 text-xs text-slate-500">{descricao}</p> : null}
        {children}
      </div>
    </details>
  );
}

/* ------------------------------------------------------ como esta o mes */

function juntar(...numeros: Numero[]): Numero {
  return {
    valor: Math.round(numeros.reduce((soma, item) => soma + item.valor, 0) * 100) / 100,
    itens: numeros.flatMap((item) => item.itens),
  };
}

function ComoEstaOMesCard({ mes, abrir }: { mes: ComoEstaOMes; abrir: AbrirDetalhe }) {
  const r = resumirMes(mes);
  const contas = juntar(mes.contasPagas, mes.contasAPagar);
  const semContas = r.contasTotal <= 0;

  const tom =
    r.situacao === "coberto"
      ? "border-emerald-200 bg-emerald-50 text-emerald-900"
      : r.situacao === "agenda-cobre"
        ? "border-amber-200 bg-amber-50 text-amber-900"
        : "border-rose-200 bg-rose-50 text-rose-900";
  const Icone = r.situacao === "coberto" ? CheckCircle2 : r.situacao === "agenda-cobre" ? Clock3 : AlertTriangle;
  const nomeGarantido = mes.aReceber.valor > 0 ? "A agenda marcada e as vendas a receber" : "A agenda marcada";

  return (
    <section className="rounded-3xl border border-violet-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xl font-bold text-slate-950">Como está {mes.mesLabel.toLowerCase()}</h2>
        <span className="text-xs font-semibold text-slate-500">
          {mes.diasRestantes === 0 ? "Último dia do mês" : `Faltam ${mes.diasRestantes} ${mes.diasRestantes === 1 ? "dia" : "dias"} para acabar o mês`}
        </span>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Cartao tom="verde">
          <Rotulo>Já entrou</Rotulo>
          <Valor
            numero={mes.entrou}
            titulo={`Já entrou em ${mes.mesLabel.toLowerCase()}`}
            subtitulo="recebido de verdade (Pix, cartão, dinheiro, sinais)"
            abrir={abrir}
            className="mt-1 block text-3xl font-bold text-emerald-700"
          />
          <div className="mt-3">
            <Linha rotulo="Marcado na agenda até o fim do mês">
              <Valor
                numero={mes.agenda}
                titulo="Já marcado na agenda"
                subtitulo="horários até o fim do mês, sem o sinal já pago"
                abrir={abrir}
                className="text-emerald-700"
              />
            </Linha>
            {mes.aReceber.valor > 0 ? (
              <Linha rotulo="A receber (vendas pendentes)">
                <Valor numero={mes.aReceber} titulo="A receber" subtitulo="vendas lançadas como pendentes" abrir={abrir} />
              </Linha>
            ) : null}
          </div>
        </Cartao>

        <Cartao>
          <Rotulo>Contas do mês</Rotulo>
          <Valor
            numero={contas}
            titulo={`Contas de ${mes.mesLabel.toLowerCase()}`}
            subtitulo="pagas + que faltam pagar"
            abrir={abrir}
            className="mt-1 block text-3xl font-bold text-slate-900"
          />
          <div className="mt-3">
            <Linha rotulo="Já pagas">
              <Valor numero={mes.contasPagas} titulo="Contas já pagas" subtitulo="inclui anúncios e taxas da maquininha" abrir={abrir} />
            </Linha>
            <Linha rotulo="Faltam pagar">
              <Valor numero={mes.contasAPagar} titulo="Contas que faltam pagar" abrir={abrir} className="text-amber-700" />
            </Linha>
          </div>
          {mes.proximaConta ? (
            <p className={`mt-2 text-xs font-semibold ${mes.proximaConta.atrasada ? "text-rose-700" : "text-slate-500"}`}>
              {mes.proximaConta.atrasada ? "Atrasada" : "Próxima"}: {mes.proximaConta.titulo} · {formatarMoeda(mes.proximaConta.valor)} ·{" "}
              {mes.proximaConta.atrasada ? "venceu" : "vence"} {mes.proximaConta.vence}
              {mes.atrasadas > 1 ? ` (${mes.atrasadas} atrasadas)` : ""}
            </p>
          ) : null}
        </Cartao>
      </div>

      {semContas ? (
        <p className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">
          Nenhuma conta lançada para este mês ainda. Cadastre as contas fixas no Financeiro para ver quanto falta para cobrir o mês.
        </p>
      ) : (
        <>
          <div className="mt-4">
            <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
              <div className="h-full bg-emerald-500" style={{ width: `${r.barra.entrou * 100}%` }} />
              <div
                className="h-full bg-emerald-200"
                style={{
                  width: `${r.barra.agenda * 100}%`,
                  backgroundImage:
                    "repeating-linear-gradient(45deg, rgba(255,255,255,.55) 0 4px, transparent 4px 8px)",
                }}
              />
            </div>
            <p className="mt-1.5 text-[11px] text-slate-500">
              Verde: contas já cobertas pelo que entrou · listrado: o que a agenda marcada ainda cobre
            </p>
          </div>

          <div className={`mt-3 flex items-start gap-2.5 rounded-2xl border p-3 text-sm font-semibold ${tom}`}>
            <Icone className="mt-0.5 size-5 shrink-0" />
            <p className="leading-5">
              {r.situacao === "coberto" ? (
                <>
                  As contas do mês já estão cobertas. Sobraram {formatarMoeda(r.sobraAgora)} até agora
                  {r.garantido > 0 ? `; com a agenda marcada, pode chegar a ${formatarMoeda(r.sobraComAgenda)}` : ""}.
                </>
              ) : r.situacao === "agenda-cobre" ? (
                <>
                  Faltam {formatarMoeda(r.falta)} para cobrir as contas do mês. {nomeGarantido} (
                  {formatarMoeda(r.garantido)}) já cobre isso, se todas vierem. Pode sobrar {formatarMoeda(r.sobraComAgenda)}.
                </>
              ) : (
                <>
                  Faltam {formatarMoeda(r.falta)} para cobrir as contas do mês.
                  {r.garantido > 0 ? ` ${nomeGarantido} já cobre ${formatarMoeda(r.garantido)}.` : ""} Ainda precisa
                  entrar {formatarMoeda(r.faltaDepoisDaAgenda)}
                  {r.clientes > 0 && mes.mediaAtendimento
                    ? `: umas ${r.clientes} ${r.clientes === 1 ? "cliente" : "clientes"} (média de ${formatarMoeda(mes.mediaAtendimento)} por atendimento)`
                    : ""}
                  .
                </>
              )}
            </p>
          </div>
        </>
      )}
    </section>
  );
}

function Cartao({ children, tom = "neutro" }: { children: React.ReactNode; tom?: "verde" | "vermelho" | "neutro" }) {
  const cores =
    tom === "verde"
      ? "border-emerald-200 bg-emerald-50/60"
      : tom === "vermelho"
        ? "border-rose-200 bg-rose-50/60"
        : "border-slate-200 bg-slate-50/60";
  return <div className={`min-w-0 rounded-2xl border p-4 ${cores}`}>{children}</div>;
}

function Rotulo({ children }: { children: React.ReactNode }) {
  return <p className="text-xs font-bold uppercase tracking-[0.12em] text-slate-500">{children}</p>;
}

/* ------------------------------------------------------------- detalhe */

function DetalheModal({ detalhe, onClose }: { detalhe: Detalhe; onClose: () => void }) {
  useEffect(() => {
    const fechar = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", fechar);
    return () => window.removeEventListener("keydown", fechar);
  }, [onClose]);

  const { numero } = detalhe;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center p-0 backdrop-blur-sm sm:items-center sm:p-4"
      style={{ backgroundColor: "rgba(2, 6, 23, 0.55)" }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={detalhe.titulo}
        onClick={(event) => event.stopPropagation()}
        className="max-h-[88vh] w-full overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-5 text-slate-900 shadow-2xl sm:max-w-2xl sm:rounded-3xl"
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h3 className="text-lg font-bold">{detalhe.titulo}</h3>
            <p className="mt-0.5 text-sm text-slate-500">
              {detalhe.contagem
                ? `${numero.valor} no período`
                : `${formatarMoeda(numero.valor)} em ${numero.itens.length} ${numero.itens.length === 1 ? "lançamento" : "lançamentos"}`}
              {detalhe.subtitulo ? ` · ${detalhe.subtitulo}` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-xl border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Fechar
          </button>
        </div>

        {numero.itens.length === 0 ? (
          <p className="rounded-2xl border border-slate-200 bg-slate-50 p-6 text-center text-sm text-slate-500">Nada neste período.</p>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200">
            {numero.itens.map((item) => (
              <li key={item.id} className="flex items-start justify-between gap-3 px-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-sm font-semibold">
                    {item.href ? (
                      <Link href={item.href} className="hover:text-violet-700 hover:underline">
                        {item.titulo}
                      </Link>
                    ) : (
                      item.titulo
                    )}
                    {item.data ? <span className="ml-2 text-xs font-normal text-slate-500">{formatarData(item.data)}</span> : null}
                  </p>
                  {item.detalhe ? <p className="mt-0.5 truncate text-xs text-slate-500" title={item.detalhe}>{item.detalhe}</p> : null}
                </div>
                {item.valor !== null ? (
                  <span className="shrink-0 text-sm font-semibold text-slate-900">{formatarMoeda(item.valor)}</span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------- tela */

const NOMES_CANAL: Record<Canal | "total", string> = {
  google: "Google",
  instagram: "Instagram",
  outros: "Outros",
  total: "Total",
};

// Aviso: mensagens automaticas do WhatsApp que nao sairam hoje.
function FalhasWhatsappAviso({ falhas }: { falhas: FalhaWhatsapp[] }) {
  if (falhas.length === 0) return null;
  return (
    <section className="rounded-3xl border border-rose-200 bg-rose-50 p-4 sm:p-5">
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 size-5 shrink-0 text-rose-700" />
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-bold text-rose-900">
            {falhas.length === 1
              ? "1 mensagem automática não saiu hoje"
              : `${falhas.length} mensagens automáticas não saíram hoje`}
          </h2>
          <ul className="mt-2 divide-y divide-rose-100 rounded-2xl border border-rose-100 bg-white">
            {falhas.map((falha) => (
              <li key={falha.chave} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-3 py-2 text-sm">
                <span className="min-w-0 font-semibold text-slate-900">
                  {falha.clienteId ? (
                    <Link href={`/clientes/${falha.clienteId}`} className="hover:text-violet-700 hover:underline">
                      {falha.nome}
                    </Link>
                  ) : (
                    falha.nome
                  )}
                  <span className="ml-1.5 text-xs font-normal text-slate-500">· {falha.tipo}</span>
                </span>
                <span className="text-xs font-semibold text-rose-700">{falha.erro}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[11px] leading-4 text-rose-800">
            Corrija o telefone na ficha da cliente ou mande à mão pelo Painel. O aviso some quando a mensagem sair.
          </p>
        </div>
      </div>
    </section>
  );
}

export default function PainelDonoClient({
  dados,
  mes,
  falhasWhatsapp = [],
  avisoMeta = null,
  taxaRetorno = [],
  resultadoSaudade = null,
}: {
  dados: PainelDono;
  mes?: ComoEstaOMes | null;
  falhasWhatsapp?: FalhaWhatsapp[];
  avisoMeta?: AvisoMeta | null;
  taxaRetorno?: RetornoProcedimento[];
  resultadoSaudade?: ResultadoSaudade | null;
}) {
  const [detalhe, setDetalhe] = useState<Detalhe | null>(null);
  const abrir: AbrirDetalhe = setDetalhe;
  const { entrou, saiu, clientes, anuncios } = dados;
  const positivo = dados.sobrou >= 0;
  const sobraFinalPositiva = dados.sobraDepoisDePagar >= 0;

  const canais: Array<Canal | "total"> = ["google", "instagram"];
  if (anuncios.gasto.outros.valor > 0 || anuncios.entrou.outros > 0 || anuncios.clientes.outros > 0) {
    canais.push("outros");
  }
  canais.push("total");

  return (
    <div className="space-y-5">
      <FalhasWhatsappAviso falhas={falhasWhatsapp} />
      <AvisoMetaAds aviso={avisoMeta} />

      {mes ? <ComoEstaOMesCard mes={mes} abrir={abrir} /> : null}

      {/* ---------------------------------------------- Bloco 1 */}
      <Bloco
        titulo={`Resumo · ${dados.periodo.label}`}
        descricao="Dinheiro que de fato entrou e saiu (pago) nas datas escolhidas."
        resumo={`Entrou ${formatarMoeda(entrou.total.valor)} · Saiu ${formatarMoeda(saiu.total.valor)} · Sobrou ${formatarMoeda(dados.sobrou)}`}
        aberto={dados.periodo.chave !== "mes"}
      >
        <div className="grid gap-3 lg:grid-cols-3">
          <Cartao>
            <Rotulo>Quanto entrou</Rotulo>
            <Valor numero={entrou.total} titulo="Quanto entrou" abrir={abrir} className="mt-1 block text-3xl font-bold text-emerald-700" />
            <div className="mt-3">
              <Linha rotulo="Serviços">
                <Valor numero={entrou.servicos} titulo="Entrou · serviços" abrir={abrir} />
              </Linha>
              <Linha rotulo="Produtos">
                <Valor numero={entrou.produtos} titulo="Entrou · produtos" abrir={abrir} />
              </Linha>
              <Linha rotulo="Outros">
                <Valor
                  numero={entrou.outros}
                  titulo="Entrou · outros"
                  subtitulo="sinais, pacotes e lançamentos à mão"
                  abrir={abrir}
                />
              </Linha>
              {entrou.outros.valor > 0 ? (
                <p className="text-[11px] leading-4 text-slate-500">
                  Sinais {formatarMoeda(entrou.sinais)} · Pacotes {formatarMoeda(entrou.pacotes)} · À mão {formatarMoeda(entrou.aMao)}
                </p>
              ) : null}
            </div>
          </Cartao>

          <Cartao>
            <Rotulo>Quanto saiu</Rotulo>
            <Valor numero={saiu.total} titulo="Quanto saiu" subtitulo="despesas pagas + taxas da maquininha" abrir={abrir} className="mt-1 block text-3xl font-bold text-rose-700" />
            <div className="mt-3">
              {saiu.categorias.map((categoria) => (
                <Linha key={categoria.nome} rotulo={categoria.nome}>
                  <Valor numero={categoria} titulo={`Saiu · ${categoria.nome}`} abrir={abrir} />
                </Linha>
              ))}
              <Linha rotulo="Taxas da maquininha">
                <Valor numero={saiu.taxas} titulo="Saiu · taxas da maquininha" subtitulo="automáticas + lançadas à mão" abrir={abrir} />
              </Linha>
              {saiu.categorias.length === 0 && saiu.taxas.valor === 0 ? (
                <p className="text-xs text-slate-500">Nenhuma despesa paga no período.</p>
              ) : null}
            </div>
          </Cartao>

          <Cartao tom={positivo ? "verde" : "vermelho"}>
            <Rotulo>Quanto sobrou</Rotulo>
            <p className={`mt-1 text-4xl font-bold ${positivo ? "text-emerald-700" : "text-rose-700"}`}>{formatarMoeda(dados.sobrou)}</p>
            <p className="mt-1 text-xs text-slate-500">Entrou menos saiu (o que ficou no caixa).</p>
            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3">
              <Linha rotulo="Ainda a pagar deste período">
                <Valor numero={dados.aPagar} titulo="Ainda a pagar" subtitulo="contas do período que ainda não foram pagas" abrir={abrir} className="text-amber-800" />
              </Linha>
              <div className="flex items-baseline justify-between gap-3 border-t border-amber-200 pt-2 text-sm">
                <span className="font-semibold text-slate-700">Sobra depois de pagar tudo</span>
                <span className={`shrink-0 text-lg font-bold ${sobraFinalPositiva ? "text-emerald-700" : "text-rose-700"}`}>
                  {formatarMoeda(dados.sobraDepoisDePagar)}
                </span>
              </div>
            </div>
          </Cartao>
        </div>
      </Bloco>

      {/* ---------------------------------------------- Bloco 2 */}
      <Bloco
        titulo="Clientes"
        resumo={`${clientes.atendimentos.valor} ${clientes.atendimentos.valor === 1 ? "atendimento" : "atendimentos"} · ${clientes.novos.valor} ${clientes.novos.valor === 1 ? "nova" : "novas"} · ${clientes.faltas.valor} ${clientes.faltas.valor === 1 ? "falta" : "faltas"}`}
      >
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <Cartao>
            <Rotulo>Clientes novos</Rotulo>
            <Valor numero={clientes.novos} titulo="Clientes novos" subtitulo="cadastradas no período" contagem abrir={abrir} className="mt-1 block text-3xl font-bold text-slate-950" />
            <p className="mt-1 text-xs text-slate-500">Cadastradas no período.</p>
          </Cartao>
          <Cartao>
            <Rotulo>Atendimentos</Rotulo>
            <Valor numero={clientes.atendimentos} titulo="Atendimentos" subtitulo="finalizados no período" contagem abrir={abrir} className="mt-1 block text-3xl font-bold text-slate-950" />
            <p className="mt-1 text-xs text-slate-500">Atendimentos finalizados.</p>
          </Cartao>
          <Cartao>
            <Rotulo>Ticket médio</Rotulo>
            <div className="mt-2">
              <Linha rotulo="Por cliente">
                <Valor
                  numero={clientes.vendas}
                  titulo="Ticket médio"
                  subtitulo={`${formatarMoeda(clientes.vendas.valor)} em vendas ÷ ${clientes.clientesQueCompraram} cliente(s)`}
                  abrir={abrir}
                  texto={clientes.ticketCliente === null ? "—" : formatarMoeda(clientes.ticketCliente)}
                />
              </Linha>
              <Linha rotulo="Por atendimento">
                <Valor
                  numero={clientes.vendas}
                  titulo="Ticket médio"
                  subtitulo={`${formatarMoeda(clientes.vendas.valor)} em vendas ÷ ${clientes.atendimentos.valor} atendimento(s)`}
                  abrir={abrir}
                  texto={clientes.ticketAtendimento === null ? "—" : formatarMoeda(clientes.ticketAtendimento)}
                />
              </Linha>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Vendas pagas ({formatarMoeda(clientes.vendas.valor)}) ÷ {clientes.clientesQueCompraram} cliente(s) ou ÷ {clientes.atendimentos.valor} atendimento(s).
            </p>
          </Cartao>
          <Cartao>
            <Rotulo>Clientes que voltaram</Rotulo>
            <Valor numero={clientes.voltaram} titulo="Clientes que voltaram" subtitulo="atendidas no período que já tinham vindo antes" contagem abrir={abrir} className="mt-1 block text-3xl font-bold text-slate-950" />
            <p className="mt-1 text-xs text-slate-500">
              Renderam{" "}
              <Valor numero={clientes.voltaramRenderam} titulo="Quanto renderam as clientes que voltaram" abrir={abrir} className="font-semibold text-emerald-700" />
            </p>
          </Cartao>
          <Cartao>
            <Rotulo>Faltas</Rotulo>
            <Valor numero={clientes.faltas} titulo="Faltas" subtitulo="não vieram e não avisaram" contagem abrir={abrir} className="mt-1 block text-3xl font-bold text-slate-950" />
            <div className="mt-2">
              <Linha rotulo="Remarcaram depois">
                <Valor numero={clientes.faltasRemarcaram} titulo="Faltaram e remarcaram depois" contagem abrir={abrir} className="font-semibold text-emerald-700" />
              </Linha>
              <Linha rotulo="Ainda sem horário">
                <Valor numero={clientes.faltasSemRemarcar} titulo="Faltaram e ainda não remarcaram" contagem abrir={abrir} className="font-semibold text-rose-700" />
              </Linha>
            </div>
          </Cartao>
          <Cartao>
            <Rotulo>Pré-reservas</Rotulo>
            <Valor numero={clientes.preReservas} titulo="Pré-reservas" subtitulo="horários combinados no fim do atendimento" contagem abrir={abrir} className="mt-1 block text-3xl font-bold text-slate-950" />
            <div className="mt-2">
              <Linha rotulo="Confirmaram">
                <Valor numero={clientes.preReservasConfirmadas} titulo="Pré-reservas confirmadas" contagem abrir={abrir} className="font-semibold text-emerald-700" />
              </Linha>
              <Linha rotulo="Liberaram o horário">
                <Valor numero={clientes.preReservasLiberadas} titulo="Pré-reservas liberadas" contagem abrir={abrir} className="font-semibold text-rose-700" />
              </Linha>
              <Linha rotulo="Ainda sem resposta">
                <Valor numero={clientes.preReservasAguardando} titulo="Pré-reservas sem resposta" contagem abrir={abrir} className="font-semibold text-amber-700" />
              </Linha>
            </div>
          </Cartao>
        </div>
      </Bloco>

      {/* ---------------------------------------------- Bloco 3 */}
      <Bloco
        titulo="Anúncios"
        resumo={`Gastou ${formatarMoeda(anuncios.gasto.total.valor)} · ${anuncios.clientes.total} ${anuncios.clientes.total === 1 ? "cliente" : "clientes"} · sobrou ${formatarMoeda(anuncios.sobrou.total)}`}
        descricao="Mesma conta do card de cada campanha: só clientes do clique pago, atendidas e pagas no período; o que sobrou já tira anúncio com impostos, taxas e custo dos atendimentos."
      >
        <div className="overflow-x-auto">
          <div className="grid min-w-[560px] gap-x-3" style={{ gridTemplateColumns: `minmax(150px,1.2fr) repeat(${canais.length}, minmax(110px,1fr))` }}>
            <span />
            {canais.map((canal) => (
              <span key={canal} className={`pb-2 text-right text-xs font-bold uppercase tracking-[0.12em] ${canal === "total" ? "text-slate-900" : "text-slate-500"}`}>
                {NOMES_CANAL[canal]}
              </span>
            ))}

            <span className="border-t border-slate-100 py-2 text-sm text-slate-600">Quanto gastei</span>
            {canais.map((canal) => (
              <span key={canal} className="border-t border-slate-100 py-2 text-right text-sm font-semibold text-rose-700">
                <Valor numero={anuncios.gasto[canal]} titulo={`Gasto em anúncios · ${NOMES_CANAL[canal]}`} abrir={abrir} />
              </span>
            ))}

            <span className="border-t border-slate-100 py-2 text-sm text-slate-600">Leads</span>
            {canais.map((canal) => (
              <span key={canal} className="border-t border-slate-100 py-2 text-right text-sm font-semibold text-slate-900">
                <Valor numero={anuncios.leads[canal]} titulo={`Leads dos anúncios · ${NOMES_CANAL[canal]}`} contagem abrir={abrir} />
              </span>
            ))}

            <span className="border-t border-slate-100 py-2 text-sm text-slate-600">Clientes pagas</span>
            {canais.map((canal) => (
              <span key={canal} className="border-t border-slate-100 py-2 text-right text-sm font-semibold text-slate-900">
                {anuncios.clientes[canal]}
              </span>
            ))}

            <span className="border-t border-slate-100 py-2 text-sm text-slate-600">Entrou</span>
            {canais.map((canal) => (
              <span key={canal} className="border-t border-slate-100 py-2 text-right text-sm font-semibold text-slate-900">
                {formatarMoeda(anuncios.entrou[canal])}
              </span>
            ))}

            <span className="border-t border-slate-100 py-2 text-sm text-slate-600">Sobrou depois de tudo</span>
            {canais.map((canal) => (
              <span
                key={canal}
                className={`border-t border-slate-100 py-2 text-right text-sm font-bold ${anuncios.sobrou[canal] >= 0 ? "text-emerald-700" : "text-rose-700"}`}
              >
                {formatarMoeda(anuncios.sobrou[canal])}
              </span>
            ))}

            <span className="border-t border-slate-200 py-2 text-sm font-semibold text-slate-700">Para cada R$ 1 gasto</span>
            {canais.map((canal) => {
              const retorno = anuncios.retorno[canal];
              return (
                <span
                  key={canal}
                  className={`border-t border-slate-200 py-2 text-right text-sm font-bold ${retorno === null ? "text-slate-400" : retorno >= 1 ? "text-emerald-700" : "text-rose-700"}`}
                >
                  {retorno === null ? "—" : `voltou ${formatarMoeda(retorno)}`}
                </span>
              );
            })}
          </div>
        </div>
        <p className="mt-3 text-[11px] leading-4 text-slate-500">
          &quot;Voltou&quot; já tira taxas e custo dos atendimentos: abaixo de R$ 1,00 é prejuízo. O gasto do Google e do Instagram entra sozinho.
          {anuncios.semGasto > 0
            ? ` ${formatarMoeda(anuncios.semGasto)} de venda de cliente antiga em campanha sem gasto no período ficou fora da conta.`
            : ""}{" "}
          <a href="/gestao" className="font-semibold text-violet-700 underline">
            Ver campanha por campanha
          </a>
        </p>
      </Bloco>

      <TaxaRetornoBloco itens={taxaRetorno} />
      <ResultadoSaudadeBloco resultado={resultadoSaudade} />

      {detalhe ? <DetalheModal detalhe={detalhe} onClose={() => setDetalhe(null)} /> : null}
    </div>
  );
}

/* ------------------------------------------------ resultado da saudade */

function LinhaSaudade({ titulo, item }: { titulo: string; item: ResultadoTentativa }) {
  return (
    <div className="rounded-2xl border border-slate-200 p-3">
      <p className="text-sm font-bold text-slate-900">{titulo}</p>
      {item.mensagens === 0 ? (
        <p className="mt-1 text-sm text-slate-500">Nenhuma ainda.</p>
      ) : (
        <div className="mt-2 grid grid-cols-2 gap-2 text-sm sm:grid-cols-5">
          <p><strong className="block text-lg text-slate-900">{item.mensagens}</strong><span className="text-xs text-slate-500">mensagens</span></p>
          <p><strong className="block text-lg text-slate-900">{item.pessoas}</strong><span className="text-xs text-slate-500">pessoas</span></p>
          <p><strong className="block text-lg text-sky-700">{item.responderam}</strong><span className="text-xs text-slate-500">responderam</span></p>
          <p><strong className="block text-lg text-emerald-700">{item.marcaramEConcluiram}</strong><span className="text-xs text-slate-500">marcaram e concluíram</span></p>
          <p><strong className="block text-lg text-emerald-700">{formatarMoeda(item.valor)}</strong><span className="text-xs text-slate-500">deixaram</span></p>
        </div>
      )}
      {item.aindaEmAberto > 0 ? (
        <p className="mt-2 text-[11px] text-amber-700">
          {item.aindaEmAberto} mensagem(ns) com menos de 15 dias: o resultado delas ainda pode mudar.
        </p>
      ) : null}
    </div>
  );
}

function ResultadoSaudadeBloco({ resultado }: { resultado: ResultadoSaudade | null }) {
  if (!resultado) return null;
  const { primeira, segunda } = resultado;
  const desde = resultado.primeiroEnvio
    ? new Date(resultado.primeiroEnvio).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })
    : null;
  return (
    <Bloco
      titulo="Resultado do Saudade de você"
      resumo={`${primeira.mensagens + segunda.mensagens} mensagens · ${primeira.marcaramEConcluiram + segunda.marcaramEConcluiram} marcaram e concluíram · ${formatarMoeda(primeira.valor + segunda.valor)}`}
      descricao={`Mensagens automáticas desde ${desde ?? "o início"}. Para cada uma, olha os 15 dias seguintes: respondeu = mandou qualquer coisa no WhatsApp; marcou e concluiu = marcou um horário nesses 15 dias e já foi atendida. Valor = o que esses atendimentos renderam. Não prova que foi a mensagem que trouxe: algumas marcariam de qualquer jeito.`}
    >
      <div className="space-y-3">
        <LinhaSaudade titulo="1ª mensagem" item={primeira} />
        <LinhaSaudade titulo="2ª mensagem" item={segunda} />
      </div>
    </Bloco>
  );
}

/* ------------------------------------------------------ taxa de retorno */

function TaxaRetornoBloco({ itens }: { itens: RetornoProcedimento[] }) {
  if (itens.length === 0) return null;
  const deviam = itens.reduce((soma, item) => soma + item.total.deviam, 0);
  const voltaram = itens.reduce((soma, item) => soma + item.total.voltaram, 0);
  return (
    <Bloco
      titulo="Quem voltou para fazer de novo"
      resumo={`${deviam} já deviam ter voltado · ${voltaram} voltaram · ${deviam - voltaram} não`}
      descricao="Desde o começo do sistema. Conta quem fez o procedimento pela primeira vez há mais tempo que o prazo de retorno (Configurações > procedimentos) e se fez de novo depois. Retorno gratuito não conta. Separado pela origem da cliente."
    >
      <div className="space-y-3">
        {itens.map((item) => (
          <div key={item.procedimento} className="rounded-2xl border border-slate-200 p-3">
            <p className="text-sm font-bold text-slate-900">
              {item.procedimento} <span className="font-normal text-slate-500">· prazo {item.prazoDias} dias</span>
            </p>
            <p className="mt-1 text-sm text-slate-700">
              <strong>{item.total.deviam}</strong> já deviam ter voltado ·{" "}
              <strong className="text-emerald-700">{item.total.voltaram} voltaram</strong> ·{" "}
              <strong className="text-rose-700">{item.total.naoVoltaram} não</strong>
            </p>
            <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {GRUPOS_ORIGEM.filter((grupo) => item.porOrigem[grupo].deviam > 0).map((grupo) => {
                const contagem = item.porOrigem[grupo];
                return (
                  <div key={grupo} className="rounded-xl bg-slate-50 px-2.5 py-1.5 text-xs text-slate-600">
                    <p className="font-semibold text-slate-800">{NOMES_ORIGEM[grupo]}</p>
                    <p>
                      {contagem.deviam} deviam · <span className="font-semibold text-emerald-700">{contagem.voltaram} voltaram</span> ·{" "}
                      <span className="font-semibold text-rose-700">{contagem.naoVoltaram} não</span>
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </Bloco>
  );
}
