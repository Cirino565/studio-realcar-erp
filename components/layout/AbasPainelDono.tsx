import Link from "next/link";
import { BarChart3, CalendarRange, FileText, PiggyBank } from "lucide-react";

/*
 * Um lugar so para os numeros do dono: as quatro leituras ficam em abas no
 * topo (cada aba carrega so o que mostra, sem deixar nada mais pesado).
 */
export type AbaPainelDono = "resumo" | "completa" | "meses" | "relatorios";

const ABAS: { chave: AbaPainelDono; rotulo: string; href: string; Icone: typeof PiggyBank }[] = [
  { chave: "resumo", rotulo: "Resumo do mês", href: "/painel-dono", Icone: PiggyBank },
  { chave: "completa", rotulo: "Visão completa", href: "/gestao", Icone: BarChart3 },
  { chave: "meses", rotulo: "Mês a mês", href: "/gestao?aba=meses", Icone: CalendarRange },
  { chave: "relatorios", rotulo: "Relatórios", href: "/relatorios", Icone: FileText },
];

export default function AbasPainelDono({ ativa }: { ativa: AbaPainelDono }) {
  return (
    <nav
      aria-label="Painel do Dono"
      className="-mx-1 flex gap-1.5 overflow-x-auto rounded-2xl border border-slate-200 bg-white p-1.5 shadow-sm dark:border-white/10 dark:bg-white/[0.06]"
    >
      {ABAS.map(({ chave, rotulo, href, Icone }) => (
        <Link
          key={chave}
          href={href}
          aria-current={ativa === chave ? "page" : undefined}
          className={`inline-flex min-h-10 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-3.5 text-sm font-bold transition sm:flex-1 ${
            ativa === chave
              ? "bg-violet-600 text-white shadow-sm"
              : "text-slate-600 hover:bg-violet-50 hover:text-violet-700 dark:text-slate-300 dark:hover:bg-white/10"
          }`}
        >
          <Icone className="size-4" />
          {rotulo}
        </Link>
      ))}
    </nav>
  );
}
