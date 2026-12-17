/* eslint-disable react-hooks/set-state-in-effect */
"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  BadgeCheck,
  CalendarClock,
  CalendarX2,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  ExternalLink,
  MessageCircle,
  Pencil,
  Phone,
  Repeat2,
  Trash2,
  UserRound,
  X,
  Sparkles,
  BellOff,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import {
  cancelarSerieAgendamento,
  excluirAgendamento,
} from "@/actions/agendamento.actions";
import RegistrarEvolucaoPendenteModal from "@/components/atendimento/RegistrarEvolucaoPendenteModal";
import { Button } from "@/components/ui/button";
import {
  getReadableTextColor,
  normalizeAgendaColor,
  withAlpha,
} from "@/lib/color-contrast";

import AvisoSinalPago from "@/components/pacotes/AvisoSinalPago";
import {
  lerProcedimentosExtras,
  nomesComExtras,
  somaValorExtras,
} from "@/lib/procedimentos-extras";
import { FecharPacoteCard } from "@/components/pacotes/PacotesNaAgenda";
import AvisoPresenteAniversario, {
  type PresenteAniversarioAviso,
} from "@/components/aniversario/AvisoPresenteAniversario";
import AvisoPacoteAberto, {
  type PacoteParaAviso,
} from "@/components/pacotes/AvisoPacoteAberto";

import AnamneseAtendimentoModal from "./AnamneseAtendimentoModal";
import DesmarcarAgendamentoModal from "./DesmarcarAgendamentoModal";
import { confirmarPreReserva } from "@/actions/pre-reserva.actions";
import { mensagemErroAcao } from "@/lib/erro-acao";
import ClienteQuickEditModal from "./ClienteQuickEditModal";

export type ClienteAtendimentoDetalhes = {
  id: number;
  nome: string;
  // De onde veio (vazio = mostra "Origem nao informada" ao finalizar).
  origem?: string | null;
  telefone: string;
  whatsapp: string | null;
  cpf: string | null;
  nascimento: string | null;
  cep: string | null;
  logradouro: string | null;
  numero: string | null;
  complemento: string | null;
  bairro: string | null;
  cidade: string | null;
  estado: string | null;
  enderecoOriginal: string | null;
  responsavelNome: string | null;
  responsavelTelefone: string | null;
  responsavelParentesco: string | null;
  contatoConfiancaNome: string | null;
  contatoConfiancaTelefone: string | null;
  contatoConfiancaVinculo: string | null;
  contatoConfiancaAutorizado: boolean;
  observacoes: string | null;
};

export type AppointmentDetails = {
  id: number;
  /** Desmarcado "Avisar a cliente pelo WhatsApp". */
  semMensagemAutomatica?: boolean;
  /** Cliente nunca atendida antes deste horario. */
  primeiraVez?: boolean;
  clienteId: number;
  profissionalId: number | null;
  procedimento: string;
  // Outros procedimentos marcados no mesmo horario (lista em JSON).
  procedimentosExtras?: string | null;
  data: string;
  duracao: number;
  valor: number;
  observacoes: string | null;
  sinalPago: boolean;
  valorSinal?: number;
  naturezaAtendimento?: "PROCEDIMENTO" | "RETORNO";
  agendamentoOrigemId?: number | null;
  // PENDENTE = pre-reserva ainda sem confirmacao.
  preReserva?: string | null;
  status: string;
  statusAntesAtendimento?: string | null;
  evolucaoStatus?: string | null;
  evolucaoPendenteDesde?: string | null;
  evolucaoRegistradaEm?: string | null;
  evolucaoRegistradaPor?: string | null;
  serieId?: string | null;
  recorrenciaTipo?: string | null;
  recorrenciaIntervalo?: number | null;
  recorrenciaIndice?: number | null;
  recorrenciaTotal?: number | null;
  createdAt?: string;
  updatedAt?: string;
  /** Quem marcou (vazio nos agendamentos antigos). */
  criadoPor?: string | null;
  cliente: ClienteAtendimentoDetalhes;
  profissional: {
    id: number;
    nome: string;
    area: string | null;
    cor: string;
    status: string;
  } | null;
};

type Props = {
  open: boolean;
  appointment: AppointmentDetails | null;
  podeEditarCliente: boolean;
  podeRegistrarEvolucao: boolean;
  onClose: () => void;
  onWhatsApp: (appointment: AppointmentDetails) => void;
  onEditar: (appointment: AppointmentDetails) => void;
  onFinalizar: (appointment: AppointmentDetails) => void;
  onReagendar: (
    appointment: AppointmentDetails,
    opcoes?: { procedimento?: string; duracao?: number; observacoes?: string },
  ) => void;
  onClienteUpdated: (cliente: ClienteAtendimentoDetalhes) => void;
  onEvolucaoRegistrada: (agendamentoId: number) => void;
  procedimentosAdicionais?: AppointmentDetails[];
  pacotesAbertos?: (PacoteParaAviso & { clienteId: number })[];
  presentesAniversario?: PresenteAniversarioAviso[];
  formasPagamento?: { id: number; nome: string }[];
  servicos?: { id: number; nome: string; duracaoPadrao: number; valorPadrao: number }[];
};

