"use client";

import Link from "next/link";
import NumerosIgnorados, { type NumeroIgnoradoView } from "./NumerosIgnorados";
import AtendenteVirtual, { type AtendenteVirtualView } from "./AtendenteVirtual";
import WhatsappDonoAlertas, { type WhatsappDonoView } from "./WhatsappDonoAlertas";
import OferecerHoje from "./OferecerHoje";
import type * as React from "react";
import { useMemo, useState, useTransition } from "react";
import {
  Building2,
  CalendarClock,
  ChevronDown,
  CheckCircle2,
  Eye,
  EyeOff,
  Pencil,
  Clock3,
  Copy,
  Image as ImageIcon,
  ListChecks,
  Mail,
  MapPin,
  MessageCircle,
  Palette,
  Phone,
  Plus,
  Save,
  Settings2,
  ShieldCheck,
  Search,
  Sparkles,
  ClipboardList,
  Trash2,
} from "lucide-react";

import {
  salvarConfiguracaoClinica,
  type SalvarConfiguracaoInput,
} from "@/actions/configuracao.actions";
import {
  criarCadastrosAuxiliaresPadrao,
  criarOrigemCliente,
  criarProcedimentoInteresse,
  criarMotivoPerda,
  excluirMotivoPerda,
  criarProcedimentoServico,
  atualizarProcedimentoServico,
  excluirOrigemCliente,
  excluirProcedimentoInteresse,
  excluirProcedimentoServico,
  alterarVisibilidadeProcedimentoServico,
  renomearProcedimentoServico,
  reativarCadastroAuxiliar,
} from "@/actions/cadastro-auxiliar.actions";
import { Button } from "@/components/ui/button";
import { formatarDuracao, interpretarDuracao } from "@/lib/duracao";
import type {
  AnamneseModeloView,
  CadastroAuxiliarView,
  ConfiguracaoClinicaView,
  ConfiguracoesTab,
  ProcedimentoServicoView,
} from "../types";
import AnamneseConfigSection from "./AnamneseConfigSection";
import ImportarClientesSection from "./ImportarClientesSection";

type Props = {
  configuracao: ConfiguracaoClinicaView;
  origens: CadastroAuxiliarView[];
  procedimentosInteresse: CadastroAuxiliarView[];
  servicos: ProcedimentoServicoView[];
  // Quantos atendimentos/vendas ja usaram cada procedimento (id -> quantidade).
  usosServicos?: Record<number, number>;
  anamneseModelos: AnamneseModeloView[];
  motivosPerda: CadastroAuxiliarView[];
  numerosIgnorados?: NumeroIgnoradoView[];
  atendenteVirtual?: AtendenteVirtualView;
  whatsappDono?: WhatsappDonoView;
  ofereceHoje?: boolean;
};

type FieldProps = {
  label: string;
  name: keyof SalvarConfiguracaoInput;
  value: string | number;
  placeholder?: string;
  type?: "text" | "email" | "number" | "url";
  min?: number;
  onChange: (name: keyof SalvarConfiguracaoInput, value: string) => void;
};

type TextAreaProps = {
  label: string;
  name: keyof SalvarConfiguracaoInput;
  value: string;
  placeholder?: string;
  rows?: number;
  onChange: (name: keyof SalvarConfiguracaoInput, value: string) => void;
};

const tabs: {
  key: ConfiguracoesTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { key: "clinica", label: "Clínica", icon: Building2 },
  { key: "agenda", label: "Agenda", icon: CalendarClock },
  { key: "mensagens", label: "Mensagens", icon: MessageCircle },
  { key: "identidade", label: "Identidade", icon: Palette },
  { key: "auxiliares", label: "Auxiliares", icon: ListChecks },
  { key: "anamnese", label: "Anamnese", icon: ClipboardList },
];

const defaultConfirmacao =
  "Olá, {cliente}! Seu agendamento no {clinica} está confirmado para {data} às {hora}.";
const defaultLembrete =
  "Olá, {cliente}! Passando para lembrar do seu horário no {clinica}: {data} às {hora}.";
const defaultRetorno =
  "Olá, {cliente}! Tudo bem? Estamos passando para saber como você está após seu atendimento no {clinica}.";

function toText(value: string | null | undefined) {
  return value ?? "";
}

function toNumber(value: string) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

type HorariosAgendaForm = {
  semanaAbertura: string;
  semanaFechamento: string;
  sabadoAtivo: boolean;
  sabadoAbertura: string;
  sabadoFechamento: string;
  almocoAtivo: boolean;
  almocoInicio: string;
  almocoFim: string;
  almocoDias: number[];
};

const HORARIOS_AGENDA_PADRAO: HorariosAgendaForm = {
  semanaAbertura: "09:00",
  semanaFechamento: "19:00",
  sabadoAtivo: true,
  sabadoAbertura: "09:00",
  sabadoFechamento: "17:00",
  almocoAtivo: true,
  almocoInicio: "12:00",
  almocoFim: "13:00",
  almocoDias: [1, 2, 3, 4, 5, 6],
};

function parseHorariosAgenda(value?: string | null): HorariosAgendaForm {
  if (!value) {
    return { ...HORARIOS_AGENDA_PADRAO };
  }

  const semana = value.match(/SEG-SEX=(\d{2}:\d{2})-(\d{2}:\d{2})/i);
  const sabado = value.match(/SAB=(FECHADO|(\d{2}:\d{2})-(\d{2}:\d{2}))/i);
  const almoco = value.match(/ALMOCO=(\d{2}:\d{2})-(\d{2}:\d{2})/i);
  const almocoAtivo = value.match(/ALMOCO_ATIVO=(0|1)/i);
  const almocoDias = value.match(/ALMOCO_DIAS=([0-6](?:,[0-6])*)/i);

  if (semana || sabado || almoco || almocoAtivo || almocoDias) {
    return {
      semanaAbertura: semana?.[1] || HORARIOS_AGENDA_PADRAO.semanaAbertura,
      semanaFechamento: semana?.[2] || HORARIOS_AGENDA_PADRAO.semanaFechamento,
      sabadoAtivo: sabado ? sabado[1].toUpperCase() !== "FECHADO" : true,
      sabadoAbertura: sabado?.[2] || HORARIOS_AGENDA_PADRAO.sabadoAbertura,
      sabadoFechamento: sabado?.[3] || HORARIOS_AGENDA_PADRAO.sabadoFechamento,
      almocoAtivo: almocoAtivo ? almocoAtivo[1] === "1" : HORARIOS_AGENDA_PADRAO.almocoAtivo,
      almocoInicio: almoco?.[1] || HORARIOS_AGENDA_PADRAO.almocoInicio,
      almocoFim: almoco?.[2] || HORARIOS_AGENDA_PADRAO.almocoFim,
      almocoDias: almocoDias
        ? almocoDias[1].split(",").map(Number)
        : [...HORARIOS_AGENDA_PADRAO.almocoDias],
    };
  }

  return { ...HORARIOS_AGENDA_PADRAO };
}

function serializarHorariosAgenda(value: HorariosAgendaForm) {
  const sabado = value.sabadoAtivo
    ? `${value.sabadoAbertura}-${value.sabadoFechamento}`
    : "FECHADO";
  const almocoDias = [...value.almocoDias].sort((a, b) => a - b).join(",");

  return `SEG-SEX=${value.semanaAbertura}-${value.semanaFechamento};SAB=${sabado};DOM=FECHADO;ALMOCO_ATIVO=${value.almocoAtivo ? "1" : "0"};ALMOCO=${value.almocoInicio}-${value.almocoFim};ALMOCO_DIAS=${almocoDias}`;
}

function getInitials(name: string) {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "SR"
  );
}

