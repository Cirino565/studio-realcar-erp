"use client";

import { useState, type ComponentType } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  Archive,
  Bot,
  Calendar,
  CalendarClock,
  CalendarX,
  ChevronRight,
  KeyRound,
  LayoutDashboard,
  Megaphone,
  MessagesSquare,
  Menu,
  MessageCircle,
  Package,
  PiggyBank,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Users,
  Wallet,
  X,
} from "lucide-react";

const mainMenus = [
  {
    nome: "Dashboard",
    icon: LayoutDashboard,
    href: "/",
    permissao: "dashboard.visualizar",
  },
  {
    nome: "Painel do Dono",
    icon: PiggyBank,
    href: "/painel-dono",
    permissao: "relatorios.visualizar",
  },
  {
    nome: "Clientes",
    icon: Users,
    href: "/clientes",
    permissao: "clientes.visualizar",
  },
  {
    nome: "Agenda",
    icon: Calendar,
    href: "/agenda",
    permissao: "agenda.visualizar",
  },
  {
    nome: "Retornos",
    icon: CalendarClock,
    href: "/retornos",
    permissao: "clientes.visualizar",
  },
  {
    nome: "Em aberto",
    icon: CalendarX,
    href: "/atendimentos-abertos",
    permissao: "agenda.visualizar",
    // Evoluções pendentes também ficam aqui; quem só cuida do clínico também vê.
    ouPermissao: "clientes.clinico",
  },
  {
    nome: "Financeiro",
    icon: Wallet,
    href: "/financeiro",
    permissao: "financeiro.visualizar",
  },
  {
    nome: "Vendas",
    icon: ShoppingCart,
    href: "/vendas",
    permissao: "financeiro.visualizar",
  },
  {
    nome: "Estoque",
    icon: Package,
    href: "/estoque",
    permissao: "estoque.visualizar",
  },
  {
    nome: "Marketing",
    icon: Megaphone,
    href: "/marketing",
    permissao: "marketing.visualizar",
  },
  {
    nome: "Comunicação",
    icon: MessagesSquare,
    href: "/comunicacoes",
    permissao: "marketing.visualizar",
  },
];

const adminMenus = [
  {
    nome: "Usuários",
    icon: ShieldCheck,
    href: "/usuarios",
    permissao: "usuarios.gerenciar",
  },
  {
    nome: "Permissões",
    icon: KeyRound,
    href: "/permissoes",
    permissao: "permissoes.gerenciar",
  },
  {
    nome: "Auditoria",
    icon: Activity,
    href: "/auditoria",
    permissao: "auditoria.visualizar",
  },
  {
    nome: "Backup",
    icon: Archive,
    href: "/backup",
    permissao: "backup.gerenciar",
  },
  {
    nome: "Automações",
    icon: Bot,
    href: "/automacoes",
    permissao: "automacoes.gerenciar",
  },
  {
    nome: "WhatsApp",
    icon: MessageCircle,
    href: "/whatsapp-registro",
    permissao: "configuracoes.gerenciar",
  },
  {
    nome: "Configurações",
    icon: Settings,
    href: "/configuracoes",
    permissao: "configuracoes.gerenciar",
  },
];

type MenuItem = {
  nome: string;
  href: string;
  permissao: string;
  ouPermissao?: string;
  icon: ComponentType<{ className?: string }>;
};

type SidebarProps = {
  permissoes: string[];
  isAdmin?: boolean;
};

// Gestao e Relatorios agora sao abas do Painel do Dono.
const ABAS_DO_PAINEL = ["/painel-dono", "/gestao", "/relatorios"];

function isActive(pathname: string, href: string) {
  if (href === "/painel-dono") return ABAS_DO_PAINEL.some((rota) => pathname === rota || pathname.startsWith(`${rota}/`));
  return pathname === href || (href !== "/" && pathname.startsWith(href));
}

function podeVerMenu(item: MenuItem, permissoes: string[], isAdmin?: boolean) {
  return (
    Boolean(isAdmin) ||
    permissoes.includes(item.permissao) ||
    (item.ouPermissao ? permissoes.includes(item.ouPermissao) : false)
  );
}