function useLockBodyScroll(open: boolean) {
  useEffect(() => {
    if (!open) return;

    const scrollY = window.scrollY;
    const originalOverflow = document.body.style.overflow;
    const originalPosition = document.body.style.position;
    const originalTop = document.body.style.top;
    const originalWidth = document.body.style.width;

    document.body.style.overflow = "hidden";
    document.body.style.position = "fixed";
    document.body.style.top = `-${scrollY}px`;
    document.body.style.width = "100%";

    return () => {
      document.body.style.overflow = originalOverflow;
      document.body.style.position = originalPosition;
      document.body.style.top = originalTop;
      document.body.style.width = originalWidth;
      window.scrollTo(0, scrollY);
    };
  }, [open]);
}

function formatDateTime(value: Date | string) {
  return new Intl.DateTimeFormat("pt-BR", {
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Sao_Paulo",
  }).format(new Date(value));
}

function formatTime(value: Date | string) {
  return new Intl.DateTimeFormat("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Sao_Paulo",
  }).format(new Date(value));
}

function formatCurrency(value: number) {
  return value.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function addMinutes(value: Date | string, minutes: number) {
  const date = new Date(value);
  date.setMinutes(date.getMinutes() + minutes);
  return date;
}

function getInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "CL";
  return parts
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
}

function statusClass(status: string) {
  if (status === "Confirmado") return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (status === "Em atendimento") return "border-cyan-200 bg-cyan-50 text-cyan-700";
  if (status === "Atendido") return "border-blue-200 bg-blue-50 text-blue-700";
  if (status === "Faltou") return "border-amber-200 bg-amber-50 text-amber-700";
  if (status === "Cancelado") return "border-rose-200 bg-rose-50 text-rose-700";
  return "border-violet-200 bg-violet-50 text-violet-700";
}

function cadastroPendente(cliente: ClienteAtendimentoDetalhes) {
  const pendencias: string[] = [];
  if (!cliente.nascimento) pendencias.push("nascimento");
  if (!cliente.cpf) pendencias.push("CPF");
  if (!cliente.cep || !cliente.logradouro || !cliente.cidade || !cliente.estado) {
    pendencias.push("endereço");
  }
  return pendencias;
}

// Botão das ações rápidas que ficam fixas no topo da janela - no celular
// elas ficavam lá embaixo e era preciso rolar para achar.
function AcaoRapida({
  icon: Icone,
  label,
  onClick,
  disabled,
  destaque,
}: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  destaque?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`flex min-h-[3.4rem] flex-col items-center justify-center gap-1 rounded-xl border px-1 py-1.5 text-center text-[10px] font-bold leading-tight transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 ${
        destaque
          ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
          : "border-slate-200 bg-white text-slate-700 hover:border-violet-200 hover:bg-violet-50 hover:text-violet-700"
      }`}
    >
      <Icone size={17} />
      <span>{label}</span>
    </button>
  );
}