function buildInitialForm(
  configuracao: ConfiguracaoClinicaView,
): SalvarConfiguracaoInput {
  return {
    nome: configuracao.nome || "Studio Realçar",
    razaoSocial: toText(configuracao.razaoSocial),
    cnpj: toText(configuracao.cnpj),
    telefone: toText(configuracao.telefone),
    whatsapp: toText(configuracao.whatsapp),
    email: toText(configuracao.email),
    site: toText(configuracao.site),
    instagram: toText(configuracao.instagram),
    endereco: toText(configuracao.endereco),
    bairro: toText(configuracao.bairro),
    cidade: toText(configuracao.cidade),
    estado: toText(configuracao.estado),
    cep: toText(configuracao.cep),
    responsavelTecnico: toText(configuracao.responsavelTecnico),
    registroProfissional: toText(configuracao.registroProfissional),
    especialidadePrincipal: toText(configuracao.especialidadePrincipal),
    horarioAtendimento: serializarHorariosAgenda(parseHorariosAgenda(configuracao.horarioAtendimento)),
    intervaloAgenda: configuracao.intervaloAgenda,
    intervaloEntreAtendimentos:
      configuracao.intervaloEntreAtendimentos ?? 30,
    antecedenciaLembrete: configuracao.antecedenciaLembrete,
    toleranciaAtraso: configuracao.toleranciaAtraso,
    sinalPadrao: configuracao.sinalPadrao ?? 30,
    metaImpostoPercentual: String(configuracao.metaImpostoPercentual ?? 12.15).replace(".", ","),
    googleImpostoPercentual: String(configuracao.googleImpostoPercentual ?? 2.9).replace(".", ","),
    moeda: configuracao.moeda || "BRL",
    timezone: configuracao.timezone || "America/Sao_Paulo",
    logoUrl: toText(configuracao.logoUrl),
    corPrincipal: configuracao.corPrincipal || "violet",
    assinaturaMensagem: toText(configuracao.assinaturaMensagem),
    mensagemConfirmacao:
      toText(configuracao.mensagemConfirmacao) || defaultConfirmacao,
    mensagemLembrete: toText(configuracao.mensagemLembrete) || defaultLembrete,
    mensagemRetorno: toText(configuracao.mensagemRetorno) || defaultRetorno,
    politicaCancelamento: toText(configuracao.politicaCancelamento),
    observacoesInternas: toText(configuracao.observacoesInternas),
  };
}

function Field({
  label,
  name,
  value,
  placeholder,
  type = "text",
  min,
  onChange,
}: FieldProps) {
  return (
    <label className="grid gap-2 text-sm text-slate-300">
      <span className="font-medium">{label}</span>
      <input
        name={name}
        value={value}
        placeholder={placeholder}
        type={type}
        min={min}
        onChange={(event) => onChange(name, event.target.value)}
        className="h-11 rounded-2xl border border-white/[0.10] bg-white/[0.06] px-4 text-sm text-white outline-none transition placeholder:text-slate-500 focus:border-violet-300/40 focus:bg-white/[0.09] focus:ring-4 focus:ring-violet-500/10"
      />
    </label>
  );
}

function TextArea({
  label,
  name,
  value,
  placeholder,
  rows = 4,
  onChange,
}: TextAreaProps) {
  return (
    <label className="grid gap-2 text-sm text-slate-300">
      <span className="font-medium">{label}</span>
      <textarea
        name={name}
        value={value}
        placeholder={placeholder}
        rows={rows}
        onChange={(event) => onChange(name, event.target.value)}
        className="resize-none rounded-2xl border border-white/[0.10] bg-white/[0.06] px-4 py-3 text-sm text-white outline-none transition placeholder:text-slate-500 focus:border-violet-300/40 focus:bg-white/[0.09] focus:ring-4 focus:ring-violet-500/10"
      />
    </label>
  );
}

function InfoCard({
  icon: Icon,
  label,
  value,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-3xl border border-white/[0.10] bg-white/[0.06] p-4">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-white/[0.08] text-violet-200">
          <Icon className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-slate-500">
            {label}
          </p>
          <p className="mt-1 truncate text-sm font-semibold text-white">
            {value || "Não informado"}
          </p>
        </div>
      </div>
    </div>
  );
}

function MessagePreview({
  title,
  value,
  clinicName,
}: {
  title: string;
  value: string;
  clinicName: string;
}) {
  const preview = value
    .replaceAll("{cliente}", "Ana")
    .replaceAll("{clinica}", clinicName || "Studio Realçar")
    .replaceAll("{data}", "20/06/2026")
    .replaceAll("{hora}", "14:00");

  return (
    <div className="rounded-3xl border border-white/[0.10] bg-[#111827]/70 p-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-semibold text-white">{title}</p>
        <Copy className="h-4 w-4 text-slate-500" />
      </div>
      <p className="mt-3 whitespace-pre-line text-sm leading-6 text-slate-300">
        {preview}
      </p>
    </div>
  );
}

function ordenarPorNome<T extends { nome: string }>(items: T[]) {
  return [...items].sort((a, b) =>
    a.nome.localeCompare(b.nome, "pt-BR", {
      sensitivity: "base",
      numeric: true,
    }),
  );
}

// Busca de Configuracoes: compara sem acento e sem maiusculas.
function textoBusca(texto: string) {
  return texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().replace(/\s+/g, " ").toLowerCase();
}

type AuxiliarListProps = {
  title: string;
  description: string;
  items: CadastroAuxiliarView[];
  placeholder: string;
  statusLabel: string;
  ordenacaoAutomatica?: boolean;
  onCreate: (nome: string) => Promise<void>;
  onDelete: (id: number) => Promise<void>;
  // Botao "Ativar" para itens inativos.
  onReativar?: (id: number) => Promise<void>;
  // Texto da busca do topo: filtra e abre a lista sozinha.
  filtro?: string;
};

