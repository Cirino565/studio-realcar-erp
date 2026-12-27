import Link from "next/link";
import { AlertTriangle, CheckCircle2, OctagonAlert } from "lucide-react";

import type { AlertasAnuncios } from "@/lib/alerta-anuncios";

/*
 * Faixa no topo do Painel do Dono: anuncio que esta fazendo pagar para
 * trabalhar. Sem JavaScript no celular (so HTML); os numeros sao calculados
 * uma vez por dia no servidor.
 */

function diaCurto(dia: string) {
  return `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
}

function horaDoCalculo(iso: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Sao_Paulo",
  }).format(new Date(iso));
}

const reais = (valor: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(valor);

/** "Limpeza Instagram: R$ 643 de anúncio, 8 clientes, R$ 80 cada (limite R$ 130), sobrou R$ 527" */
function LinhaDaCampanha({ campanha }: { campanha: AlertasAnuncios["campanhas"][number] }) {
  const clientes = `${campanha.clientes} cliente${campanha.clientes === 1 ? "" : "s"}`;
  const cada = campanha.custoPorCliente === null ? "" : `, ${reais(campanha.custoPorCliente)} cada (limite ${reais(campanha.limite)})`;
  const sobra = campanha.clientes > 0 ? `, ${campanha.resultado >= 0 ? "sobrou" : "faltou"} ${reais(Math.abs(campanha.resultado))}` : "";
  const desde = campanha.medirDesde && campanha.desde === campanha.medirDesde ? ` (desde ${diaCurto(campanha.desde)})` : "";
  return (
    <li className="text-xs leading-5">
      <strong>{campanha.nome}</strong>
      {desde}: {campanha.gasto > 0 ? `${reais(campanha.gasto)} de anúncio, ${clientes}${cada}${sobra}` : "sem gasto no período"}
      {campanha.agendadasFuturas > 0 && campanha.previsaoPorCliente !== null
        ? `; ${campanha.agendadasFuturas} agendada${campanha.agendadasFuturas === 1 ? "" : "s"} (se vierem: ${reais(campanha.previsaoPorCliente)} por cliente)`
        : ""}
      {campanha.situacao === "ok" ? " — OK" : ""}
    </li>
  );
}

export default function AlertaAnunciosFaixa({ dados }: { dados: AlertasAnuncios | null }) {
  if (!dados || dados.campanhas.length === 0) return null;
  const vermelhos = dados.alertas.filter((alerta) => alerta.nivel === "vermelho");
  const amarelos = dados.alertas.filter((alerta) => alerta.nivel === "amarelo");
  const googleIncompleto = dados.campanhas.filter((campanha) => campanha.googleIncompleto);
  const comGasto = dados.campanhas.filter((campanha) => campanha.gasto > 0);
  const semAlerta = dados.campanhas.filter((campanha) => campanha.alertas.length === 0 && !campanha.googleIncompleto);
  const rodape = `Últimos 14 dias (${diaCurto(dados.de)} a ${diaCurto(dados.ate)}), só clientes do clique pago e gasto com impostos. Calculado hoje às ${horaDoCalculo(dados.calculadoEm)}.`;

  if (vermelhos.length === 0 && amarelos.length === 0 && googleIncompleto.length === 0) {
    if (comGasto.length === 0) return null;
    return (
      <section className="flex items-start gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
        <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-700" />
        <div className="min-w-0">
          <p>
            <strong>Anúncios dentro do limite.</strong>{" "}
            <span className="text-xs text-emerald-800">{rodape}</span>
          </p>
          <ul className="mt-1 space-y-0.5 text-emerald-900">
            {dados.campanhas.map((campanha) => (
              <LinhaDaCampanha key={campanha.campanhaId} campanha={campanha} />
            ))}
          </ul>
        </div>
      </section>
    );
  }

  return (
    <section
      className={`rounded-3xl border p-4 sm:p-5 ${
        vermelhos.length > 0 ? "border-rose-200 bg-rose-50" : "border-amber-200 bg-amber-50"
      }`}
    >
      <div className="flex items-start gap-2.5">
        {vermelhos.length > 0 ? (
          <OctagonAlert className="mt-0.5 size-5 shrink-0 text-rose-700" />
        ) : (
          <AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-700" />
        )}
        <div className="min-w-0 flex-1">
          <h2 className={`text-base font-bold ${vermelhos.length > 0 ? "text-rose-900" : "text-amber-900"}`}>
            {vermelhos.length > 0
              ? vermelhos.length === 1
                ? "1 anúncio está fazendo você pagar para trabalhar"
                : `${vermelhos.length} anúncios estão fazendo você pagar para trabalhar`
              : "Anúncios para ficar de olho"}
          </h2>
          <ul className="mt-2 space-y-2">
            {[...vermelhos, ...amarelos].map((alerta) => (
              <li
                key={`${alerta.campanhaId}-${alerta.titulo}`}
                className={`rounded-2xl border bg-white px-3 py-2 text-sm ${
                  alerta.nivel === "vermelho" ? "border-rose-100" : "border-amber-100"
                }`}
              >
                <p className="font-semibold text-slate-900">
                  {alerta.campanha}
                  <span
                    className={`ml-2 inline-block rounded-full px-2 py-0.5 text-[11px] font-bold ${
                      alerta.nivel === "vermelho" ? "bg-rose-100 text-rose-800" : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {alerta.titulo}
                  </span>
                </p>
                <p className="mt-1 text-xs leading-5 text-slate-600">{alerta.motivo}</p>
              </li>
            ))}
            {googleIncompleto.map((campanha) => (
              <li key={`g-${campanha.campanhaId}`} className="rounded-2xl border border-amber-100 bg-white px-3 py-2 text-sm">
                <p className="font-semibold text-slate-900">
                  {campanha.nome}
                  <span className="ml-2 inline-block rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">
                    Gasto do Google pode estar incompleto
                  </span>
                </p>
                <p className="mt-1 text-xs leading-5 text-slate-600">
                  O gasto lançado no CRM não bate com o que o Google mandou. Os números desta campanha podem mostrar
                  lucro que não existe.{" "}
                  <Link href="/marketing/gasto-google-ads" className="font-semibold text-violet-700 underline">
                    Acertar pelo Google
                  </Link>
                </p>
              </li>
            ))}
          </ul>
          {semAlerta.length > 0 ? (
            <div className="mt-2 rounded-2xl border border-emerald-100 bg-white px-3 py-2 text-emerald-900">
              <p className="text-xs font-semibold">Sem alerta</p>
              <ul className="mt-0.5 space-y-0.5">
                {semAlerta.map((campanha) => (
                  <LinhaDaCampanha key={campanha.campanhaId} campanha={campanha} />
                ))}
              </ul>
            </div>
          ) : null}
          <p className="mt-2 text-[11px] leading-4 text-slate-600">
            {rodape}{" "}
            <Link href="/marketing" className="font-semibold text-violet-700 underline">
              Ver campanhas
            </Link>
          </p>
        </div>
      </div>
    </section>
  );
}