function SidebarLink({
  item,
  ativo,
  onNavigate,
}: {
  item: MenuItem;
  ativo: boolean;
  onNavigate?: () => void;
}) {
  const Icon = item.icon;

  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      className={`group relative flex items-center gap-3 rounded-2xl px-3 py-2.5 text-sm transition-all duration-200 ${
        ativo
          ? "bg-violet-50 text-violet-800 shadow-sm ring-1 ring-violet-100"
          : "text-slate-600 hover:bg-slate-50 hover:text-slate-950"
      }`}
    >
      <span
        className={`flex size-9 items-center justify-center rounded-xl transition-all ${
          ativo
            ? "bg-violet-600 text-white shadow-md shadow-violet-600/20"
            : "bg-slate-100 text-slate-500 group-hover:bg-white group-hover:text-violet-700 group-hover:shadow-sm"
        }`}
      >
        <Icon className="size-4" />
      </span>

      <span className="min-w-0 flex-1 truncate font-semibold">{item.nome}</span>

      <ChevronRight
        className={`size-4 transition-all ${
          ativo
            ? "text-violet-500 opacity-100"
            : "text-slate-300 opacity-0 group-hover:opacity-100"
        }`}
      />
    </Link>
  );
}

function MenuSection({
  titulo,
  items,
  pathname,
  onNavigate,
}: {
  titulo: string;
  items: MenuItem[];
  pathname: string;
  onNavigate?: () => void;
}) {
  if (items.length === 0) return null;

  return (
    <div className="space-y-2">
      <p className="px-3 text-[0.65rem] font-bold uppercase tracking-[0.2em] text-slate-400">
        {titulo}
      </p>

      <div className="space-y-1">
        {items.map((item) => (
          <SidebarLink
            key={item.href}
            item={item}
            ativo={isActive(pathname, item.href)}
            onNavigate={onNavigate}
          />
        ))}
      </div>
    </div>
  );
}