function AuxiliarList({
  title,
  description,
  items,
  placeholder,
  statusLabel,
  ordenacaoAutomatica = false,
  onCreate,
  onDelete,
  onReativar,
  filtro = "",
}: AuxiliarListProps) {
  const [nome, setNome] = useState("");
  const [pendingId, setPendingId] = useState<number | null>(null);
  const [listaAberta, setListaAberta] = useState(false);
  const [erroLista, setErroLista] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const chaveTexto = (texto: string) =>
    texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().replace(/\s+/g, " ").toLowerCase();
  const jaExiste = nome.trim()
    ? items.find((item) => chaveTexto(item.nome) === chaveTexto(nome))
    : undefined;
  const inativo = (status: string) => !/^ativ/i.test(status.trim());
  const termo = textoBusca(filtro);
  const itensVisiveis = termo ? items.filter((item) => textoBusca(item.nome).includes(termo)) : items;
  const aberta = listaAberta || termo.length > 0;

  function adicionar() {
    const valor = nome.trim();
    if (!valor) return;
    setErroLista(null);

    startTransition(async () => {
      try {
        await onCreate(valor);
        setNome("");
      } catch {
        setErroLista("Não foi possível salvar. Atualize a página e tente de novo.");
      }
    });
  }

  function reativar(id: number) {
    if (!onReativar) return;
    setErroLista(null);
    setPendingId(id);
    startTransition(async () => {
      try {
        await onReativar(id);
      } catch {
        setErroLista("Não foi possível ativar. Atualize a página e tente de novo.");
      }
      setPendingId(null);
    });
  }

  function excluir(id: number) {
    if (
      !confirm(
        "Deseja excluir esta opção? Cadastros antigos continuarão com o texto já salvo.",
      )
    ) {
      return;
    }

    setErroLista(null);
    setPendingId(id);
    startTransition(async () => {
      try {
        await onDelete(id);
      } catch {
        setErroLista("Não foi possível excluir. Atualize a página e tente de novo.");
      }
      setPendingId(null);
    });
  }

  if (termo && itensVisiveis.length === 0) return null;

  return (
    <div className="rounded-[2rem] border border-white/[0.10] bg-white/[0.05] p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 className="text-base font-semibold text-white">{title}</h3>
          <p className="mt-1 text-sm leading-6 text-slate-400">{description}</p>
        </div>
        <span className="w-fit rounded-full border border-white/[0.10] bg-white/[0.06] px-3 py-1 text-xs font-semibold text-slate-300">
          {items.length} opções
        </span>
      </div>

      <div className="mt-5 flex flex-col gap-3 sm:flex-row">
        <input
          value={nome}
          onChange={(event) => setNome(event.target.value)}
          placeholder={placeholder}
          className="premium-input"
        />
        <Button
          type="button"
          onClick={adicionar}
          disabled={isPending || !nome.trim() || Boolean(jaExiste && !inativo(jaExiste.status))}
          className="sm:w-auto"
        >
          <Plus className="h-4 w-4" />
          {jaExiste && inativo(jaExiste.status) ? "Ativar" : "Adicionar"}
        </Button>
      </div>

      {jaExiste ? (
        <p className="mt-2 text-xs text-amber-200">
          {inativo(jaExiste.status)
            ? `"${jaExiste.nome}" já existe, mas está inativo. Clique em Ativar para usar de novo.`
            : `"${jaExiste.nome}" já está na lista.`}
        </p>
      ) : null}
      {erroLista ? (
        <div className="mt-3 rounded-2xl border border-rose-400/20 bg-rose-400/10 px-4 py-3 text-sm text-rose-100">{erroLista}</div>
      ) : null}

      <button
        type="button"
        onClick={() => setListaAberta((aberta) => !aberta)}
        aria-expanded={listaAberta}
        className="mt-5 flex w-full items-center justify-between rounded-2xl border border-white/[0.10] bg-white/[0.04] px-4 py-3 text-sm font-semibold text-slate-200 transition hover:bg-white/[0.07]"
      >
        <span>
          {termo
            ? `${itensVisiveis.length} encontrado(s) para "${filtro.trim()}"`
            : listaAberta
              ? "Ocultar lista"
              : `Ver lista (${items.length})`}
        </span>
        <ChevronDown
          className={`h-4 w-4 transition-transform ${aberta ? "rotate-180" : ""}`}
        />
      </button>

      <div className={`mt-3 grid gap-3 ${aberta ? "" : "hidden"}`}>
        {itensVisiveis.length > 0 ? (
          (ordenacaoAutomatica ? ordenarPorNome(itensVisiveis) : itensVisiveis).map((item) => (
            <div
              key={item.id}
              className="flex flex-col gap-3 rounded-3xl border border-white/[0.08] bg-[#111827]/70 p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-white">
                  {item.nome}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {statusLabel}: {item.status}
                  {ordenacaoAutomatica
                    ? " · Ordem alfabética automática"
                    : ` · Ordem ${item.ordem || 0}`}
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                {onReativar && inativo(item.status) ? (
                  <button
                    type="button"
                    onClick={() => reativar(item.id)}
                    disabled={isPending && pendingId === item.id}
                    className="inline-flex items-center justify-center gap-2 rounded-2xl border border-emerald-400/20 bg-emerald-400/10 px-3 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-400/15 disabled:opacity-60"
                  >
                    <Eye className="h-4 w-4" />
                    Ativar
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => excluir(item.id)}
                  disabled={isPending && pendingId === item.id}
                  className="inline-flex items-center justify-center gap-2 rounded-2xl border border-rose-400/20 bg-rose-400/10 px-3 py-2 text-xs font-semibold text-rose-200 transition hover:bg-rose-400/15 disabled:opacity-60"
                >
                  <Trash2 className="h-4 w-4" />
                  Excluir
                </button>
              </div>
            </div>
          ))
        ) : (
          <div className="rounded-3xl border border-dashed border-white/[0.10] p-6 text-center text-sm text-slate-400">
            Nenhuma opção cadastrada. Use o botão de opções padrão ou adicione
            manualmente.
          </div>
        )}
      </div>
    </div>
  );
}

type ServicosListProps = {
  items: ProcedimentoServicoView[];
  procedimentosInteresse: CadastroAuxiliarView[];
  usos: Record<number, number>;
  filtro?: string;
};

function formatCurrencyInput(value: string) {
  const digits = value.replace(/\D/g, "");

  if (!digits) return "";

  const amount = Number(digits) / 100;

  return amount.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function parseCurrency(value: string) {
  const normalized = value.replace(/\./g, "").replace(",", ".");
  const parsed = Number(normalized);

  return Number.isFinite(parsed) ? parsed : 0;
}

function currencyFromNumber(value: number) {
  return Number(value || 0).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function ServicoCardEditor({
  item,
  usos,
  onExcluir,
  onVisibilidade,
  onRenomear,
}: {
  item: ProcedimentoServicoView;
  usos: number;
  onExcluir: (id: number) => void;
  onVisibilidade: (item: ProcedimentoServicoView, visivel: boolean) => void;
  onRenomear: (item: ProcedimentoServicoView, usos: number) => void;
}) {
  const oculto = item.status !== "Ativo";
  const [duracao, setDuracao] = useState(formatarDuracao(item.duracaoPadrao || 60));
  const [intervaloRetorno, setIntervaloRetorno] = useState(
    item.intervaloRetornoDias ? String(item.intervaloRetornoDias) : "",
  );
  const [prazoConsiderar, setPrazoConsiderar] = useState(
    item.prazoConsiderarRetornoDias ? String(item.prazoConsiderarRetornoDias) : "",
  );
  const [valor, setValor] = useState(currencyFromNumber(item.valorPadrao));
  const [custo, setCusto] = useState(currencyFromNumber(item.custoPadrao));
  const [respostaIa, setRespostaIa] = useState(item.respostaIa ?? "");
  const [salvo, setSalvo] = useState(false);
  const [isPending, startTransition] = useTransition();

  const valorNumero = parseCurrency(valor);
  const custoNumero = parseCurrency(custo);
  const margem = valorNumero - custoNumero;
  const margemPercentual =
    valorNumero > 0 ? (margem / valorNumero) * 100 : 0;

  function salvar() {
    setSalvo(false);
    startTransition(async () => {
      await atualizarProcedimentoServico({
        id: item.id,
        nome: item.nome,
        categoria: item.categoria || undefined,
        descricao: item.descricao || undefined,
        duracaoPadrao: interpretarDuracao(duracao),
        intervaloRetornoDias: intervaloRetorno.trim()
          ? Number(intervaloRetorno)
          : null,
        prazoConsiderarRetornoDias: prazoConsiderar.trim() ? Number(prazoConsiderar) : null,
        valorPadrao: valorNumero,
        custoPadrao: custoNumero,
        respostaIa,
        status: item.status,
        ordem: item.ordem,
      });
      setSalvo(true);
      window.setTimeout(() => setSalvo(false), 1600);
    });
  }

  return (
    <div className={`rounded-3xl border p-4 ${oculto ? "border-dashed border-white/[0.12] bg-[#111827]/40" : "border-white/[0.08] bg-[#111827]/70"}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-white">
            {item.nome}
            {oculto ? (
              <span className="ml-2 rounded-full bg-slate-500/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-300">Oculto</span>
            ) : null}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {usos > 0
              ? `Usado em ${usos} atendimento(s)/venda(s).`
              : "Ainda não usado em atendimentos."}{" "}
            {oculto ? "Não aparece nas listas de agendar." : "Configure preço, custo direto padrão e duração."}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onRenomear(item, usos)}
            disabled={isPending}
            title="Corrigir o nome"
            className="inline-flex items-center justify-center gap-1.5 rounded-2xl border border-white/[0.10] bg-white/[0.06] px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.10] disabled:opacity-60"
          >
            <Pencil className="h-4 w-4" />
            Editar nome
          </button>
          <button
            type="button"
            onClick={() => onVisibilidade(item, oculto)}
            disabled={isPending}
            title={oculto ? "Voltar a aparecer nas listas" : "Some das listas de agendar, mas mantém histórico e retornos"}
            className="inline-flex items-center justify-center gap-1.5 rounded-2xl border border-violet-400/20 bg-violet-400/10 px-3 py-2 text-xs font-semibold text-violet-200 transition hover:bg-violet-400/15 disabled:opacity-60"
          >
            {oculto ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
            {oculto ? "Mostrar de novo" : "Ocultar"}
          </button>
          {usos === 0 ? (
            <button
              type="button"
              onClick={() => onExcluir(item.id)}
              disabled={isPending}
              className="inline-flex items-center justify-center gap-1.5 rounded-2xl border border-rose-400/20 bg-rose-400/10 px-3 py-2 text-xs font-semibold text-rose-200 transition hover:bg-rose-400/15 disabled:opacity-60"
            >
              <Trash2 className="h-4 w-4" />
              Excluir
            </button>
          ) : null}
        </div>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="space-y-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Duração
          </span>
          <input
            value={duracao}
            onChange={(event) => setDuracao(event.target.value)}
            onBlur={() => setDuracao(formatarDuracao(interpretarDuracao(duracao)))}
            onFocus={(event) => event.currentTarget.select()}
            inputMode="decimal"
            placeholder="Ex: 6 horas"
            className="premium-input w-full"
          />
        </label>

        <label className="space-y-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Preço padrão
          </span>
          <div className="flex h-11 items-center overflow-hidden rounded-2xl border border-white/[0.10] bg-white/[0.06]">
            <span className="border-r border-white/[0.10] px-3 text-sm font-semibold text-slate-300">
              R$
            </span>
            <input
              value={valor}
              onChange={(event) =>
                setValor(formatCurrencyInput(event.target.value))
              }
              className="h-full min-w-0 flex-1 bg-transparent px-3 text-sm text-white outline-none"
            />
          </div>
        </label>

        <label className="space-y-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Custo por atendimento (material e tempo)
          </span>
          <div className="flex h-11 items-center overflow-hidden rounded-2xl border border-white/[0.10] bg-white/[0.06]">
            <span className="border-r border-white/[0.10] px-3 text-sm font-semibold text-slate-300">
              R$
            </span>
            <input
              value={custo}
              onChange={(event) =>
                setCusto(formatCurrencyInput(event.target.value))
              }
              className="h-full min-w-0 flex-1 bg-transparent px-3 text-sm text-white outline-none"
            />
          </div>
        </label>

        <label className="space-y-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Enviar lembrete após
          </span>
          <div className="flex h-11 items-center overflow-hidden rounded-2xl border border-white/[0.10] bg-white/[0.06]">
            <input
              type="number"
              min={0}
              max={3650}
              value={intervaloRetorno}
              onChange={(event) => setIntervaloRetorno(event.target.value)}
              placeholder="Ex: 90"
              className="h-full min-w-0 flex-1 bg-transparent px-3 text-sm text-white outline-none"
            />
            <span className="border-l border-white/[0.10] px-3 text-sm font-semibold text-slate-300">
              dias
            </span>
          </div>
          <span className="block text-[11px] leading-4 text-slate-500">
            Quando a cliente é chamada de volta pelo WhatsApp. Vazio = não chama.
          </span>
        </label>

        <label className="space-y-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Prazo para considerar retorno
          </span>
          <div className="flex h-11 items-center overflow-hidden rounded-2xl border border-white/[0.10] bg-white/[0.06]">
            <input
              type="number"
              min={0}
              max={3650}
              value={prazoConsiderar}
              onChange={(event) => setPrazoConsiderar(event.target.value)}
              placeholder={intervaloRetorno.trim() ? intervaloRetorno.trim() : "Ex: 90"}
              className="h-full min-w-0 flex-1 bg-transparent px-3 text-sm text-white outline-none"
            />
            <span className="border-l border-white/[0.10] px-3 text-sm font-semibold text-slate-300">
              dias
            </span>
          </div>
          <span className="block text-[11px] leading-4 text-slate-500">
            Só para medir no Painel do Dono quem voltou. Vazio = usa o do lembrete.
          </span>
        </label>
      </div>

      <label className="mt-3 block space-y-1.5">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          Resposta da atendente virtual (WhatsApp)
        </span>
        <textarea
          value={respostaIa}
          onChange={(event) => setRespostaIa(event.target.value)}
          rows={respostaIa ? 8 : 2}
          maxLength={3000}
          placeholder="Opcional. Cole aqui a mensagem que vocês mandam quando perguntam deste procedimento. Escreva {preço} onde vai o valor."
          className="w-full rounded-2xl border border-white/[0.10] bg-white/[0.06] px-3 py-2 text-sm text-white outline-none"
        />
        <span className="block text-[11px] leading-4 text-slate-500">
          A atendente manda esta mensagem quando perguntam deste procedimento. {"{preço}"} vira o valor da tabela acima.
        </span>
      </label>

      <div className="mt-3 flex flex-col gap-2 rounded-2xl border border-emerald-400/10 bg-emerald-400/5 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-slate-400">
          Margem padrão estimada:{" "}
          <strong className="text-emerald-300">
            {margem.toLocaleString("pt-BR", {
              style: "currency",
              currency: "BRL",
            })}
            {" "}({margemPercentual.toFixed(1).replace(".", ",")}%)
          </strong>
        </p>
        <Button
          type="button"
          onClick={salvar}
          disabled={isPending}
          className="sm:w-auto"
        >
          <Save className="h-4 w-4" />
          {isPending ? "Salvando..." : salvo ? "Salvo" : "Salvar"}
        </Button>
      </div>
    </div>
  );
}

function ServicosList({ items, procedimentosInteresse, usos, filtro = "" }: ServicosListProps) {
  const [procedimentoSelecionado, setProcedimentoSelecionado] = useState("");
  const [duracao, setDuracao] = useState("1 hora");
  const [valor, setValor] = useState("");
  const [custo, setCusto] = useState("");
  const [pendingId, setPendingId] = useState<number | null>(null);
  const [listaAberta, setListaAberta] = useState(false);
  const [ocultosAbertos, setOcultosAbertos] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const termo = textoBusca(filtro);
  const comBusca = termo ? items.filter((item) => textoBusca(item.nome).includes(termo)) : items;
  const ativos = comBusca.filter((item) => item.status === "Ativo");
  const ocultos = comBusca.filter((item) => item.status !== "Ativo");
  const aberta = listaAberta || termo.length > 0;
  const ocultosVisiveis = ocultosAbertos || (termo.length > 0 && ocultos.length > 0);

  function alterarVisibilidade(item: ProcedimentoServicoView, visivel: boolean) {
    if (
      !visivel &&
      !confirm(
        `Ocultar "${item.nome}"?\n\nEle some das listas de agendar, finalizar e vender. O histórico das clientes, os relatórios e os lembretes de retorno de quem já fez continuam funcionando. Dá para mostrar de novo quando quiser.`,
      )
    ) {
      return;
    }
    setAviso(null);
    setPendingId(item.id);
    startTransition(async () => {
      const resultado = await alterarVisibilidadeProcedimentoServico(item.id, visivel);
      if (!resultado.ok) setAviso(resultado.erro);
      setPendingId(null);
    });
  }

  function renomear(item: ProcedimentoServicoView, quantidade: number) {
    const novo = window.prompt(
      quantidade > 0
        ? `Novo nome para "${item.nome}".\n\nAtenção: os ${quantidade} atendimento(s) antigos continuam com o nome antigo. Use só para corrigir erro de digitação; para trocar de procedimento, crie um novo e oculte este.`
        : `Novo nome para "${item.nome}":`,
      item.nome,
    );
    if (novo === null || !novo.trim() || novo.trim() === item.nome) return;
    setAviso(null);
    setPendingId(item.id);
    startTransition(async () => {
      const resultado = await renomearProcedimentoServico(item.id, novo);
      if (!resultado.ok) setAviso(resultado.erro);
      setPendingId(null);
    });
  }

  const procedimentosAtivos = ordenarPorNome(
    procedimentosInteresse.filter((item) => item.status === "Ativo"),
  );
  const servicoJaExiste = items.some(
    (item) => item.nome.toLowerCase() === procedimentoSelecionado.toLowerCase(),
  );

  function adicionar() {
    const nome = procedimentoSelecionado.trim();
    if (!nome || servicoJaExiste) return;

    setAviso(null);
    startTransition(async () => {
      try {
        await criarProcedimentoServico({
          nome,
          duracaoPadrao: interpretarDuracao(duracao),
          valorPadrao: parseCurrency(valor),
          custoPadrao: parseCurrency(custo),
          status: "Ativo",
        });
      } catch {
        setAviso("Não foi possível adicionar. Se ele estiver em Procedimentos ocultos, use Mostrar de novo.");
        return;
      }
      setProcedimentoSelecionado("");
      setDuracao("1 hora");
      setValor("");
      setCusto("");
    });
  }

  function excluir(id: number) {
    if (
      !confirm(
        "Deseja excluir este serviço? Agendamentos antigos e vendas históricas manterão os dados já registrados.",
      )
    ) {
      return;
    }

    setAviso(null);
    setPendingId(id);
    startTransition(async () => {
      const resultado = await excluirProcedimentoServico(id);
      if (!resultado.ok) setAviso(resultado.erro);
      setPendingId(null);
    });
  }

  return (
    <div className="rounded-[2rem] border border-white/[0.10] bg-white/[0.05] p-5 xl:col-span-2">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 className="text-base font-semibold text-white">
            Serviços da agenda
          </h3>
          <p className="mt-1 text-sm leading-6 text-slate-400">
            Defina duração, preço de venda e custo direto padrão. O custo será
            copiado para o histórico no momento da venda, preservando a margem
            real mesmo que o cadastro seja alterado no futuro.
          </p>
        </div>
        <span className="w-fit rounded-full border border-white/[0.10] bg-white/[0.06] px-3 py-1 text-xs font-semibold text-slate-300">
          {ativos.length} ativos{ocultos.length > 0 ? ` · ${ocultos.length} ocultos` : ""}
        </span>
      </div>

      <div className="mt-5 grid gap-3 xl:grid-cols-[1.2fr_130px_160px_160px_auto]">
        <select
          value={procedimentoSelecionado}
          onChange={(event) => setProcedimentoSelecionado(event.target.value)}
          className="premium-input w-full"
        >
          <option value="">Selecione um procedimento</option>
          {procedimentosAtivos.map((procedimento) => (
            <option key={procedimento.id} value={procedimento.nome}>
              {procedimento.nome}
            </option>
          ))}
        </select>

        <input
          value={duracao}
          onChange={(event) => setDuracao(event.target.value)}
          onBlur={() => setDuracao(formatarDuracao(interpretarDuracao(duracao)))}
          onFocus={(event) => event.currentTarget.select()}
          inputMode="decimal"
          placeholder="Ex: 6 horas"
          aria-label="Duração padrão do serviço"
          className="premium-input w-full"
        />

        <div className="flex h-11 items-center overflow-hidden rounded-2xl border border-white/[0.10] bg-white/[0.06]">
          <span className="border-r border-white/[0.10] px-3 text-sm font-semibold text-slate-300">
            Venda R$
          </span>
          <input
            value={valor}
            onChange={(event) =>
              setValor(formatCurrencyInput(event.target.value))
            }
            placeholder="0,00"
            className="h-full min-w-0 flex-1 bg-transparent px-3 text-sm text-white outline-none placeholder:text-slate-500"
          />
        </div>

        <div className="flex h-11 items-center overflow-hidden rounded-2xl border border-white/[0.10] bg-white/[0.06]">
          <span className="border-r border-white/[0.10] px-3 text-sm font-semibold text-slate-300">
            Custo/atend. R$
          </span>
          <input
            value={custo}
            title="Custo por atendimento: material e tempo (ex.: 40,00 na limpeza)"
            onChange={(event) =>
              setCusto(formatCurrencyInput(event.target.value))
            }
            placeholder="0,00"
            className="h-full min-w-0 flex-1 bg-transparent px-3 text-sm text-white outline-none placeholder:text-slate-500"
          />
        </div>

        <Button
          type="button"
          onClick={adicionar}
          disabled={isPending || !procedimentoSelecionado || servicoJaExiste}
          className="xl:w-auto"
        >
          <Plus className="h-4 w-4" />
          Adicionar
        </Button>
      </div>

      {servicoJaExiste ? (
        <div className="mt-3 rounded-2xl border border-amber-400/20 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">
          {items.some(
            (item) =>
              item.status !== "Ativo" &&
              item.nome.toLowerCase() === procedimentoSelecionado.toLowerCase(),
          )
            ? "Este procedimento já existe, mas está oculto. Abra \"Procedimentos ocultos\" abaixo e clique em Mostrar de novo."
            : "Este procedimento já está configurado como serviço da agenda. Atualize preço e custo no cartão existente abaixo."}
        </div>
      ) : null}

      <button
        type="button"
        onClick={() => setListaAberta((aberta) => !aberta)}
        aria-expanded={listaAberta}
        className="mt-5 flex w-full items-center justify-between rounded-2xl border border-white/[0.10] bg-white/[0.04] px-4 py-3 text-sm font-semibold text-slate-200 transition hover:bg-white/[0.07]"
      >
        <span>
          {termo
            ? `${ativos.length} serviço(s) encontrado(s) para "${filtro.trim()}"`
            : listaAberta
              ? "Fechar lista"
              : `Ver serviços (${ativos.length})`}
        </span>
        <ChevronDown
          className={`h-4 w-4 transition-transform ${aberta ? "rotate-180" : ""}`}
        />
      </button>

      <div
        className={`mt-3 grid gap-3 xl:grid-cols-2 ${aberta ? "" : "hidden"}`}
      >
        {ativos.length > 0 ? (
          ordenarPorNome(ativos).map((item) => (
            <ServicoCardEditor
              key={item.id}
              item={item}
              usos={usos[item.id] ?? 0}
              onExcluir={excluir}
              onVisibilidade={alterarVisibilidade}
              onRenomear={renomear}
            />
          ))
        ) : (
          <div className="rounded-3xl border border-dashed border-white/[0.10] p-6 text-center text-sm text-slate-400 xl:col-span-2">
            Nenhum serviço cadastrado. Crie primeiro os procedimentos de
            interesse e depois vincule os serviços da agenda.
          </div>
        )}
      </div>

      {ocultos.length > 0 ? (
        <>
          <button
            type="button"
            onClick={() => setOcultosAbertos((aberta) => !aberta)}
            aria-expanded={ocultosAbertos}
            className="mt-3 flex w-full items-center justify-between rounded-2xl border border-dashed border-white/[0.12] px-4 py-3 text-sm font-semibold text-slate-400 transition hover:bg-white/[0.04]"
          >
            <span>
              {ocultosAbertos ? "Fechar procedimentos ocultos" : `Procedimentos ocultos (${ocultos.length})`}
            </span>
            <ChevronDown className={`h-4 w-4 transition-transform ${ocultosVisiveis ? "rotate-180" : ""}`} />
          </button>
          <div className={`mt-3 grid gap-3 xl:grid-cols-2 ${ocultosVisiveis ? "" : "hidden"}`}>
            {ordenarPorNome(ocultos).map((item) => (
              <ServicoCardEditor
                key={item.id}
                item={item}
                usos={usos[item.id] ?? 0}
                onExcluir={excluir}
                onVisibilidade={alterarVisibilidade}
                onRenomear={renomear}
              />
            ))}
          </div>
        </>
      ) : null}

      {aviso ? (
        <div className="mt-3 rounded-2xl border border-amber-400/20 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">{aviso}</div>
      ) : null}

      {pendingId ? (
        <p className="mt-3 text-xs text-slate-500">Atualizando serviço...</p>
      ) : null}
    </div>
  );
}

export default function ConfiguracoesClient({
  configuracao,
  origens,
  procedimentosInteresse,
  servicos,
  usosServicos = {},
  anamneseModelos,
  motivosPerda,
  numerosIgnorados = [],
  atendenteVirtual,
  whatsappDono,
  ofereceHoje,
}: Props) {
  const [activeTab, setActiveTab] = useState<ConfiguracoesTab>("clinica");
  // Busca dos cadastros auxiliares (origens, interesses, motivos, servicos).
  const [buscaAuxiliar, setBuscaAuxiliar] = useState("");
  const [form, setForm] = useState<SalvarConfiguracaoInput>(() =>
    buildInitialForm(configuracao),
  );
  const [horariosAgenda, setHorariosAgenda] = useState<HorariosAgendaForm>(() =>
    parseHorariosAgenda(configuracao.horarioAtendimento),
  );
  const [isPending, startTransition] = useTransition();
  const [saved, setSaved] = useState(false);

  const perfilCompleto = useMemo(() => {
    const checks = [
      form.nome,
      form.whatsapp,
      form.email,
      form.endereco,
      form.responsavelTecnico,
      form.horarioAtendimento,
    ];
    return Math.round(
      (checks.filter((item) => String(item || "").trim()).length /
        checks.length) *
        100,
    );
  }, [form]);

  function handleChange(name: keyof SalvarConfiguracaoInput, value: string) {
    setSaved(false);
    setForm((current) => ({
      ...current,
      [name]: [
        "intervaloAgenda",
        "intervaloEntreAtendimentos",
        "antecedenciaLembrete",
        "toleranciaAtraso",
        "sinalPadrao",
      ].includes(name)
        ? toNumber(value)
        : value,
    }));
  }

  function handleHorarioAgendaChange(
    campo: keyof HorariosAgendaForm,
    value: string | boolean | number[],
  ) {
    setSaved(false);

    setHorariosAgenda((current) => {
      const next = {
        ...current,
        [campo]: value,
      } as HorariosAgendaForm;

      setForm((formAtual) => ({
        ...formAtual,
        horarioAtendimento: serializarHorariosAgenda(next),
      }));

      return next;
    });
  }


  function toggleDiaAlmoco(dia: number) {
    const dias = horariosAgenda.almocoDias.includes(dia)
      ? horariosAgenda.almocoDias.filter((item) => item !== dia)
      : [...horariosAgenda.almocoDias, dia];

    handleHorarioAgendaChange("almocoDias", dias);
  }

  function handleSubmit(
    event?:
      React.FormEvent<HTMLFormElement> | React.MouseEvent<HTMLButtonElement>,
  ) {
    event?.preventDefault();
    setSaved(false);

    startTransition(async () => {
      await salvarConfiguracaoClinica(form);
      setSaved(true);
    });
  }

  return (
    <div className="app-mobile-safe space-y-6 pb-4 sm:pb-6">
      <section className="overflow-hidden rounded-[2rem] border border-white/[0.10] bg-white/[0.06] shadow-2xl shadow-black/20">
        <div className="relative p-5 sm:p-7 lg:p-8">
          <div className="pointer-events-none absolute right-0 top-0 h-60 w-60 rounded-full bg-violet-500/10 blur-3xl" />
          <div className="relative flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
            <div className="flex items-start gap-4">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-3xl bg-gradient-to-br from-violet-500 via-fuchsia-500 to-rose-400 text-lg font-bold text-white shadow-lg shadow-violet-950/30">
                {form.logoUrl ? (
                  <ImageIcon className="h-6 w-6" />
                ) : (
                  getInitials(form.nome)
                )}
              </div>
              <div>
                <div className="inline-flex items-center gap-2 rounded-full border border-violet-300/20 bg-violet-400/10 px-3 py-1 text-xs font-semibold text-violet-200">
                  <Settings2 className="h-3.5 w-3.5" /> Central operacional
                </div>
                <h1 className="mt-3 text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                  Configurações Premium
                </h1>
                <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-400">
                  Centralize dados da clínica, agenda, identidade e modelos de
                  mensagem usados pelo ERP.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:min-w-[22rem]">
              <InfoCard
                icon={ShieldCheck}
                label="Perfil"
                value={`${perfilCompleto}% completo`}
              />
              <InfoCard
                icon={Clock3}
                label="Agenda"
                value={`${form.intervaloAgenda} min`}
              />
              <InfoCard
                icon={MessageCircle}
                label="Lembrete"
                value={`${form.antecedenciaLembrete}h antes`}
              />
              <InfoCard
                icon={Sparkles}
                label="Tema"
                value={form.corPrincipal}
              />
            </div>
          </div>
        </div>
      </section>

      <div className="grid gap-6 xl:grid-cols-[18rem_minmax(0,1fr)]">
        <aside className="rounded-[2rem] border border-white/[0.10] bg-white/[0.06] p-3 shadow-xl shadow-black/10 xl:sticky xl:top-24 xl:self-start">
          <div className="grid gap-2 sm:grid-cols-4 xl:grid-cols-1">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.key;

              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  className={`flex items-center gap-3 rounded-2xl px-4 py-3 text-left text-sm font-semibold transition ${
                    active
                      ? "bg-white/[0.12] text-white shadow-lg shadow-black/10 ring-1 ring-white/[0.10]"
                      : "text-slate-400 hover:bg-white/[0.07] hover:text-white"
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 ${active ? "text-violet-200" : "text-slate-500"}`}
                  />
                  {tab.label}
                </button>
              );
            })}
          </div>
        </aside>

        <div className="space-y-6">
          {activeTab === "clinica" && (
            <section className="rounded-[2rem] border border-white/[0.10] bg-white/[0.06] p-5 shadow-xl shadow-black/10 sm:p-6">
              <div className="mb-6 flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-violet-400/10 text-violet-200">
                  <Building2 className="h-4 w-4" />
                </span>
                <div>
                  <h2 className="text-lg font-semibold text-white">
                    Dados da clínica
                  </h2>
                  <p className="text-sm text-slate-400">
                    Informações comerciais e institucionais do Studio Realçar.
                  </p>
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <Field
                  label="Nome fantasia"
                  name="nome"
                  value={form.nome}
                  onChange={handleChange}
                />
                <Field
                  label="Razão social"
                  name="razaoSocial"
                  value={form.razaoSocial || ""}
                  onChange={handleChange}
                />
                <Field
                  label="CNPJ"
                  name="cnpj"
                  value={form.cnpj || ""}
                  placeholder="00.000.000/0000-00"
                  onChange={handleChange}
                />
                <Field
                  label="Responsável técnico"
                  name="responsavelTecnico"
                  value={form.responsavelTecnico || ""}
                  onChange={handleChange}
                />
                <Field
                  label="Registro profissional"
                  name="registroProfissional"
                  value={form.registroProfissional || ""}
                  onChange={handleChange}
                />
                <Field
                  label="Especialidade principal"
                  name="especialidadePrincipal"
                  value={form.especialidadePrincipal || ""}
                  onChange={handleChange}
                />
                <Field
                  label="Telefone"
                  name="telefone"
                  value={form.telefone || ""}
                  onChange={handleChange}
                />
                <Field
                  label="WhatsApp principal"
                  name="whatsapp"
                  value={form.whatsapp || ""}
                  placeholder="11999999999"
                  onChange={handleChange}
                />
                <Field
                  label="E-mail"
                  name="email"
                  value={form.email || ""}
                  type="email"
                  onChange={handleChange}
                />
                <Field
                  label="Site"
                  name="site"
                  value={form.site || ""}
                  type="url"
                  placeholder="https://..."
                  onChange={handleChange}
                />
                <Field
                  label="Instagram"
                  name="instagram"
                  value={form.instagram || ""}
                  placeholder="@studiorealcar"
                  onChange={handleChange}
                />
                <Field
                  label="CEP"
                  name="cep"
                  value={form.cep || ""}
                  onChange={handleChange}
                />
                <Field
                  label="Endereço"
                  name="endereco"
                  value={form.endereco || ""}
                  onChange={handleChange}
                />
                <Field
                  label="Bairro"
                  name="bairro"
                  value={form.bairro || ""}
                  onChange={handleChange}
                />
                <Field
                  label="Cidade"
                  name="cidade"
                  value={form.cidade || ""}
                  onChange={handleChange}
                />
                <Field
                  label="Estado"
                  name="estado"
                  value={form.estado || ""}
                  placeholder="SP"
                  onChange={handleChange}
                />
              </div>
            </section>
          )}

          {activeTab === "agenda" && (
            <section className="rounded-[2rem] border border-white/[0.10] bg-white/[0.06] p-5 shadow-xl shadow-black/10 sm:p-6">
              <div className="mb-6 flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-sky-400/10 text-sky-200">
                  <CalendarClock className="h-4 w-4" />
                </span>
                <div>
                  <h2 className="text-lg font-semibold text-white">
                    Agenda e operação
                  </h2>
                  <p className="text-sm text-slate-400">
                    Parâmetros usados para organização dos atendimentos.
                  </p>
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="grid gap-3 rounded-3xl border border-white/[0.10] bg-[#111827]/45 p-4 md:col-span-2">
                  <div>
                    <p className="text-sm font-semibold text-white">
                      Horários de atendimento
                    </p>
                    <p className="mt-1 text-xs leading-5 text-slate-400">
                      Defina o primeiro e o último horário em que um atendimento pode começar.
                    </p>
                  </div>

                  <div className="grid gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.04] p-4 sm:grid-cols-[1fr_160px_160px] sm:items-end">
                    <div>
                      <p className="text-sm font-semibold text-slate-200">
                        Segunda a sexta
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        Atendimento regular
                      </p>
                    </div>

                    <label className="grid gap-2 text-sm text-slate-300">
                      <span className="font-medium">Abertura</span>
                      <input
                        type="time"
                        value={horariosAgenda.semanaAbertura}
                        onChange={(event) =>
                          handleHorarioAgendaChange(
                            "semanaAbertura",
                            event.target.value,
                          )
                        }
                        className="h-11 rounded-2xl border border-white/[0.10] bg-white/[0.06] px-4 text-sm text-white outline-none transition focus:border-violet-300/40 focus:ring-4 focus:ring-violet-500/10"
                      />
                    </label>

                    <label className="grid gap-2 text-sm text-slate-300">
                      <span className="font-medium">Último início</span>
                      <input
                        type="time"
                        value={horariosAgenda.semanaFechamento}
                        onChange={(event) =>
                          handleHorarioAgendaChange(
                            "semanaFechamento",
                            event.target.value,
                          )
                        }
                        className="h-11 rounded-2xl border border-white/[0.10] bg-white/[0.06] px-4 text-sm text-white outline-none transition focus:border-violet-300/40 focus:ring-4 focus:ring-violet-500/10"
                      />
                    </label>
                  </div>

                  <div className="grid gap-3 rounded-2xl border border-violet-400/15 bg-violet-400/[0.05] p-4 sm:grid-cols-[1fr_160px_160px] sm:items-end">
                    <div>
                      <label className="inline-flex cursor-pointer items-center gap-3">
                        <input
                          type="checkbox"
                          checked={horariosAgenda.sabadoAtivo}
                          onChange={(event) =>
                            handleHorarioAgendaChange(
                              "sabadoAtivo",
                              event.target.checked,
                            )
                          }
                          className="h-4 w-4 rounded border-white/20 accent-violet-500"
                        />
                        <span>
                          <span className="block text-sm font-semibold text-white">
                            Sábado
                          </span>
                          <span className="mt-1 block text-xs text-slate-400">
                            Marque para permitir agendamentos aos sábados
                          </span>
                        </span>
                      </label>
                    </div>

                    <label className="grid gap-2 text-sm text-slate-300">
                      <span className="font-medium">Abertura</span>
                      <input
                        type="time"
                        value={horariosAgenda.sabadoAbertura}
                        disabled={!horariosAgenda.sabadoAtivo}
                        onChange={(event) =>
                          handleHorarioAgendaChange(
                            "sabadoAbertura",
                            event.target.value,
                          )
                        }
                        className="h-11 rounded-2xl border border-white/[0.10] bg-white/[0.06] px-4 text-sm text-white outline-none transition disabled:cursor-not-allowed disabled:opacity-40 focus:border-violet-300/40 focus:ring-4 focus:ring-violet-500/10"
                      />
                    </label>

                    <label className="grid gap-2 text-sm text-slate-300">
                      <span className="font-medium">Último início</span>
                      <input
                        type="time"
                        value={horariosAgenda.sabadoFechamento}
                        disabled={!horariosAgenda.sabadoAtivo}
                        onChange={(event) =>
                          handleHorarioAgendaChange(
                            "sabadoFechamento",
                            event.target.value,
                          )
                        }
                        className="h-11 rounded-2xl border border-white/[0.10] bg-white/[0.06] px-4 text-sm text-white outline-none transition disabled:cursor-not-allowed disabled:opacity-40 focus:border-violet-300/40 focus:ring-4 focus:ring-violet-500/10"
                      />
                    </label>
                  </div>

                  <div className="grid gap-4 rounded-2xl border border-amber-300/15 bg-amber-300/[0.04] p-4 md:grid-cols-[1fr_160px_160px] md:items-end">
                    <div>
                      <label className="inline-flex cursor-pointer items-start gap-3">
                        <input
                          type="checkbox"
                          checked={horariosAgenda.almocoAtivo}
                          onChange={(event) =>
                            handleHorarioAgendaChange(
                              "almocoAtivo",
                              event.target.checked,
                            )
                          }
                          className="mt-0.5 h-4 w-4 rounded border-white/20 accent-amber-400"
                        />
                        <span>
                          <span className="block text-sm font-semibold text-white">
                            Faixa visual de almoço
                          </span>
                          <span className="mt-1 block text-xs leading-5 text-slate-400">
                            Apenas destaca a agenda. Não bloqueia nem impede agendamentos.
                          </span>
                        </span>
                      </label>
                    </div>

                    <label className="grid gap-2 text-sm text-slate-300">
                      <span className="font-medium">Início</span>
                      <input
                        type="time"
                        value={horariosAgenda.almocoInicio}
                        disabled={!horariosAgenda.almocoAtivo}
                        onChange={(event) =>
                          handleHorarioAgendaChange(
                            "almocoInicio",
                            event.target.value,
                          )
                        }
                        className="h-11 rounded-2xl border border-white/[0.10] bg-white/[0.06] px-4 text-sm text-white outline-none transition disabled:cursor-not-allowed disabled:opacity-40 focus:border-amber-300/40 focus:ring-4 focus:ring-amber-500/10"
                      />
                    </label>

                    <label className="grid gap-2 text-sm text-slate-300">
                      <span className="font-medium">Fim</span>
                      <input
                        type="time"
                        value={horariosAgenda.almocoFim}
                        disabled={!horariosAgenda.almocoAtivo}
                        onChange={(event) =>
                          handleHorarioAgendaChange(
                            "almocoFim",
                            event.target.value,
                          )
                        }
                        className="h-11 rounded-2xl border border-white/[0.10] bg-white/[0.06] px-4 text-sm text-white outline-none transition disabled:cursor-not-allowed disabled:opacity-40 focus:border-amber-300/40 focus:ring-4 focus:ring-amber-500/10"
                      />
                    </label>

                    <div className="md:col-span-3">
                      <p className="mb-2 text-xs font-medium text-slate-400">
                        Dias em que a faixa deve aparecer
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {[
                          [1, "Seg"],
                          [2, "Ter"],
                          [3, "Qua"],
                          [4, "Qui"],
                          [5, "Sex"],
                          [6, "Sáb"],
                        ].map(([dia, label]) => {
                          const ativo = horariosAgenda.almocoDias.includes(
                            Number(dia),
                          );

                          return (
                            <button
                              key={String(dia)}
                              type="button"
                              disabled={!horariosAgenda.almocoAtivo}
                              onClick={() => toggleDiaAlmoco(Number(dia))}
                              className={`h-9 min-w-12 rounded-xl border px-3 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-40 ${
                                ativo
                                  ? "border-amber-300/40 bg-amber-300/15 text-amber-100"
                                  : "border-white/[0.10] bg-white/[0.04] text-slate-400 hover:bg-white/[0.07]"
                              }`}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-3 text-xs leading-5 text-slate-400">
                    O último horário representa o início do atendimento. Um procedimento iniciado nesse horário pode terminar depois. Domingo permanece fechado.
                  </div>
                </div>
                <Field
                  label="Intervalo da grade de horários"
                  name="intervaloAgenda"
                  value={form.intervaloAgenda}
                  type="number"
                  min={5}
                  onChange={handleChange}
                />
                <Field
                  label="Intervalo entre atendimentos"
                  name="intervaloEntreAtendimentos"
                  value={form.intervaloEntreAtendimentos}
                  type="number"
                  min={0}
                  onChange={handleChange}
                />
                <Field
                  label="Lembrete manual padrão"
                  name="antecedenciaLembrete"
                  value={form.antecedenciaLembrete}
                  type="number"
                  min={0}
                  onChange={handleChange}
                />
                <Field
                  label="Tolerância de atraso"
                  name="toleranciaAtraso"
                  value={form.toleranciaAtraso}
                  type="number"
                  min={0}
                  onChange={handleChange}
                />
                <Field
                  label="Sinal padrão (R$)"
                  name="sinalPadrao"
                  value={form.sinalPadrao ?? 30}
                  type="number"
                  min={0}
                  onChange={handleChange}
                />
                <Field
                  label="Impostos da Meta sobre anúncios (%)"
                  name="metaImpostoPercentual"
                  value={String(form.metaImpostoPercentual ?? "12,15")}
                  placeholder="12,15"
                  onChange={handleChange}
                />
                <Field
                  label="Ajuste/impostos do Google Ads (%) · a partir de 01/01/2027"
                  name="googleImpostoPercentual"
                  value={String(form.googleImpostoPercentual ?? "2,9")}
                  placeholder="2,9"
                  onChange={handleChange}
                />
                <Field
                  label="Moeda"
                  name="moeda"
                  value={form.moeda}
                  onChange={handleChange}
                />
                <Field
                  label="Timezone"
                  name="timezone"
                  value={form.timezone}
                  onChange={handleChange}
                />
              </div>

              <div className="mt-5 rounded-3xl border border-white/[0.10] bg-[#111827]/60 p-4 text-sm leading-6 text-slate-400">
                O intervalo da agenda e a antecedência do lembrete já ficam
                preparados para a futura agenda diária/semanal e para
                automações.
              </div>
            </section>
          )}

          {activeTab === "mensagens" && (
            <section className="rounded-[2rem] border border-white/[0.10] bg-white/[0.06] p-5 shadow-xl shadow-black/10 sm:p-6">
              <div className="mb-6 flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-400/10 text-emerald-200">
                  <MessageCircle className="h-4 w-4" />
                </span>
                <div>
                  <h2 className="text-lg font-semibold text-white">
                    Modelos de WhatsApp manual
                  </h2>
                  <p className="text-sm text-slate-400">
                    Textos base para copiar ou abrir no WhatsApp sem custo de
                    API.
                  </p>
                </div>
              </div>

              <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
                <div className="space-y-4">
                  <TextArea
                    label="Mensagem de confirmação"
                    name="mensagemConfirmacao"
                    value={form.mensagemConfirmacao || ""}
                    rows={4}
                    onChange={handleChange}
                  />
                  <TextArea
                    label="Mensagem de lembrete"
                    name="mensagemLembrete"
                    value={form.mensagemLembrete || ""}
                    rows={4}
                    onChange={handleChange}
                  />
                  <TextArea
                    label="Mensagem de retorno"
                    name="mensagemRetorno"
                    value={form.mensagemRetorno || ""}
                    rows={4}
                    onChange={handleChange}
                  />
                  <TextArea
                    label="Assinatura padrão"
                    name="assinaturaMensagem"
                    value={form.assinaturaMensagem || ""}
                    rows={3}
                    placeholder="Studio Realçar · Clínica de Estética"
                    onChange={handleChange}
                  />
                  <TextArea
                    label="Política de cancelamento"
                    name="politicaCancelamento"
                    value={form.politicaCancelamento || ""}
                    rows={4}
                    onChange={handleChange}
                  />
                </div>

                <div className="space-y-4">
                  <MessagePreview
                    title="Confirmação"
                    value={form.mensagemConfirmacao || defaultConfirmacao}
                    clinicName={form.nome}
                  />
                  <MessagePreview
                    title="Lembrete"
                    value={form.mensagemLembrete || defaultLembrete}
                    clinicName={form.nome}
                  />
                  <div className="rounded-3xl border border-white/[0.10] bg-white/[0.05] p-4 text-xs leading-5 text-slate-400">
                    Variáveis disponíveis:{" "}
                    <span className="text-slate-200">{"{cliente}"}</span>,{" "}
                    <span className="text-slate-200">{"{clinica}"}</span>,{" "}
                    <span className="text-slate-200">{"{data}"}</span> e{" "}
                    <span className="text-slate-200">{"{hora}"}</span>.
                  </div>
                </div>
              </div>
            </section>
          )}
          {activeTab === "mensagens" && atendenteVirtual && ofereceHoje !== undefined ? (
            <OferecerHoje inicial={ofereceHoje} />
          ) : null}
          {activeTab === "mensagens" && atendenteVirtual ? <AtendenteVirtual dados={atendenteVirtual} /> : null}
          {activeTab === "mensagens" && whatsappDono ? <WhatsappDonoAlertas dados={whatsappDono} /> : null}

          {activeTab === "identidade" && (
            <section className="rounded-[2rem] border border-white/[0.10] bg-white/[0.06] p-5 shadow-xl shadow-black/10 sm:p-6">
              <div className="mb-6 flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-fuchsia-400/10 text-fuchsia-200">
                  <Palette className="h-4 w-4" />
                </span>
                <div>
                  <h2 className="text-lg font-semibold text-white">
                    Identidade e preferências
                  </h2>
                  <p className="text-sm text-slate-400">
                    Base para personalização visual e dados internos.
                  </p>
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <Field
                  label="URL da logo"
                  name="logoUrl"
                  value={form.logoUrl || ""}
                  type="url"
                  placeholder="https://..."
                  onChange={handleChange}
                />
                <Field
                  label="Cor principal"
                  name="corPrincipal"
                  value={form.corPrincipal}
                  placeholder="violet"
                  onChange={handleChange}
                />
              </div>
              <div className="mt-4">
                <TextArea
                  label="Observações internas"
                  name="observacoesInternas"
                  value={form.observacoesInternas || ""}
                  rows={5}
                  onChange={handleChange}
                />
              </div>

              <div className="mt-5 grid gap-4 md:grid-cols-3">
                <InfoCard
                  icon={Mail}
                  label="E-mail"
                  value={form.email || "Não informado"}
                />
                <InfoCard
                  icon={Phone}
                  label="Contato"
                  value={form.whatsapp || form.telefone || "Não informado"}
                />
                <InfoCard
                  icon={MapPin}
                  label="Cidade"
                  value={
                    [form.cidade, form.estado].filter(Boolean).join(" - ") ||
                    "Não informado"
                  }
                />
              </div>
            </section>
          )}

          {activeTab === "auxiliares" && (
            <section className="rounded-[2rem] border border-white/[0.10] bg-white/[0.06] p-5 shadow-xl shadow-black/10 sm:p-6">
              <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-cyan-400/10 text-cyan-200">
                    <ListChecks className="h-4 w-4" />
                  </span>
                  <div>
                    <h2 className="text-lg font-semibold text-white">
                      Cadastros auxiliares
                    </h2>
                    <p className="text-sm text-slate-400">
                      Gerencie as opções usadas nos campos selecionáveis do ERP
                      sem alterar código.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button asChild variant="destructive">
                    <Link href="/configuracoes/implantacao">
                      <ShieldCheck className="h-4 w-4" />
                      Preparar início oficial
                    </Link>
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      startTransition(async () => {
                        await criarCadastrosAuxiliaresPadrao();
                      });
                    }}
                  >
                    <Sparkles className="h-4 w-4" />
                    Criar opções padrão
                  </Button>
                </div>
              </div>

              <div className="relative mb-5">
                <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={buscaAuxiliar}
                  onChange={(evento) => setBuscaAuxiliar(evento.target.value)}
                  placeholder="Buscar serviço, procedimento, origem ou motivo (ex.: limpeza)"
                  className="h-12 w-full rounded-2xl border border-white/[0.12] bg-white/[0.06] pl-11 pr-4 text-sm text-white outline-none focus:border-violet-400"
                />
              </div>

              <div className="grid gap-5 xl:grid-cols-2">
                <AuxiliarList
                  filtro={buscaAuxiliar}
                  title="Origens de cliente"
                  description="Opções do campo Origem no cadastro do cliente, como indicação, Google Ads ou busca orgânica."
                  items={origens}
                  placeholder="Ex: Evento presencial"
                  statusLabel="Status"
                  onCreate={(nome) =>
                    criarOrigemCliente({ nome, status: "Ativa" })
                  }
                  onDelete={excluirOrigemCliente}
                  onReativar={(id) => reativarCadastroAuxiliar("origem", id)}
                />

                <AuxiliarList
                  filtro={buscaAuxiliar}
                  title="Procedimentos de interesse"
                  description="Opções comerciais usadas no primeiro cadastro do cliente antes do procedimento clínico realizado."
                  items={procedimentosInteresse}
                  placeholder="Ex: Harmonização facial"
                  statusLabel="Status"
                  ordenacaoAutomatica
                  onCreate={(nome) =>
                    criarProcedimentoInteresse({ nome, status: "Ativo" })
                  }
                  onReativar={(id) => reativarCadastroAuxiliar("interesse", id)}
                  onDelete={excluirProcedimentoInteresse}
                />

                <AuxiliarList
                  filtro={buscaAuxiliar}
                  title="Motivos de perda de oportunidade"
                  description="Opções que aparecem ao encerrar uma oportunidade perdida no funil. Cadastre os motivos que realmente acontecem no seu dia a dia."
                  items={motivosPerda}
                  placeholder="Ex: Cliente não chamou"
                  statusLabel="Status"
                  onCreate={(nome) => criarMotivoPerda({ nome, status: "Ativo" })}
                  onDelete={excluirMotivoPerda}
                  onReativar={(id) => reativarCadastroAuxiliar("motivo", id)}
                />

                <NumerosIgnorados itens={numerosIgnorados} />

                <ServicosList
                  filtro={buscaAuxiliar}
                  items={servicos}
                  procedimentosInteresse={procedimentosInteresse}
                  usos={usosServicos}
                />
              </div>

              <div className="mt-5 rounded-3xl border border-amber-400/20 bg-amber-400/10 p-4 text-sm leading-6 text-amber-100">
                Procedimento de interesse é usado para marketing e triagem
                inicial. Serviços da agenda são usados para duração padrão,
                valor previsto e bloqueio automático de horário.
              </div>

              <ImportarClientesSection />
            </section>
          )}

          {activeTab === "anamnese" && (
            <AnamneseConfigSection
              modelos={anamneseModelos}
              servicos={servicos}
            />
          )}

          <div className="rounded-3xl border border-white/[0.10] bg-[#151a2a]/92 p-3 shadow-2xl shadow-black/30 backdrop-blur-2xl lg:sticky lg:bottom-5 lg:z-10">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-3 text-sm text-slate-400">
                {saved ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-300" />
                ) : (
                  <Settings2 className="h-4 w-4 text-slate-500" />
                )}
                <span>
                  {saved
                    ? "Configurações salvas com sucesso."
                    : "Revise os dados antes de salvar."}
                </span>
              </div>
              <Button
                type="button"
                onClick={handleSubmit}
                disabled={isPending}
                className="w-full sm:w-auto"
              >
                <Save className="h-4 w-4" />
                {isPending ? "Salvando..." : "Salvar configurações"}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