export default function AppointmentDetailsModal({
  open,
  appointment,
  podeEditarCliente,
  podeRegistrarEvolucao,
  onClose,
  onWhatsApp,
  onEditar,
  onFinalizar,
  onReagendar,
  onClienteUpdated,
  onEvolucaoRegistrada,
  procedimentosAdicionais = [],
  pacotesAbertos = [],
  presentesAniversario = [],
  formasPagamento = [],
  servicos = [],
}: Props) {
  const [pacoteRegistrado, setPacoteRegistrado] = useState<{
    agendamentoId: number;
    procedimentoId: number | null;
    descricao: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isManagingSeries, setIsManagingSeries] = useState(false);
  const [editandoCliente, setEditandoCliente] = useState(false);
  const [abrindoAnamnese, setAbrindoAnamnese] = useState(false);
  const [registrandoEvolucao, setRegistrandoEvolucao] = useState(false);
  const [adiantandoEvolucao, setAdiantandoEvolucao] = useState(false);
  const [evolucaoAdicional, setEvolucaoAdicional] =
    useState<AppointmentDetails | null>(null);
  const [desmarcando, setDesmarcando] = useState(false);
  const [tipoDesmarque, setTipoDesmarque] = useState<"CANCELOU" | "FALTOU" | undefined>(undefined);
  const [confirmandoPre, setConfirmandoPre] = useState(false);

  async function marcarPreReservaConfirmada() {
    setConfirmandoPre(true);
    setError("");
    try {
      await confirmarPreReserva(currentAppointment.id);
      window.location.reload();
    } catch (e) {
      setConfirmandoPre(false);
      setError(mensagemErroAcao(e, "Não foi possível confirmar. Tente de novo."));
    }
  }

  useLockBodyScroll(open);

  useEffect(() => {
    setError(null);
    setIsDeleting(false);
    setIsManagingSeries(false);
    setEditandoCliente(false);
    setAbrindoAnamnese(false);
    setRegistrandoEvolucao(false);
    setAdiantandoEvolucao(false);
    setEvolucaoAdicional(null);
    setDesmarcando(false);
  }, [open, appointment?.id]);

  if (!open || !appointment) return null;

  const currentAppointment = appointment;
  const professionalColor = normalizeAgendaColor(
    currentAppointment.profissional?.cor,
    "#7c3aed",
  );
  const professionalTextColor = getReadableTextColor(professionalColor);
  const endDate = addMinutes(currentAppointment.data, currentAppointment.duracao);
  const phone =
    currentAppointment.cliente.whatsapp ||
    currentAppointment.cliente.telefone ||
    "Não informado";

  const atendimentoFinalizado = currentAppointment.status === "Atendido";

  // Se acabou de fechar um pacote aqui, o proximo ja abre com o procedimento dele.
  function agendarProximo() {
    const fechado =
      pacoteRegistrado && pacoteRegistrado.agendamentoId === currentAppointment.id
        ? pacoteRegistrado
        : null;
    const servicoDoPacote = fechado?.procedimentoId
      ? servicos.find((item) => item.id === fechado.procedimentoId)
      : null;

    onReagendar(
      currentAppointment,
      servicoDoPacote
        ? {
            procedimento: servicoDoPacote.nome,
            duracao: servicoDoPacote.duracaoPadrao,
            observacoes: `Sessão do ${fechado?.descricao || "pacote"}.`,
          }
        : undefined,
    );
  }
  const atendimentoCancelado = currentAppointment.status === "Cancelado";
  const atendimentoEmAndamento = currentAppointment.status === "Em atendimento";
  const evolucaoPendente = currentAppointment.evolucaoStatus === "PENDENTE";
  // Reflete o mesmo campo que o fluxo de pendência já usa - assim que a
  // evolução é adiantada e salva, este valor atualiza sozinho (o mecanismo
  // onEvolucaoRegistrada já cuida disso), sem precisar de estado próprio.
  const temEvolucaoRegistrada = currentAppointment.evolucaoStatus === "CONCLUIDA";
  const pendenciasCadastro = cadastroPendente(currentAppointment.cliente);
  const podeGerenciarAgendamento = !atendimentoFinalizado && !atendimentoEmAndamento;


  async function handleExcluir() {
    setError(null);

    if (!podeGerenciarAgendamento) {
      setError("Atendimentos em andamento ou finalizados não podem ser excluídos diretamente.");
      return;
    }

    if (!window.confirm(`Excluir o agendamento de ${currentAppointment.cliente.nome}?`)) return;

    setIsDeleting(true);

    try {
      await excluirAgendamento(currentAppointment.id);
      onClose();
      window.location.reload();
    } catch (error) {
      setIsDeleting(false);
      setError(
        error instanceof Error
          ? error.message
          : "Não foi possível excluir o agendamento.",
      );
    }
  }

  async function handleCancelarSerie(escopo: "seguintes" | "toda") {
    setError(null);
    if (!currentAppointment.serieId) return;

    const mensagem =
      escopo === "toda"
        ? "Cancelar todos os agendamentos pendentes desta série?"
        : "Cancelar este agendamento e as próximas ocorrências pendentes?";

    if (!window.confirm(mensagem)) return;

    setIsManagingSeries(true);

    try {
      await cancelarSerieAgendamento({ id: currentAppointment.id, escopo });
      onClose();
      window.location.reload();
    } catch (error) {
      setIsManagingSeries(false);
      setError(
        error instanceof Error
          ? error.message
          : "Não foi possível atualizar a série recorrente.",
      );
    }
  }

  return (
    <div className="fixed inset-0 z-[100] h-[100dvh] overflow-hidden lg:flex lg:items-center lg:justify-center lg:p-5">
      <button
        type="button"
        aria-label="Fechar detalhes do atendimento"
        onClick={onClose}
        className="absolute inset-0 bg-slate-950/40 backdrop-blur-sm"
      />

      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="appointment-details-title"
        className="absolute inset-y-0 right-0 flex h-[100dvh] w-full max-w-[560px] flex-col overflow-hidden border-l border-slate-200 bg-slate-50 shadow-2xl shadow-slate-950/20 lg:relative lg:inset-auto lg:h-auto lg:max-h-[88vh] lg:rounded-3xl lg:border"
      >
        <header className="relative shrink-0 border-b border-slate-200 bg-white px-4 py-3 sm:px-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-violet-600 text-xs font-bold text-white shadow-sm">
                {getInitials(currentAppointment.cliente.nome)}
              </div>

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusClass(currentAppointment.status)}`}>
                    {currentAppointment.status}
                  </span>
                  {currentAppointment.primeiraVez ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-fuchsia-600 px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-white">
                      <Sparkles size={11} /> 1ª vez
                    </span>
                  ) : null}
                  {currentAppointment.naturezaAtendimento === "RETORNO" ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-cyan-50 px-2 py-0.5 text-[10px] font-bold text-cyan-700">
                      <CalendarClock size={11} /> Retorno sem custo
                    </span>
                  ) : null}
                  {currentAppointment.semMensagemAutomatica ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                      <BellOff size={11} /> Sem WhatsApp
                    </span>
                  ) : null}
                  {currentAppointment.preReserva === "PENDENTE" ? (
                    <span className="inline-flex items-center rounded-full border border-dashed border-amber-400 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                      Pré-reserva
                    </span>
                  ) : null}
                  {currentAppointment.sinalPago ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-bold text-violet-700">
                      <BadgeCheck size={11} /> Sinal pago
                    </span>
                  ) : null}
                  {evolucaoPendente ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700">
                      <AlertTriangle size={11} /> Evolução pendente
                    </span>
                  ) : null}
                </div>
                <h2 id="appointment-details-title" className="mt-1 truncate text-base font-bold text-slate-950">
                  {currentAppointment.cliente.nome}
                </h2>
                <p className="truncate text-xs text-slate-500">
                  {nomesComExtras(
                    currentAppointment.procedimento,
                    lerProcedimentosExtras(currentAppointment.procedimentosExtras),
                  )}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="shrink-0 rounded-xl border border-slate-200 bg-white p-2 text-slate-500 hover:bg-slate-50 hover:text-slate-900"
              aria-label="Fechar"
            >
              <X size={17} />
            </button>
          </div>

          <div className="mt-3 grid grid-cols-4 gap-1.5">
            <AcaoRapida
              icon={MessageCircle}
              label="Mensagem"
              destaque
              onClick={() => onWhatsApp(currentAppointment)}
            />
            <AcaoRapida
              icon={CalendarClock}
              label={
                currentAppointment.status === "Cancelado" || currentAppointment.status === "Faltou"
                  ? "Remarcar"
                  : "Agendar próximo"
              }
              onClick={agendarProximo}
            />
            <AcaoRapida
              icon={Pencil}
              label="Editar agenda"
              disabled={!podeGerenciarAgendamento || isDeleting}
              onClick={() => onEditar(currentAppointment)}
            />
            <AcaoRapida
              icon={UserRound}
              label="Editar cliente"
              disabled={!podeEditarCliente}
              onClick={() => setEditandoCliente(true)}
            />
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3 sm:px-5 sm:py-4">
          <div className="space-y-3">
            {error ? (
              <div className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 p-3 text-rose-700">
                <AlertCircle size={18} className="mt-0.5 shrink-0" />
                <p className="text-sm">{error}</p>
              </div>
            ) : null}

            {currentAppointment.preReserva === "PENDENTE" &&
            currentAppointment.status !== "Cancelado" &&
            currentAppointment.status !== "Faltou" &&
            currentAppointment.status !== "Atendido" ? (
              <div className="rounded-2xl border-2 border-dashed border-amber-300 bg-amber-50 p-3">
                <p className="text-sm font-bold text-amber-900">Pré-reserva · ela ainda não confirmou</p>
                <p className="mt-0.5 text-xs leading-5 text-amber-800">
                  Combinado no fim do atendimento. Confirme com ela uns 7 dias antes.
                </p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={marcarPreReservaConfirmada}
                    disabled={confirmandoPre || isDeleting}
                    className="h-10 rounded-xl bg-emerald-600 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {confirmandoPre ? "Salvando..." : "Confirmou"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTipoDesmarque("CANCELOU");
                      setDesmarcando(true);
                    }}
                    disabled={confirmandoPre || isDeleting}
                    className="h-10 rounded-xl border border-amber-300 bg-white text-sm font-bold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                  >
                    Não vem · liberar
                  </button>
                </div>
              </div>
            ) : null}

            {currentAppointment.sinalPago &&
            currentAppointment.status !== "Atendido" &&
            currentAppointment.naturezaAtendimento !== "RETORNO" ? (
              <AvisoSinalPago valorSinal={currentAppointment.valorSinal ?? 0} />
            ) : null}

            {currentAppointment.status !== "Cancelado" ? (
              <AvisoPresenteAniversario
                presente={presentesAniversario.find(
                  (presente) => presente.clienteId === currentAppointment.clienteId,
                )}
              />
            ) : null}

            <AvisoPacoteAberto
              pacotes={pacotesAbertos.filter(
                (pacote) => pacote.clienteId === currentAppointment.clienteId,
              )}
              href={`/clientes/${currentAppointment.clienteId}?aba=pacotes`}
            />

            {atendimentoFinalizado &&
            currentAppointment.naturezaAtendimento !== "RETORNO" ? (
              <FecharPacoteCard
                key={currentAppointment.id}
                clienteId={currentAppointment.clienteId}
                formasPagamento={formasPagamento}
                procedimentos={servicos.map((servico) => ({
                  id: servico.id,
                  nome: servico.nome,
                  valorPadrao: Number(servico.valorPadrao || 0),
                  duracaoPadrao: servico.duracaoPadrao,
                }))}
                onPacoteRegistrado={(dados) =>
                  setPacoteRegistrado({
                    agendamentoId: currentAppointment.id,
                    ...dados,
                  })
                }
                onAgendar={agendarProximo}
                agendamentoBase={{
                  id: currentAppointment.id,
                  profissionalId: currentAppointment.profissionalId ?? null,
                  data: currentAppointment.data,
                  duracao: currentAppointment.duracao,
                }}
              />
            ) : null}

            <button
              type="button"
              onClick={() => podeEditarCliente && setEditandoCliente(true)}
              className="w-full rounded-2xl border border-slate-200 bg-white p-3 text-left shadow-sm transition hover:border-violet-200 hover:bg-violet-50/40 disabled:cursor-default"
              disabled={!podeEditarCliente}
            >
              <div className="flex items-center gap-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-violet-100 text-violet-700">
                  <UserRound size={18} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">1. Cliente</p>
                    {podeEditarCliente ? <ChevronRight size={16} className="text-slate-400" /> : null}
                  </div>
                  <p className="mt-0.5 truncate text-sm font-bold text-slate-950">{currentAppointment.cliente.nome}</p>
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-500"><Phone size={12} />{phone}</p>
                  {pendenciasCadastro.length > 0 ? (
                    <p className="mt-2 text-[11px] font-semibold text-amber-700">
                      Completar: {pendenciasCadastro.join(", ")}
                    </p>
                  ) : (
                    <p className="mt-2 text-[11px] font-semibold text-emerald-700">Cadastro essencial completo</p>
                  )}
                </div>
              </div>
            </button>

            {/* Atalho para a ficha completa: o bloco acima abre so a edicao
                rapida, entao sem isso nao havia como ver o historico da
                cliente sem sair da agenda e procurar na lista. */}
            <Link
              href={`/clientes/${currentAppointment.cliente.id}`}
              onClick={() => {
                // Ao tocar em "Voltar" na ficha, a agenda abre de novo neste
                // atendimento (no mesmo dia), sem refazer o caminho.
                try {
                  const url = new URL(window.location.href);
                  url.searchParams.set(
                    "data",
                    new Date(currentAppointment.data).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" }),
                  );
                  url.searchParams.set("aberto", String(currentAppointment.id));
                  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}`);
                } catch {
                  // sem isso, so nao reabre sozinho
                }
              }}
              className="flex min-h-11 w-full items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-bold text-slate-700 shadow-sm transition hover:border-violet-200 hover:bg-violet-50/40 hover:text-violet-800"
            >
              <span className="flex items-center gap-2">
                <ExternalLink size={16} />
                Ver ficha e histórico
              </span>
              <span className="text-[10px] font-semibold text-slate-400">
                o Voltar traz de volta aqui
              </span>
            </Link>

            <section className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
              <div className="grid gap-2">
                <button
                  type="button"
                  onClick={() => setAbrindoAnamnese(true)}
                  className="flex min-h-11 items-center justify-between gap-3 rounded-xl border border-violet-200 bg-violet-50 px-3 py-2.5 text-sm font-bold text-violet-800 hover:bg-violet-100"
                >
                  <span className="flex items-center gap-2"><ClipboardList size={17} />2. Abrir anamnese</span>
                  <span className="text-[10px] font-semibold text-violet-600">abre sobre o atendimento</span>
                </button>

                {!atendimentoFinalizado && !atendimentoCancelado && !temEvolucaoRegistrada ? (
                  <button
                    type="button"
                    onClick={() => setAdiantandoEvolucao(true)}
                    disabled={!podeRegistrarEvolucao}
                    className="flex min-h-11 items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <span className="flex items-center gap-2"><Activity size={17} />Adiantar evolução clínica</span>
                    <span className="text-[10px] font-semibold text-slate-400">
                      {podeRegistrarEvolucao ? "escreva antes de finalizar" : "sem permissão clínica"}
                    </span>
                  </button>
                ) : null}

                {temEvolucaoRegistrada && !atendimentoFinalizado ? (
                  <div className="flex min-h-11 items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm font-bold text-emerald-800">
                    <CheckCircle2 size={17} />
                    Evolução já registrada para este atendimento
                  </div>
                ) : null}

                {!atendimentoFinalizado && !atendimentoCancelado ? (
                  <button
                    type="button"
                    onClick={() => onFinalizar(currentAppointment)}
                    className="flex min-h-11 items-center justify-between gap-3 rounded-xl bg-emerald-600 px-3 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <span className="flex items-center gap-2"><CheckCircle2 size={17} />3. Finalizar atendimento</span>
                    <ChevronRight size={16} />
                  </button>
                ) : null}

                {atendimentoFinalizado ? (
                  <div className={`rounded-xl border p-3 ${evolucaoPendente ? "border-amber-200 bg-amber-50" : "border-emerald-200 bg-emerald-50"}`}>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className={`text-xs font-bold ${evolucaoPendente ? "text-amber-900" : "text-emerald-900"}`}>
                          3. Evolução clínica
                        </p>
                        <p className={`mt-1 text-[11px] ${evolucaoPendente ? "text-amber-700" : "text-emerald-700"}`}>
                          {evolucaoPendente
                            ? "Atendimento encerrado. O registro clínico ainda precisa ser concluído."
                            : "Evolução registrada para este atendimento."}
                        </p>
                      </div>
                      {evolucaoPendente ? <AlertTriangle size={18} className="shrink-0 text-amber-700" /> : <CheckCircle2 size={18} className="shrink-0 text-emerald-700" />}
                    </div>
                    {evolucaoPendente ? (
                      <button
                        type="button"
                        onClick={() => setRegistrandoEvolucao(true)}
                        disabled={!podeRegistrarEvolucao}
                        className="mt-3 inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-amber-600 px-3 text-xs font-bold text-white hover:bg-amber-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
                      >
                        <Activity size={15} /> {podeRegistrarEvolucao ? "Registrar evolução agora" : "Sem permissão clínica"}
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Data e horário</p>
                  <p className="mt-1 text-sm font-bold capitalize text-slate-900">{formatDateTime(currentAppointment.data)}</p>
                  <p className="mt-0.5 text-xs text-slate-500">{formatTime(currentAppointment.data)} até {formatTime(endDate)}</p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                    {currentAppointment.naturezaAtendimento === "RETORNO"
                      ? "Retorno do procedimento"
                      : "Procedimento"}
                  </p>
                  {(() => {
                    const extras = lerProcedimentosExtras(currentAppointment.procedimentosExtras);
                    if (extras.length === 0) {
                      return (
                        <p className="mt-1 text-sm font-bold text-slate-900">{currentAppointment.procedimento}</p>
                      );
                    }
                    const valorPrincipal = Math.max(0, currentAppointment.valor - somaValorExtras(extras));
                    return (
                      <div className="mt-1 space-y-0.5 text-sm font-bold text-slate-900">
                        <p className="flex justify-between gap-2">
                          <span className="min-w-0">{currentAppointment.procedimento}</span>
                          <span className="shrink-0 text-xs font-semibold text-slate-500">{formatCurrency(valorPrincipal)}</span>
                        </p>
                        {extras.map((extra, indice) => (
                          <p key={`${extra.nome}-${indice}`} className="flex justify-between gap-2">
                            <span className="min-w-0">+ {extra.nome}</span>
                            <span className="shrink-0 text-xs font-semibold text-slate-500">{formatCurrency(extra.valor)}</span>
                          </p>
                        ))}
                      </div>
                    );
                  })()}
                  <p className="mt-0.5 text-xs font-bold text-violet-700">
                    {currentAppointment.naturezaAtendimento === "RETORNO"
                      ? "Sem cobrança"
                      : `${lerProcedimentosExtras(currentAppointment.procedimentosExtras).length > 0 ? "Total " : ""}${formatCurrency(currentAppointment.valor)}`}
                  </p>
                </div>
              </div>
              <div className="mt-3 flex items-center gap-3 border-t border-slate-100 pt-3">
                <div
                  className="flex size-9 shrink-0 items-center justify-center rounded-xl border"
                  style={{
                    backgroundColor: professionalColor,
                    borderColor: withAlpha(professionalColor, 0.36),
                    color: professionalTextColor,
                  }}
                >
                  <UserRound size={16} />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-slate-900">{currentAppointment.profissional?.nome || "Não definida"}</p>
                  <p className="truncate text-xs text-slate-500">{currentAppointment.profissional?.area || "Área não informada"}</p>
                </div>
              </div>
              {currentAppointment.createdAt ? (
                <p className="mt-3 border-t border-slate-100 pt-2 text-[11px] text-slate-500">
                  Marcado{currentAppointment.criadoPor ? (
                    <>
                      {" "}por <strong className="text-slate-700">{currentAppointment.criadoPor}</strong>
                    </>
                  ) : null}{" "}
                  em{" "}
                  {new Date(currentAppointment.createdAt).toLocaleString("pt-BR", {
                    timeZone: "America/Sao_Paulo",
                    day: "2-digit",
                    month: "2-digit",
                    year: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </p>
              ) : null}
            </section>

            {procedimentosAdicionais.length > 0 ? (
              <section className="rounded-2xl border border-violet-200 bg-violet-50/60 p-3 shadow-sm">
                <p className="text-[10px] font-bold uppercase tracking-wide text-violet-700">
                  Também feito neste atendimento
                </p>

                <div className="mt-2 space-y-2">
                  {procedimentosAdicionais.map((adicional) => {
                    const pendente = adicional.evolucaoStatus === "PENDENTE";

                    return (
                      <div
                        key={adicional.id}
                        className="rounded-xl border border-violet-100 bg-white p-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="min-w-0 text-sm font-bold text-slate-900">
                            {adicional.procedimento}
                          </p>
                          <p className="shrink-0 text-xs font-bold text-violet-700">
                            {formatCurrency(adicional.valor)}
                          </p>
                        </div>

                        {pendente ? (
                          <button
                            type="button"
                            onClick={() => setEvolucaoAdicional(adicional)}
                            disabled={!podeRegistrarEvolucao}
                            className="mt-2 inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-amber-600 px-3 text-xs font-bold text-white hover:bg-amber-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
                          >
                            <Activity size={14} />
                            {podeRegistrarEvolucao
                              ? "Registrar evolução deste procedimento"
                              : "Evolução pendente"}
                          </button>
                        ) : (
                          <p className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                            <CheckCircle2 size={12} /> Evolução registrada
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="mt-2 flex items-center justify-between border-t border-violet-100 pt-2 text-xs font-bold text-slate-700">
                  <span>Total do atendimento</span>
                  <span>
                    {formatCurrency(
                      currentAppointment.valor +
                        procedimentosAdicionais.reduce(
                          (total, adicional) => total + adicional.valor,
                          0,
                        ),
                    )}
                  </span>
                </div>
              </section>
            ) : null}

            {currentAppointment.observacoes ? (
              <section className="rounded-2xl border border-amber-200 bg-amber-50 p-3">
                <p className="text-[10px] font-bold uppercase tracking-wide text-amber-700">Observações do agendamento</p>
                <p className="mt-1.5 whitespace-pre-wrap text-sm leading-5 text-amber-900">{currentAppointment.observacoes}</p>
              </section>
            ) : null}

            {podeGerenciarAgendamento ? (
            <section className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
              <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Outras ações</p>
              {/* Mensagem, Agendar próximo e Editar ficam fixos no topo.
                  Aqui embaixo fica só o que apaga, para não ser tocado sem querer. */}
              {!atendimentoCancelado && currentAppointment.status !== "Faltou" ? (
                <div className="mt-2">
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      onClick={() => {
                        setTipoDesmarque("FALTOU");
                        setDesmarcando(true);
                      }}
                      disabled={isDeleting}
                      className="h-11 w-full rounded-xl bg-rose-600 text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-50"
                    >
                      <CalendarX2 size={16} /> Faltou
                    </Button>
                    <Button
                      type="button"
                      onClick={() => {
                        setTipoDesmarque("CANCELOU");
                        setDesmarcando(true);
                      }}
                      disabled={isDeleting}
                      className="h-11 w-full rounded-xl bg-amber-600 text-sm font-bold text-white hover:bg-amber-700 disabled:opacity-50"
                    >
                      <CalendarClock size={16} /> Desmarcou
                    </Button>
                  </div>
                  <p className="mt-1 text-[11px] leading-4 text-slate-500">
                    Faltou: não veio e não avisou (já abre a mensagem para o WhatsApp). Desmarcou: avisou que não vem.
                  </p>
                </div>
              ) : null}
              <div className="mt-2">
                <Button type="button" variant="outline" onClick={handleExcluir} disabled={isDeleting} className="h-10 w-full rounded-xl border-rose-200 text-xs text-rose-700 hover:bg-rose-50 disabled:opacity-50">
                  <Trash2 size={15} /> {isDeleting ? "Excluindo" : "Excluir (só se foi lançado por engano)"}
                </Button>
              </div>

              {currentAppointment.serieId && podeGerenciarAgendamento ? (
                <div className="mt-3 rounded-xl border border-violet-200 bg-violet-50 p-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-violet-800"><Repeat2 size={14} />Série recorrente</div>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <button type="button" onClick={() => handleCancelarSerie("seguintes")} disabled={isManagingSeries} className="h-9 rounded-lg border border-violet-200 bg-white px-2 text-[10px] font-bold text-violet-700 disabled:opacity-50">Cancelar próximos</button>
                    <button type="button" onClick={() => handleCancelarSerie("toda")} disabled={isManagingSeries} className="h-9 rounded-lg border border-rose-200 bg-white px-2 text-[10px] font-bold text-rose-700 disabled:opacity-50">Cancelar série</button>
                  </div>
                </div>
              ) : null}
            </section>
            ) : null}
          </div>
        </div>
      </aside>

      <DesmarcarAgendamentoModal
        open={desmarcando}
        tipoInicial={tipoDesmarque}
        agendamento={{
          id: currentAppointment.id,
          data: currentAppointment.data,
          procedimento: currentAppointment.procedimento,
          clienteNome: currentAppointment.cliente.nome,
          valorSinal: currentAppointment.valorSinal ?? 0,
          sinalPago: currentAppointment.sinalPago,
          retorno: currentAppointment.naturezaAtendimento === "RETORNO",
        }}
        onClose={() => setDesmarcando(false)}
        onConcluido={() => {
          setDesmarcando(false);
          onClose();
          window.location.reload();
        }}
      />

      <ClienteQuickEditModal
        open={editandoCliente}
        cliente={currentAppointment.cliente}
        onClose={() => setEditandoCliente(false)}
        onSaved={onClienteUpdated}
      />

      <AnamneseAtendimentoModal
        open={abrindoAnamnese}
        clienteId={currentAppointment.clienteId}
        clienteNome={currentAppointment.cliente.nome}
        procedimento={currentAppointment.procedimento}
        onClose={() => setAbrindoAnamnese(false)}
      />

      <RegistrarEvolucaoPendenteModal
        open={registrandoEvolucao}
        item={{
          id: currentAppointment.id,
          clienteId: currentAppointment.clienteId,
          cliente: currentAppointment.cliente.nome,
          procedimento: currentAppointment.procedimento,
          profissional: currentAppointment.profissional?.nome || null,
          data: currentAppointment.data,
          pendenteDesde:
            currentAppointment.evolucaoPendenteDesde ||
            currentAppointment.updatedAt ||
            currentAppointment.data,
        }}
        onClose={() => setRegistrandoEvolucao(false)}
        onSaved={(agendamentoId) => {
          setRegistrandoEvolucao(false);
          onEvolucaoRegistrada(agendamentoId);
        }}
      />

      <RegistrarEvolucaoPendenteModal
        open={adiantandoEvolucao}
        modo="antecipada"
        item={{
          id: currentAppointment.id,
          clienteId: currentAppointment.clienteId,
          cliente: currentAppointment.cliente.nome,
          procedimento: currentAppointment.procedimento,
          profissional: currentAppointment.profissional?.nome || null,
          data: currentAppointment.data,
        }}
        onClose={() => setAdiantandoEvolucao(false)}
        onSaved={(agendamentoId) => {
          setAdiantandoEvolucao(false);
          onEvolucaoRegistrada(agendamentoId);
        }}
      />

      {evolucaoAdicional ? (
        <RegistrarEvolucaoPendenteModal
          open
          item={{
            id: evolucaoAdicional.id,
            clienteId: evolucaoAdicional.clienteId,
            cliente: evolucaoAdicional.cliente.nome,
            procedimento: evolucaoAdicional.procedimento,
            profissional: evolucaoAdicional.profissional?.nome || null,
            data: evolucaoAdicional.data,
            pendenteDesde:
              evolucaoAdicional.evolucaoPendenteDesde ||
              evolucaoAdicional.updatedAt ||
              evolucaoAdicional.data,
          }}
          onClose={() => setEvolucaoAdicional(null)}
          onSaved={(agendamentoId) => {
            setEvolucaoAdicional(null);
            onEvolucaoRegistrada(agendamentoId);
          }}
        />
      ) : null}
    </div>
  );
}