export default function Sidebar({ permissoes, isAdmin = false }: SidebarProps) {
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const menusPrincipaisVisiveis = mainMenus.filter((item) =>
    podeVerMenu(item, permissoes, isAdmin),
  );

  const menusAdminVisiveis = adminMenus.filter((item) =>
    podeVerMenu(item, permissoes, isAdmin),
  );

  const menusMobileOrdenados = [
    ...menusPrincipaisVisiveis,
    ...menusAdminVisiveis,
  ];

  const possuiMenuExtra = menusMobileOrdenados.length > 5;
  const menusMobileDiretos = possuiMenuExtra
    ? menusMobileOrdenados.slice(0, 4)
    : menusMobileOrdenados.slice(0, 5);
  const menusMobileExtras = possuiMenuExtra
    ? menusMobileOrdenados.slice(4)
    : [];

  const menusMobileExtrasPrincipais = menusMobileExtras.filter((item) =>
    mainMenus.some((menu) => menu.href === item.href),
  );
  const menusMobileExtrasAdmin = menusMobileExtras.filter((item) =>
    adminMenus.some((menu) => menu.href === item.href),
  );
  const menuExtraAtivo = menusMobileExtras.some((item) =>
    isActive(pathname, item.href),
  );
  const quantidadeColunasMobile =
    menusMobileDiretos.length + (possuiMenuExtra ? 1 : 0);

  return (
    <>
      <aside className="app-sidebar fixed inset-y-0 left-0 z-40 hidden w-72 flex-col border-r shadow-xl lg:flex">
        <div className="border-b border-slate-200 px-5 py-5">
          <Link
            href={menusPrincipaisVisiveis[0]?.href ?? "/agenda"}
            className="flex items-center gap-3"
          >
            <div className="relative flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <span className="relative block size-8 overflow-hidden">
                <img
                  src="/studio-realcar-logo.png"
                  alt=""
                  className="absolute max-w-none"
                  style={{ width: "207.9%", left: "-50.3%", top: "-1.2%" }}
                />
              </span>
            </div>

            <div className="min-w-0">
              <h1 className="truncate text-lg font-bold tracking-tight text-slate-950">
                Studio Realçar
              </h1>
              <p className="text-xs font-medium text-slate-500">
                Gestão clínica
              </p>
            </div>
          </Link>
        </div>

        <nav className="scrollbar-premium flex-1 space-y-6 overflow-y-auto px-4 py-5">
          <MenuSection
            titulo="Operação"
            items={menusPrincipaisVisiveis}
            pathname={pathname}
          />

          <MenuSection
            titulo="Administração"
            items={menusAdminVisiveis}
            pathname={pathname}
          />
        </nav>

        <div className="border-t border-slate-200 p-4">
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-slate-900">
                  Sistema operacional
                </p>
                <p className="mt-0.5 truncate text-xs text-slate-500">
                  Permissões por perfil
                </p>
              </div>

              <span className="shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[0.65rem] font-bold text-emerald-700">
                Online
              </span>
            </div>
          </div>
        </div>
      </aside>

      {quantidadeColunasMobile > 0 ? (
        <nav
          className="app-bottom-nav app-bottom-dock fixed inset-x-3 bottom-[calc(0.5rem+env(safe-area-inset-bottom))] z-40 mx-auto max-w-[28rem] rounded-[1.35rem] border-slate-200/80 bg-slate-50/95 p-1 shadow-[0_-8px_30px_rgba(15,23,42,0.12)] backdrop-blur-2xl dark:bg-slate-950/95 lg:hidden"
        >
          <div
            className="grid gap-1"
            style={{
              gridTemplateColumns: `repeat(${quantidadeColunasMobile}, minmax(0, 1fr))`,
            }}
          >
            {menusMobileDiretos.map((item) => {
              const Icon = item.icon;
              const ativo = isActive(pathname, item.href);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-[0.9rem] px-1 py-1.5 text-[0.6rem] font-semibold transition-all ${
                    ativo
                      ? "bg-violet-600/10 text-violet-800 shadow-sm ring-1 ring-violet-500/10"
                      : "text-slate-500 hover:bg-slate-50 hover:text-slate-900"
                  }`}
                >
                  <Icon
                    className={`size-4 ${
                      ativo ? "text-violet-600" : "text-slate-400"
                    }`}
                  />
                  <span className="max-w-full truncate">{item.nome}</span>
                </Link>
              );
            })}

            {possuiMenuExtra ? (
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className={`flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-[0.9rem] px-1 py-1.5 text-[0.6rem] font-semibold transition-all ${
                  menuExtraAtivo
                    ? "bg-violet-600/10 text-violet-800 shadow-sm ring-1 ring-violet-500/10"
                    : "text-slate-500 hover:bg-slate-50 hover:text-slate-900"
                }`}
                aria-label="Abrir outros módulos"
                aria-expanded={mobileMenuOpen}
              >
                <Menu
                  className={`size-4 ${
                    menuExtraAtivo ? "text-violet-600" : "text-slate-400"
                  }`}
                />
                <span className="max-w-full truncate">Mais</span>
              </button>
            ) : null}
          </div>
        </nav>
      ) : null}

      {mobileMenuOpen ? (
        <div
          className="fixed inset-0 z-[70] lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Outros módulos"
        >
          <button
            type="button"
            aria-label="Fechar outros módulos"
            onClick={() => setMobileMenuOpen(false)}
            className="absolute inset-0 bg-slate-950/45 backdrop-blur-sm"
          />

          <section className="app-bottom-nav absolute inset-x-2 bottom-2 flex max-h-[min(78dvh,42rem)] flex-col overflow-hidden rounded-[1.75rem] border shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3.5">
              <div>
                <p className="text-sm font-bold text-slate-950">
                  Outros módulos
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  Acesse estoque, relatórios e administração.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Fechar menu"
                className="app-header-action flex size-9 shrink-0 items-center justify-center rounded-xl border transition"
              >
                <X className="size-4" />
              </button>
            </div>

            <nav className="scrollbar-premium flex-1 space-y-6 overflow-y-auto px-3 py-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
              <MenuSection
                titulo="Operação"
                items={menusMobileExtrasPrincipais}
                pathname={pathname}
                onNavigate={() => setMobileMenuOpen(false)}
              />

              <MenuSection
                titulo="Administração"
                items={menusMobileExtrasAdmin}
                pathname={pathname}
                onNavigate={() => setMobileMenuOpen(false)}
              />
            </nav>
          </section>
        </div>
      ) : null}
    </>
  );
}