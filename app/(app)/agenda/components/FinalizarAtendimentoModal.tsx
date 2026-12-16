/* eslint-disable react-hooks/set-state-in-effect */
"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  LoaderCircle,
  Package,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  UserRound,
  WalletCards,
  X,
} from "lucide-react";

import { finalizarAtendimento } from "@/actions/agendamento.actions";
import AvisoSinalPago from "@/components/pacotes/AvisoSinalPago";
import {
  FecharPacoteCard,
  ReceberRestantePacoteCard,
} from "@/components/pacotes/PacotesNaAgenda";
import ProdutosVendaEditor from "@/components/vendas/ProdutosVendaEditor";
import KitsVendaEditor from "@/components/vendas/KitsVendaEditor";
import type {
  ItemKitVendaDraft,
  ItemProdutoVendaDraft,
  KitVendaOption,
  ProdutoVendaOption,
} from "@/lib/vendas.types";
import {
  custoUnitarioKit,
  necessidadesEstoqueVenda,
  valorUnitarioKit,
} from "@/lib/vendas.types";

import { ClienteFotoUploadForm } from "@/app/(app)/clientes/components/ClienteFotoUploadForm";
import { apagarRascunhos, chaveRascunho, guardarRascunho, lerRascunho } from "@/lib/rascunho-evolucao";
import type { AppointmentDetails } from "./AppointmentDetailsModal";
import { ProximoHorarioOpcoes, type TipoProximoHorario } from "./ProximoHorarioEscolha";
import { lerProcedimentosExtras, somaValorExtras } from "@/lib/procedimentos-extras";
import { pacotesPeloNome } from "@/lib/pacote-pelo-nome";
import OrigemRapida from "@/components/clientes/OrigemRapida";
import { mensagemErroAcao } from "@/lib/erro-acao";

type ServicoFinalizacao = {
  id: number;
  nome: string;
  categoria: string | null;
  duracaoPadrao: number;
  valorPadrao: number;
  custoPadrao: number;
};

// Procedimento fechado durante o proprio atendimento (ex.: veio para uma
// limpeza de pele e fechou um botox na hora). Vira um atendimento proprio,
// com evolucao clinica separada, e entra na mesma venda.
type ProcedimentoExtraDraft = {
  chave: string;
  servicoId: number | null;
  nome: string;
  valor: number;
  custo: number;
  duracao: number;
  evolucao: string;
};

export type FormaPagamentoFinalizacao = {
  id: number;
  nome: string;
  taxaPercentual: number;
  taxaFixa: number;
  prazoDias: number;
};

export type PacoteAbertoFinalizacao = {
  id: number;
  clienteId: number;
  descricao: string;
  valorTotal: number;
  valorPago: number;
  /** Numero de sessoes do pacote (null = sem controle de sessoes). */
  sessoes?: number | null;
  sessoesFeitas?: number;
};

export type AtendimentoFinalizadoPayload = {
  agendamentoId: number;
  procedimento: string;
  valor: number;
  evolucaoRegistrada: boolean;
  dataAtendimento: string;
};

type Props = {
  open: boolean;
  onClose: () => void;
  appointment: AppointmentDetails | null;
  pacotesAbertos?: PacoteAbertoFinalizacao[];
  driveConfigurado?: boolean;
  servicos: ServicoFinalizacao[];
  produtos: ProdutoVendaOption[];
  kits: KitVendaOption[];
  formasPagamento: FormaPagamentoFinalizacao[];
  podeAutorizarEstoqueNegativo: boolean;
  onAgendarRetorno?: (
    appointment: AppointmentDetails,
    opcoes?: {
      procedimento?: string;
      duracao?: number;
      observacoes?: string;
      tipo?: TipoProximoHorario;
    },
  ) => void;
  onFinalizado?: (payload: AtendimentoFinalizadoPayload) => void;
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

function formatCurrency(value: number) {
  return Number(value || 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function arredondarMoeda(value: number) {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

function normalizarTexto(value?: string | null) {
  return (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

function getInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "CL";
  return parts
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
}

function mensagemErroSeguro(error: unknown, fallback: string) {
  if (!(error instanceof Error)) return fallback;

  const mensagem = error.message?.trim();

  if (
    !mensagem ||
    mensagem.includes("An error occurred in the Server Components render") ||
    mensagem.includes("A digest property is included")
  ) {
    return fallback;
  }

  // Tela aberta desde antes de uma atualizacao do sistema: mensagem clara.
  return mensagemErroAcao(error, mensagem);
}

export default function FinalizarAtendimentoModal({
  open,
  onClose,
  appointment,
  driveConfigurado,
  servicos,
  produtos,
  kits,
  formasPagamento,
  pacotesAbertos = [],
  podeAutorizarEstoqueNegativo,
  onAgendarRetorno,
  onFinalizado,
}: Props) {
  const [procedimentoRealizado, setProcedimentoRealizado] = useState("");
  // Sessoes de pacote: undefined = escolha automatica; [] = nao e de pacote.
  const [sessaoPacoteEscolha, setSessaoPacoteEscolha] = useState<number[] | undefined>(undefined);
  const [pacoteRegistrado, setPacoteRegistrado] = useState<{
    procedimentoId: number | null;
    descricao: string;
  } | null>(null);
  const [procedimentoServicoId, setProcedimentoServicoId] = useState<
    number | null
  >(null);
  const [evolucao, setEvolucao] = useState("");
  // Texto da evolucao recuperado do rascunho guardado neste celular.
  const [evolucaoRecuperada, setEvolucaoRecuperada] = useState(false);
  const [valorServico, setValorServico] = useState(0);
  const [custoServico, setCustoServico] = useState(0);
  const [procedimentosExtras, setProcedimentosExtras] = useState<
    ProcedimentoExtraDraft[]
  >([]);
  const [itensProdutos, setItensProdutos] = useState<ItemProdutoVendaDraft[]>([]);
  const [itensKits, setItensKits] = useState<ItemKitVendaDraft[]>([]);
  const [permitirEstoqueNegativo, setPermitirEstoqueNegativo] = useState(false);
  const [formaPagamentoConfigId, setFormaPagamentoConfigId] = useState<number | null>(null);
  const [statusPagamento, setStatusPagamento] = useState("Pago");
  const [confirmando, setConfirmando] = useState(false);
  // Fotos escolhidas e ainda nao salvas: nao deixa finalizar (ao revisar,
  // a parte das fotos sai da tela e elas seriam perdidas).
  const [fotosPendentes, setFotosPendentes] = useState({ pendentes: 0, enviando: false });
  const fotosRef = useRef<HTMLDetailsElement>(null);
  // Avaliacao: so o sinal entra. Cobrar o procedimento aqui exige confirmar.
  const [cobrancaNaAvaliacaoOk, setCobrancaNaAvaliacaoOk] = useState(false);
  const [finalizado, setFinalizado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const inicializadoParaAgendamentoRef = useRef<number | null>(null);
  const finalizacaoEmAndamentoRef = useRef(false);

  const formaPadrao = useMemo(
    () =>
      formasPagamento.find((item) => normalizarTexto(item.nome) === "pix") ||
      formasPagamento[0] ||
      null,
    [formasPagamento],
  );

  const formaConfig = useMemo(
    () =>
      formasPagamento.find((item) => item.id === formaPagamentoConfigId) ||
      null,
    [formasPagamento, formaPagamentoConfigId],
  );

  useLockBodyScroll(open);

  useEffect(() => {
    if (!open || !appointment) {
      inicializadoParaAgendamentoRef.current = null;
      finalizacaoEmAndamentoRef.current = false;
      setProcedimentoRealizado("");
      setProcedimentoServicoId(null);
      setEvolucao("");
      setValorServico(0);
      setCustoServico(0);
      setProcedimentosExtras([]);
      setItensProdutos([]);
      setItensKits([]);
      setPermitirEstoqueNegativo(false);
      setFormaPagamentoConfigId(formaPadrao?.id || null);
      setStatusPagamento("Pago");
      setConfirmando(false);
      setFinalizado(false);
      setError(null);
      return;
    }

    if (inicializadoParaAgendamentoRef.current === appointment.id) {
      return;
    }

    inicializadoParaAgendamentoRef.current = appointment.id;
    finalizacaoEmAndamentoRef.current = false;

    const servico = servicos.find(
      (item) =>
        normalizarTexto(item.nome) === normalizarTexto(appointment.procedimento),
    );
    const atendimentoRetornoAtual =
      appointment.naturezaAtendimento === "RETORNO";

    // Procedimentos extras marcados na hora de agendar: ja vem preenchidos.
    // O valor do agendamento era o TOTAL; o principal fica com o que sobra.
    const extrasAgendados = atendimentoRetornoAtual
      ? []
      : lerProcedimentosExtras(appointment.procedimentosExtras);
    const valorDoPrincipal = Math.max(
      0,
      Number(appointment.valor ?? servico?.valorPadrao ?? 0) -
        somaValorExtras(extrasAgendados),
    );

    setProcedimentoRealizado(appointment.procedimento || "");
    setProcedimentoServicoId(servico?.id || null);
    setValorServico(atendimentoRetornoAtual ? 0 : valorDoPrincipal);
    setCustoServico(
      atendimentoRetornoAtual ? 0 : Number(servico?.custoPadrao || 0),
    );
    setProcedimentosExtras(
      extrasAgendados.map((extra, indice) => {
        const servicoExtra = servicos.find(
          (item) =>
            (extra.servicoId && item.id === extra.servicoId) ||
            normalizarTexto(item.nome) === normalizarTexto(extra.nome),
        );

        return {
          chave: `agendado-${appointment.id}-${indice}`,
          servicoId: servicoExtra?.id ?? extra.servicoId,
          nome: extra.nome,
          valor: extra.valor,
          custo: Number(servicoExtra?.custoPadrao || 0),
          duracao: Math.max(15, extra.duracao),
          evolucao: lerRascunho(chaveRascunho(appointment.id, `extra:${extra.nome}`)),
        };
      }),
    );
    setPacoteRegistrado(null);
    setSessaoPacoteEscolha(undefined);
    setCobrancaNaAvaliacaoOk(false);
    setItensProdutos([]);
    setItensKits([]);
    setPermitirEstoqueNegativo(false);
    setFormaPagamentoConfigId(formaPadrao?.id || null);
    setStatusPagamento("Pago");
    // Volta o texto que ficou guardado neste celular (pagina recarregou,
    // erro ao salvar ou janela fechada sem querer).
    const rascunho = lerRascunho(chaveRascunho(appointment.id));
    setEvolucao(rascunho);
    setEvolucaoRecuperada(Boolean(rascunho));
    setConfirmando(false);
    setFinalizado(false);
    setError(null);
  }, [open, appointment, servicos, formaPadrao]);

  const totais = useMemo(() => {
    const totalProdutosAvulsos = itensProdutos.reduce(
      (total, item) => total + item.valorUnitario * item.quantidade,
      0,
    );
    const custoProdutosAvulsos = itensProdutos.reduce(
      (total, item) => total + item.custoUnitario * item.quantidade,
      0,
    );
    const totalKits = itensKits.reduce(
      (total, item) => total + valorUnitarioKit(item) * item.quantidadeKits,
      0,
    );
    const custoKits = itensKits.reduce(
      (total, item) => total + custoUnitarioKit(item) * item.quantidadeKits,
      0,
    );
    const totalProdutos = totalProdutosAvulsos + totalKits;
    const custoProdutos = custoProdutosAvulsos + custoKits;
    const totalExtras = procedimentosExtras.reduce(
      (total, item) => total + Math.max(0, item.valor),
      0,
    );
    const custoExtras = procedimentosExtras.reduce(
      (total, item) => total + Math.max(0, item.custo),
      0,
    );
    const total = valorServico + totalExtras + totalProdutos;
    const custo = custoServico + custoExtras + custoProdutos;
    const margem = total - custo;

    return {
      totalProdutos,
      custoProdutos,
      totalExtras,
      custoExtras,
      total,
      custo,
      margem,
      margemPercentual: total > 0 ? (margem / total) * 100 : 0,
    };
  }, [
    itensProdutos,
    itensKits,
    procedimentosExtras,
    valorServico,
    custoServico,
  ]);

  // Sinal ja pago (e lancado no Financeiro): a venda continua com o valor
  // cheio, mas so o restante e cobrado agora.
  const sinalDoAtendimento =
    appointment &&
    appointment.sinalPago &&
    appointment.naturezaAtendimento !== "RETORNO"
      ? Math.max(0, Number(appointment.valorSinal || 0))
      : 0;
  const sinalAbatidoPrevisto = Math.min(
    sinalDoAtendimento,
    Math.max(0, totais.total),
  );

  const pagamentoPrevisto = useMemo(() => {
    const valorBruto = Math.max(
      0,
      arredondarMoeda(totais.total - sinalAbatidoPrevisto),
    );
    const taxaPercentual = Math.max(0, Number(formaConfig?.taxaPercentual || 0));
    const taxaFixa = Math.max(0, arredondarMoeda(formaConfig?.taxaFixa || 0));
    const taxaPagamento = Math.min(
      valorBruto,
      arredondarMoeda(valorBruto * (taxaPercentual / 100) + taxaFixa),
    );
    const valorLiquido = arredondarMoeda(valorBruto - taxaPagamento);
    const margemLiquida = arredondarMoeda(valorLiquido - totais.custo);

    return {
      valorBruto,
      taxaPercentual,
      taxaFixa,
      taxaPagamento,
      valorLiquido,
      margemLiquida,
      margemLiquidaPercentual:
        valorBruto > 0 ? (margemLiquida / valorBruto) * 100 : 0,
    };
  }, [formaConfig, totais.custo, totais.total, sinalAbatidoPrevisto]);

  const estoqueInsuficiente = useMemo(
    () => necessidadesEstoqueVenda(itensProdutos, itensKits),
    [itensProdutos, itensKits],
  );

  if (!open || !appointment) return null;

  const currentAppointment = appointment;
  const atendimentoRetorno =
    currentAppointment.naturezaAtendimento === "RETORNO";
  // Agendamento de AVALIACAO: nele entra so o sinal. O procedimento e cobrado
  // no dia em que for feito.
  const atendimentoAvaliacao =
    !atendimentoRetorno &&
    normalizarTexto(currentAppointment.procedimento).includes("avalia");
  const cobrandoNaAvaliacao =
    atendimentoAvaliacao && valorServico + totais.totalExtras > 0;

  // Pacotes em aberto desta cliente. Se existir algum, ela ja adiantou
  // dinheiro que ainda nao foi usado - cobrar o valor cheio aqui contaria a
  // mesma grana duas vezes no faturamento.
  const pacotesDaCliente = pacotesAbertos.filter(
    (pacote) => pacote.clienteId === currentAppointment.clienteId,
  );
  const creditoDisponivel = pacotesDaCliente.reduce(
    (total, pacote) => total + pacote.valorPago,
    0,
  );
  // Pacotes com sessoes por fazer: a sessao de hoje pode contar em um deles.
  const pacotesComSessao = pacotesDaCliente.filter(
    (pacote) => (pacote.sessoes ?? 0) > (pacote.sessoesFeitas ?? 0),
  );
  // Ja vem marcado: o pacote com o mesmo nome do procedimento de hoje (ou de
  // um extra). Sem nome igual, e havendo um pacote so com sessao sem cobranca
  // (retorno ou R$ 0), marca esse. A Vivian sempre pode tocar para mudar.
  const pacotesDoNome = pacotesPeloNome(pacotesComSessao, [
    procedimentoRealizado.trim() || currentAppointment.procedimento || "",
    ...procedimentosExtras.map((item) => item.nome),
  ]);
  const sessaoPacoteIds: number[] =
    sessaoPacoteEscolha !== undefined
      ? sessaoPacoteEscolha
      : pacotesDoNome.length > 0
        ? pacotesDoNome
        : pacotesComSessao.length === 1 && (atendimentoRetorno || valorServico <= 0)
          ? [pacotesComSessao[0].id]
          : [];
  const pacotesMarcados = pacotesComSessao.filter((pacote) =>
    sessaoPacoteIds.includes(pacote.id),
  );
  function alternarSessaoPacote(id: number) {
    setSessaoPacoteEscolha(
      sessaoPacoteIds.includes(id)
        ? sessaoPacoteIds.filter((item) => item !== id)
        : [...sessaoPacoteIds, id],
    );
  }
  const procedimentoFinal =
    procedimentoRealizado.trim() || currentAppointment.procedimento || "Atendimento";

  function limparEFechar() {
    if (
      !finalizado &&
      fotosPendentes.pendentes > 0 &&
      !window.confirm(
        `${fotosPendentes.pendentes === 1 ? "1 foto ainda não foi salva e será perdida" : `${fotosPendentes.pendentes} fotos ainda não foram salvas e serão perdidas`}. Fechar mesmo assim?`,
      )
    ) {
      return;
    }
    setConfirmando(false);
    setFinalizado(false);
    setError(null);
    onClose();
  }

  // ---- Procedimentos fechados durante o atendimento ----

  function adicionarProcedimentoExtra() {
    setProcedimentosExtras((atuais) => [
      ...atuais,
      {
        chave: `extra-${Date.now()}-${atuais.length}`,
        servicoId: null,
        nome: "",
        valor: 0,
        custo: 0,
        duracao: 30,
        evolucao: "",
      },
    ]);
    setError(null);
  }

  function removerProcedimentoExtra(chave: string) {
    setProcedimentosExtras((atuais) =>
      atuais.filter((item) => item.chave !== chave),
    );
  }

  function alterarProcedimentoExtra(
    chave: string,
    mudanca: Partial<ProcedimentoExtraDraft>,
  ) {
    setProcedimentosExtras((atuais) =>
      atuais.map((item) =>
        item.chave === chave ? { ...item, ...mudanca } : item,
      ),
    );
    setError(null);
  }

  // Ao escolher um procedimento da lista, já preenche valor, custo e
  // duração com o que está cadastrado - a Vivian só ajusta se precisar.
  function escolherServicoExtra(chave: string, servicoIdTexto: string) {
    const servicoId = Number(servicoIdTexto);
    const servico = servicos.find((item) => item.id === servicoId);

    if (!servico) {
      alterarProcedimentoExtra(chave, { servicoId: null, nome: "" });
      return;
    }

    alterarProcedimentoExtra(chave, {
      servicoId: servico.id,
      nome: servico.nome,
      valor: Number(servico.valorPadrao || 0),
      custo: Number(servico.custoPadrao || 0),
      duracao: Math.max(15, Number(servico.duracaoPadrao || 30)),
    });
  }

  function atualizarProcedimento(value: string) {
    setProcedimentoRealizado(value);
    setError(null);

    const servico = servicos.find(
      (item) => normalizarTexto(item.nome) === normalizarTexto(value),
    );

    if (servico) {
      setProcedimentoServicoId(servico.id);
      setCustoServico(atendimentoRetorno ? 0 : servico.custoPadrao || 0);
    } else {
      setProcedimentoServicoId(null);
    }
  }

  function validarAntesDeConfirmar() {
    setError(null);

    if (fotosPendentes.enviando || fotosPendentes.pendentes > 0) {
      const n = fotosPendentes.pendentes;
      setError(
        fotosPendentes.enviando
          ? "Aguarde terminar de enviar as fotos antes de finalizar."
          : `${n === 1 ? "1 foto ainda não foi salva" : `${n} fotos ainda não foram salvas`}. Toque em "${n === 1 ? "Salvar foto clínica" : `Salvar ${n} fotos`}" antes de finalizar, ou remova as fotos que não quer guardar.`,
      );
      if (fotosRef.current) {
        fotosRef.current.open = true;
        fotosRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
      }
      return;
    }

    if (!procedimentoFinal.trim()) {
      setError("Informe o procedimento realizado.");
      return;
    }

    if (estoqueInsuficiente.length > 0 && !permitirEstoqueNegativo) {
      setError(
        "Há estoque insuficiente. Ajuste os itens ou solicite autorização de um administrador.",
      );
      return;
    }

    if (procedimentosExtras.some((item) => !item.nome.trim())) {
      setError(
        "Escolha o procedimento em todos os itens adicionados, ou remova os que estiverem em branco.",
      );
      return;
    }

    if (cobrandoNaAvaliacao && !cobrancaNaAvaliacaoOk) {
      setError(
        "Esta é uma avaliação: nela entra só o sinal. Zere o valor do serviço ou marque que a cliente pagou o procedimento hoje.",
      );
      return;
    }

    if (totais.total > 0 && !formaConfig) {
      setError(
        "Cadastre ou selecione uma forma de pagamento ativa no Financeiro antes de finalizar uma venda com cobrança.",
      );
      return;
    }

    setConfirmando(true);
  }

  function handleFinalizarConfirmado() {
    if (finalizacaoEmAndamentoRef.current) {
      return;
    }

    const evolucaoClinica = evolucao.trim() || undefined;

    finalizacaoEmAndamentoRef.current = true;
    setError(null);

    startTransition(async () => {
      try {
        const resultado = await finalizarAtendimento({
          agendamentoId: currentAppointment.id,
          procedimentoRealizado: procedimentoFinal,
          procedimentoServicoId,
          profissional: undefined,
          valorCobrado: Math.max(0, valorServico),
          custoServico: Math.max(0, custoServico),
          procedimentosAdicionais: procedimentosExtras
            .filter((item) => item.nome.trim())
            .map((item) => ({
              nome: item.nome.trim(),
              procedimentoServicoId: item.servicoId,
              valor: Math.max(0, item.valor),
              custo: Math.max(0, item.custo),
              duracao: Math.max(15, item.duracao),
              evolucao: item.evolucao.trim() || undefined,
            })),
          produtos: itensProdutos.map((item) => ({
            produtoId: item.produtoId,
            quantidade: item.quantidade,
            valorUnitario: item.valorUnitario,
          })),
          kits: itensKits.map((item) => ({
            kitId: item.kitId,
            quantidade: item.quantidadeKits,
            componentes:
              item.tipo === "FLEXIVEL"
                ? item.componentes.map((componente) => ({
                    produtoId: componente.produtoId,
                    quantidade: componente.quantidadePorKit,
                  }))
                : undefined,
          })),
          permitirEstoqueNegativo,
          formaPagamento: formaConfig?.nome || "Não informado",
          formaPagamentoConfigId: formaConfig?.id || null,
          statusPagamento,
          evolucao: evolucaoClinica,
          pacoteSessaoIds: sessaoPacoteIds,
        });

        onFinalizado?.({
          agendamentoId: resultado.agendamentoId,
          procedimento: resultado.procedimento,
          valor: resultado.valor,
          evolucaoRegistrada: resultado.evolucaoStatus === "CONCLUIDA",
          dataAtendimento: resultado.dataAtendimento,
        });

        apagarRascunhos(currentAppointment.id);
        setFinalizado(true);
        setConfirmando(false);
      } catch (error) {
        finalizacaoEmAndamentoRef.current = false;
        setError(
          mensagemErroSeguro(
            error,
            "Não foi possível confirmar a finalização. Nada será reenviado automaticamente. Confira a mensagem e tente novamente.",
          ),
        );
        setConfirmando(false);
      }
    });
  }

  function concluirSemRetorno() {
    onClose();
  }

  // "Proximo horario" escolhido no fim: procedimento (pago) ou retorno sem custo.
  function agendarProximoTipo(tipo: TipoProximoHorario) {
    onClose();
    onAgendarRetorno?.(currentAppointment, { tipo });
  }

  function agendarRetornoAgora() {
    onClose();

    if (onAgendarRetorno) {
      // Se acabou de fechar um pacote, o retorno ja abre com o procedimento dele.
      const servicoDoPacote = pacoteRegistrado?.procedimentoId
        ? servicos.find((item) => item.id === pacoteRegistrado.procedimentoId)
        : null;

      onAgendarRetorno(
        currentAppointment,
        servicoDoPacote
          ? {
              procedimento: servicoDoPacote.nome,
              duracao: servicoDoPacote.duracaoPadrao,
              observacoes: `Sessão do ${pacoteRegistrado?.descricao || "pacote"}.`,
            }
          : undefined,
      );
    }
  }

  const evolucaoRegistradaNestaFinalizacao = Boolean(evolucao.trim());
  const etapa = finalizado ? "success" : isPending ? "saving" : confirmando ? "review" : "form";

  return (
    <div className="fixed inset-0 z-[110] h-[100dvh] overflow-hidden">
      <button
        type="button"
        aria-label="Fechar finalização do atendimento"
        onClick={finalizado ? concluirSemRetorno : limparEFechar}
        disabled={isPending}
        className="absolute inset-0 bg-slate-950/45 backdrop-blur-sm disabled:cursor-wait"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="finalizar-atendimento-title"
        className="absolute inset-0 flex h-[100dvh] min-h-0 w-full flex-col overflow-hidden bg-slate-50 shadow-2xl sm:inset-auto sm:left-1/2 sm:top-1/2 sm:h-auto sm:max-h-[calc(100dvh-2rem)] sm:w-[calc(100%-2rem)] sm:max-w-[680px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-3xl sm:border sm:border-slate-200"
      >
        <header className="shrink-0 border-b border-slate-200 bg-white px-4 py-3 sm:px-5 sm:py-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <div
                className={`flex size-10 shrink-0 items-center justify-center rounded-xl text-white shadow-sm ${
                  finalizado ? "bg-emerald-600" : "bg-violet-600"
                }`}
              >
                {finalizado ? (
                  <CheckCircle2 size={19} />
                ) : isPending ? (
                  <LoaderCircle size={19} className="animate-spin" />
                ) : (
                  <ClipboardCheck size={19} />
                )}
              </div>
              <div className="min-w-0">
                <p className="truncate text-[10px] font-bold uppercase tracking-[0.13em] text-slate-400">
                  {etapa === "success"
                    ? atendimentoRetorno
                      ? "Retorno concluído"
                      : "Atendimento e venda concluídos"
                    : etapa === "saving"
                      ? "Salvando com segurança"
                      : etapa === "review"
                        ? "Revisão final"
                        : atendimentoRetorno
                          ? "Retorno clínico gratuito"
                          : "Registro clínico e financeiro"}
                </p>
                <h2
                  id="finalizar-atendimento-title"
                  className="mt-0.5 truncate text-[17px] font-bold leading-5 text-slate-950"
                >
                  {etapa === "success"
                    ? "Finalizado com sucesso"
                    : etapa === "saving"
                      ? "Finalizando atendimento..."
                      : etapa === "review"
                        ? atendimentoRetorno
                          ? "Confira o registro do retorno"
                          : "Confira a composição da venda"
                        : atendimentoRetorno
                          ? "Finalizar retorno"
                          : "Finalizar atendimento"}
                </h2>
                <p className="mt-0.5 truncate text-xs text-slate-500">
                  {currentAppointment.cliente.nome}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={finalizado ? concluirSemRetorno : limparEFechar}
              disabled={isPending}
              className="shrink-0 rounded-xl border border-slate-200 bg-white p-2 text-slate-500 transition hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50"
              aria-label="Fechar"
            >
              <X size={17} />
            </button>
          </div>
        </header>

        {etapa === "success" ? (
          <>
            <main className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-5">
              <div className="space-y-4">
                <section className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
                  <div className="flex items-start gap-3">
                    <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white">
                      <Check size={19} />
                    </div>
                    <div>
                      <p className="text-sm font-bold text-emerald-900">
                        {atendimentoRetorno
                          ? "Retorno e histórico clínico atualizados"
                          : "Atendimento, venda e estoque atualizados"}
                      </p>
                      <p className="mt-1 text-xs leading-5 text-emerald-700">
                        {atendimentoRetorno
                          ? "O retorno permaneceu sem cobrança. Produtos adicionados, quando houver, seguem o fluxo normal de estoque e venda."
                          : "O histórico preservou preço vendido, custos do momento e produtos adicionados."}
                      </p>
                      {!evolucaoRegistradaNestaFinalizacao ? (
                        <p className="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
                          A evolução ficou pendente e já aparece na Central do Dia para preenchimento posterior.
                        </p>
                      ) : null}
                    </div>
                  </div>
                </section>

                <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex items-center gap-3">
                    <div className="flex size-11 items-center justify-center rounded-xl bg-violet-600 text-sm font-bold text-white">
                      {getInitials(currentAppointment.cliente.nome)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-slate-950">
                        {currentAppointment.cliente.nome}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        Serviço {formatCurrency(valorServico)} + produtos {formatCurrency(totais.totalProdutos)}
                      </p>
                      <OrigemRapida clienteId={currentAppointment.clienteId} origem={currentAppointment.cliente.origem} />
                    </div>
                    <p className="text-lg font-black text-violet-700">
                      {formatCurrency(totais.total)}
                    </p>
                  </div>
                </section>

                {!atendimentoRetorno ? (
                  <FecharPacoteCard
                    clienteId={currentAppointment.clienteId}
                    formasPagamento={formasPagamento}
                    onPacoteRegistrado={setPacoteRegistrado}
                    onAgendar={agendarRetornoAgora}
                    agendamentoBase={{
                      id: currentAppointment.id,
                      profissionalId: currentAppointment.profissionalId ?? null,
                      data: currentAppointment.data,
                      duracao: currentAppointment.duracao,
                    }}
                    procedimentos={servicos.map((servico) => ({
                      id: servico.id,
                      nome: servico.nome,
                      valorPadrao: Number(servico.valorPadrao || 0),
                      duracaoPadrao: servico.duracaoPadrao,
                    }))}
                  />
                ) : null}
              </div>
            </main>

            <footer className="shrink-0 space-y-2 border-t border-slate-200 bg-white p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-4">
              <p className="text-xs font-bold text-slate-700">Deixar próximo horário?</p>
              <ProximoHorarioOpcoes
                procedimento={currentAppointment.procedimento}
                onEscolher={agendarProximoTipo}
              />
              <button
                type="button"
                onClick={concluirSemRetorno}
                className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Agora não · voltar à agenda
              </button>
            </footer>
          </>

        ) : etapa === "saving" ? (
          <>
            <main
              className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-5"
              aria-live="polite"
              aria-busy="true"
            >
              <div className="flex min-h-full items-center justify-center py-6">
                <section className="w-full max-w-md rounded-3xl border border-violet-200 bg-white p-6 text-center shadow-sm">
                  <div className="mx-auto flex size-16 items-center justify-center rounded-2xl bg-violet-100 text-violet-700">
                    <LoaderCircle size={30} className="animate-spin" />
                  </div>
                  <h3 className="mt-5 text-lg font-black text-slate-950">
                    Finalizando atendimento...
                  </h3>
                  <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-slate-600">
                    Estamos salvando o atendimento e conferindo os registros de venda,
                    financeiro e estoque. Aguarde a confirmação antes de sair desta tela.
                  </p>
                  <div className="mt-5 rounded-2xl border border-violet-100 bg-violet-50 px-4 py-3 text-xs font-semibold leading-5 text-violet-800">
                    Não toque novamente em finalizar. Assim que o servidor confirmar,
                    esta tela mudará automaticamente para “Finalizado com sucesso”.
                  </div>
                </section>
              </div>
            </main>

            <footer className="shrink-0 border-t border-slate-200 bg-white p-3 sm:p-4">
              <div className="flex h-10 items-center justify-center gap-2 rounded-xl bg-violet-50 px-3 text-xs font-bold text-violet-800">
                <LoaderCircle size={16} className="animate-spin" />
                Salvando e conferindo os registros...
              </div>
            </footer>
          </>
        ) : etapa === "form" ? (
          <>
            <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3.5 sm:px-5 sm:py-5">
              <div className="space-y-3">
                {error ? (
                  <div className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 p-3.5">
                    <AlertCircle size={18} className="mt-0.5 shrink-0 text-rose-700" />
                    <p className="text-xs leading-5 text-rose-700">{error}</p>
                  </div>
                ) : null}

                <section className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
                  <div className="flex items-center gap-3">
                    <div className="flex size-10 items-center justify-center rounded-xl bg-violet-100 text-violet-700">
                      <UserRound size={18} />
                    </div>
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Cliente</p>
                      <p className="mt-0.5 text-sm font-bold text-slate-950">{currentAppointment.cliente.nome}</p>
                      <p className="mt-0.5 text-xs text-slate-500">{currentAppointment.profissional?.nome || "Profissional não definida"}</p>
                    </div>
                  </div>
                </section>

                <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
                  <label className="block border-b border-slate-100 p-4">
                    <div className="mb-2 flex items-center gap-2">
                      <Sparkles size={16} className="text-violet-600" />
                      <span className="text-xs font-bold text-slate-900">Procedimento realizado</span>
                    </div>
                    <textarea
                      value={procedimentoRealizado}
                      onChange={(event) => atualizarProcedimento(event.target.value)}
                      className="min-h-16 w-full resize-none rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-[13px] text-slate-900 outline-none focus:border-violet-400 focus:bg-white focus:ring-2 focus:ring-violet-100"
                    />
                  </label>

                  <label className="block border-b border-slate-100 p-4">
                    <div className="mb-1.5 flex items-center gap-2">
                      <ClipboardCheck size={16} className="text-violet-600" />
                      <span className="text-xs font-bold text-slate-900">Evolução da cliente, opcional agora</span>
                    </div>
                    {evolucaoRecuperada ? (
                      <p className="mb-2 rounded-lg bg-violet-50 px-2 py-1 text-[11px] font-semibold text-violet-800">
                        Recuperamos o texto que você já tinha escrito aqui. Confira antes de finalizar.
                      </p>
                    ) : null}
                    <textarea
                      value={evolucao}
                      onChange={(event) => {
                        setEvolucao(event.target.value);
                        guardarRascunho(chaveRascunho(currentAppointment.id), event.target.value);
                        setError(null);
                      }}
                      placeholder="Descreva agora ou deixe em branco para registrar depois."
                      className="min-h-24 w-full resize-none rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-[13px] text-slate-900 outline-none focus:border-violet-400 focus:bg-white focus:ring-2 focus:ring-violet-100"
                    />
                    <p className="mt-2 text-[11px] leading-4 text-slate-500">
                      Se ficar em branco, o atendimento será encerrado normalmente e a evolução entrará na fila de pendências.
                    </p>
                  </label>

                  {/* Envio de fotos direto aqui dentro: as fotos sao
                      anexadas junto com a evolucao, e sair da tela no meio
                      da finalizacao faria perder o que ja foi preenchido.
                      Vem fechado para nao poluir quem nao vai usar. */}
                  <details ref={fotosRef} className="scroll-mt-3 border-b border-slate-100 px-4 pb-4">
                    <summary className="flex cursor-pointer items-center gap-2 py-3 text-xs font-bold text-slate-900">
                      <Camera size={16} className="text-violet-600" />
                      Fotos da cliente, opcional agora
                      {fotosPendentes.pendentes > 0 ? (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                          {fotosPendentes.pendentes} sem salvar
                        </span>
                      ) : null}
                    </summary>

                    <div className="pt-1">
                      <ClienteFotoUploadForm
                        clienteId={currentAppointment.clienteId}
                        driveConfigurado={driveConfigurado ?? false}
                        onPendentesChange={setFotosPendentes}
                      />
                    </div>
                  </details>

                  <div className="p-4">
                    <div className="mb-3 flex items-center gap-2">
                      <WalletCards size={16} className="text-violet-600" />
                      <span className="text-xs font-bold text-slate-900">
                        {atendimentoRetorno
                          ? "Retorno sem cobrança"
                          : "Serviço e custo direto"}
                      </span>
                    </div>
                    {atendimentoRetorno ? (
                      <div className="mb-3 rounded-xl border border-cyan-200 bg-cyan-50 px-3 py-2.5 text-[11px] leading-4 text-cyan-800">
                        O serviço deste retorno permanece em R$ 0,00 e não gera receita. Produtos ou kits adicionados abaixo continuam sendo registrados normalmente.
                      </div>
                    ) : null}

                    {sinalDoAtendimento > 0 ||
                    (currentAppointment.sinalPago && !atendimentoRetorno) ? (
                      <div className="mb-3">
                        <AvisoSinalPago
                          valorSinal={sinalDoAtendimento}
                          cobrarAgora={
                            sinalDoAtendimento > 0
                              ? Math.max(0, totais.total - sinalAbatidoPrevisto)
                              : undefined
                          }
                        />
                      </div>
                    ) : null}

                    {pacotesComSessao.length > 0 ? (
                      <div className="mb-3 rounded-xl border border-violet-200 bg-violet-50 px-3 py-3">
                        <p className="text-sm font-bold text-violet-900">
                          Sessão de pacote
                        </p>
                        <p className="mt-0.5 text-xs text-violet-800">
                          {pacotesComSessao.length > 1
                            ? "Toque no pacote feito hoje. Pode marcar mais de um."
                            : "Toque no pacote se esta sessão for dele."}
                        </p>
                        <div className="mt-2 flex flex-col gap-2">
                          {pacotesComSessao.map((pacote) => {
                            const escolhido = sessaoPacoteIds.includes(pacote.id);
                            const feitas = pacote.sessoesFeitas ?? 0;
                            return (
                              <button
                                key={pacote.id}
                                type="button"
                                aria-pressed={escolhido}
                                onClick={() => alternarSessaoPacote(pacote.id)}
                                className={`flex min-h-12 items-center gap-3 rounded-xl border-2 px-3 py-2 text-left transition ${
                                  escolhido
                                    ? "border-violet-600 bg-violet-600 text-white"
                                    : "border-violet-200 bg-white text-violet-900 hover:bg-violet-100"
                                }`}
                              >
                                <span
                                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 text-sm font-black ${
                                    escolhido
                                      ? "border-white bg-white text-violet-700"
                                      : "border-violet-300 bg-white text-transparent"
                                  }`}
                                  aria-hidden
                                >
                                  ✓
                                </span>
                                <span className="min-w-0 flex-1">
                                  <span className="block break-words text-sm font-semibold leading-5">
                                    {pacote.descricao}
                                  </span>
                                  <span
                                    className={`block text-xs ${escolhido ? "text-violet-100" : "text-violet-700"}`}
                                  >
                                    {escolhido
                                      ? `Feito hoje: passa de ${feitas} para ${feitas + 1} de ${pacote.sessoes}`
                                      : `${feitas} de ${pacote.sessoes} feitas`}
                                  </span>
                                </span>
                              </button>
                            );
                          })}
                          <button
                            type="button"
                            onClick={() => setSessaoPacoteEscolha([])}
                            className={`min-h-11 rounded-xl border px-3 text-sm font-semibold transition ${
                              sessaoPacoteIds.length === 0
                                ? "border-slate-500 bg-slate-200 text-slate-900"
                                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                            }`}
                          >
                            {sessaoPacoteIds.length === 0 ? "✓ " : ""}Não é sessão de pacote
                          </button>
                        </div>
                        {pacotesMarcados.length > 0 ? (
                          <p className="mt-2 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
                            Ao finalizar:{" "}
                            {pacotesMarcados
                              .map(
                                (pacote) =>
                                  `${pacote.descricao} fica ${(pacote.sessoesFeitas ?? 0) + 1} de ${pacote.sessoes}`,
                              )
                              .join(" · ")}
                          </p>
                        ) : (
                          <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
                            Nenhum pacote marcado: a sessão não será contada.
                          </p>
                        )}
                      </div>
                    ) : null}

                    {pacotesDaCliente.some(
                      (pacote) => pacote.valorTotal - pacote.valorPago > 0.004,
                    ) ? (
                      <div className="mb-3">
                        <ReceberRestantePacoteCard
                          pacotes={pacotesDaCliente}
                          formasPagamento={formasPagamento}
                        />
                      </div>
                    ) : null}

                    {!atendimentoRetorno && pacotesDaCliente.length > 0 ? (
                      <div className="mb-3 rounded-xl border-2 border-amber-300 bg-amber-50 px-3 py-3">
                        <div className="flex items-start gap-2">
                          <AlertTriangle
                            size={16}
                            className="mt-0.5 shrink-0 text-amber-700"
                          />

                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold text-amber-900">
                              Esta cliente tem pacote em aberto
                            </p>

                            {pacotesDaCliente.map((pacote) => (
                              <p
                                key={pacote.id}
                                className="mt-1 text-[11px] leading-4 text-amber-800"
                              >
                                <strong>{pacote.descricao}</strong>: já pagou{" "}
                                {formatCurrency(pacote.valorPago)} de{" "}
                                {formatCurrency(pacote.valorTotal)}
                                {pacote.valorTotal - pacote.valorPago > 0
                                  ? ` (faltam ${formatCurrency(pacote.valorTotal - pacote.valorPago)})`
                                  : ""}
                                .
                              </p>
                            ))}

                            <p className="mt-2 text-[11px] leading-4 text-amber-800">
                              Se esta sessão faz parte do pacote, deixe o valor
                              em R$ 0,00 - o dinheiro dela já entrou pelo
                              pacote. Cobrar de novo aqui contaria a mesma
                              quantia duas vezes no faturamento.
                            </p>

                            {valorServico > 0 ? (
                              <button
                                type="button"
                                onClick={() => setValorServico(0)}
                                className="mt-2 inline-flex min-h-9 items-center justify-center rounded-lg bg-amber-600 px-3 text-[11px] font-bold text-white transition hover:bg-amber-700"
                              >
                                Zerar valor (faz parte do pacote)
                              </button>
                            ) : (
                              <p className="mt-2 text-[11px] font-bold text-emerald-700">
                                Valor já está em R$ 0,00 - nada será cobrado
                                nesta sessão.
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    ) : null}
                    {atendimentoAvaliacao ? (
                      <div className="mb-3 rounded-xl border-2 border-amber-300 bg-amber-50 px-3 py-3">
                        <div className="flex items-start gap-2">
                          <AlertTriangle
                            size={16}
                            className="mt-0.5 shrink-0 text-amber-700"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold text-amber-900">
                              Esta é uma avaliação
                            </p>
                            <p className="mt-1 text-[11px] leading-4 text-amber-800">
                              Na avaliação entra só o sinal (que se registra no
                              agendamento). O procedimento é cobrado no dia em
                              que for feito, com o valor cheio - o sistema
                              desconta o sinal sozinho. Lançar o procedimento
                              aqui faz a venda e o envio ao Google Ads caírem no
                              dia errado. Se a cliente fechou um pacote hoje, use
                              &quot;Registrar pacote&quot;.
                            </p>

                            {valorServico > 0 ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setValorServico(0);
                                  setCobrancaNaAvaliacaoOk(false);
                                }}
                                className="mt-2 inline-flex min-h-9 items-center justify-center rounded-lg bg-amber-600 px-3 text-[11px] font-bold text-white transition hover:bg-amber-700"
                              >
                                Zerar valor (avaliação não é venda)
                              </button>
                            ) : (
                              <p className="mt-2 text-[11px] font-bold text-emerald-700">
                                Valor do serviço em R$ 0,00 - correto para uma
                                avaliação.
                              </p>
                            )}

                            {cobrandoNaAvaliacao ? (
                              <label className="mt-2 flex items-start gap-2 rounded-lg border border-amber-300 bg-white/70 p-2.5">
                                <input
                                  type="checkbox"
                                  checked={cobrancaNaAvaliacaoOk}
                                  onChange={(event) =>
                                    setCobrancaNaAvaliacaoOk(event.target.checked)
                                  }
                                  className="mt-0.5 size-4"
                                />
                                <span className="text-[11px] font-semibold text-amber-900">
                                  A cliente pagou o procedimento hoje, mesmo
                                  sendo uma avaliação.
                                </span>
                              </label>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    ) : null}
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label>
                        <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-400">Valor vendido do serviço</span>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={valorServico}
                          disabled={atendimentoRetorno}
                          onChange={(event) => setValorServico(Math.max(0, Number(event.target.value) || 0))}
                          className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-semibold text-slate-900 outline-none focus:border-violet-400 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
                        />
                      </label>
                      <label>
                        <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-400">Custo direto deste atendimento</span>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={custoServico}
                          disabled={atendimentoRetorno}
                          onChange={(event) => setCustoServico(Math.max(0, Number(event.target.value) || 0))}
                          className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-semibold text-slate-900 outline-none focus:border-violet-400 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
                        />
                      </label>
                    </div>
                    <p className="mt-2 text-[11px] text-slate-500">
                      {atendimentoRetorno ? (
                        <>O retorno clínico não compõe faturamento nem custo de serviço.</>
                      ) : (
                        <>Margem do serviço: <strong className={valorServico - custoServico >= 0 ? "text-emerald-700" : "text-rose-700"}>{formatCurrency(valorServico - custoServico)}</strong>. O custo ficará congelado no histórico desta venda.</>
                      )}
                    </p>
                  </div>
                </section>

                <section className="rounded-2xl border border-emerald-200 bg-white p-4 shadow-sm">
                  <div className="mb-3 flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2">
                      <Sparkles size={16} className="mt-0.5 text-emerald-600" />
                      <div>
                        <p className="text-xs font-bold text-slate-900">
                          Outros procedimentos fechados agora
                        </p>
                        <p className="mt-0.5 text-[11px] leading-4 text-slate-500">
                          Para quando a cliente fecha outro procedimento durante
                          o atendimento. Cada um vira um atendimento próprio, com
                          evolução clínica separada, e entra no mesmo pagamento.
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={adicionarProcedimentoExtra}
                      className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 text-xs font-bold text-emerald-700 transition hover:bg-emerald-100"
                    >
                      <Plus size={14} />
                      Adicionar
                    </button>
                  </div>

                  {procedimentosExtras.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-slate-200 px-3 py-3 text-center text-[11px] text-slate-400">
                      Nenhum procedimento extra. Use o botão acima se a cliente
                      fechou algo a mais hoje.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {procedimentosExtras.map((extra) => (
                        <div
                          key={extra.chave}
                          className="rounded-xl border border-slate-200 bg-slate-50 p-3"
                        >
                          <div className="flex items-center gap-2">
                            <select
                              value={extra.servicoId ?? ""}
                              onChange={(event) =>
                                escolherServicoExtra(
                                  extra.chave,
                                  event.target.value,
                                )
                              }
                              className="h-10 min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-900 outline-none focus:border-emerald-400"
                            >
                              <option value="">Escolha o procedimento</option>
                              {servicos.map((servico) => (
                                <option key={servico.id} value={servico.id}>
                                  {servico.nome}
                                </option>
                              ))}
                            </select>

                            <button
                              type="button"
                              onClick={() =>
                                removerProcedimentoExtra(extra.chave)
                              }
                              aria-label="Remover procedimento"
                              className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-400 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>

                          <div className="mt-2 grid gap-2 sm:grid-cols-3">
                            <label>
                              <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-400">
                                Valor cobrado
                              </span>
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={extra.valor}
                                onChange={(event) =>
                                  alterarProcedimentoExtra(extra.chave, {
                                    valor: Math.max(
                                      0,
                                      Number(event.target.value) || 0,
                                    ),
                                  })
                                }
                                className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-900 outline-none focus:border-emerald-400"
                              />
                            </label>

                            <label>
                              <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-400">
                                Custo direto
                              </span>
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={extra.custo}
                                onChange={(event) =>
                                  alterarProcedimentoExtra(extra.chave, {
                                    custo: Math.max(
                                      0,
                                      Number(event.target.value) || 0,
                                    ),
                                  })
                                }
                                className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-900 outline-none focus:border-emerald-400"
                              />
                            </label>

                            <label>
                              <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-400">
                                Duração (min)
                              </span>
                              <input
                                type="number"
                                min="15"
                                step="5"
                                value={extra.duracao}
                                onChange={(event) =>
                                  alterarProcedimentoExtra(extra.chave, {
                                    duracao: Math.max(
                                      15,
                                      Number(event.target.value) || 30,
                                    ),
                                  })
                                }
                                className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-900 outline-none focus:border-emerald-400"
                              />
                            </label>
                          </div>

                          <label className="mt-2 block">
                            <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-400">
                              Evolução deste procedimento (opcional agora)
                            </span>
                            <textarea
                              rows={2}
                              value={extra.evolucao}
                              onChange={(event) => {
                                alterarProcedimentoExtra(extra.chave, {
                                  evolucao: event.target.value,
                                });
                                if (extra.nome.trim()) {
                                  guardarRascunho(
                                    chaveRascunho(currentAppointment.id, `extra:${extra.nome.trim()}`),
                                    event.target.value,
                                  );
                                }
                              }}
                              placeholder="Se deixar em branco, fica na fila de evoluções pendentes."
                              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-emerald-400"
                            />
                          </label>
                          {extra.nome.trim() && extra.valor <= 0 ? (
                            <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold leading-4 text-amber-800">
                              {extra.nome} está sem valor. Digite quanto foi cobrado (deixe 0 só se for cortesia).
                            </p>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="mb-3 flex items-center gap-2">
                    <Package size={16} className="text-violet-600" />
                    <div>
                      <p className="text-xs font-bold text-slate-900">Produtos vendidos junto</p>
                      <p className="mt-0.5 text-[11px] text-slate-500">A baixa no estoque será automática ao confirmar.</p>
                    </div>
                  </div>
                  <ProdutosVendaEditor
                    produtos={produtos}
                    itens={itensProdutos}
                    onChange={setItensProdutos}
                    compact
                    podeExcederEstoque={podeAutorizarEstoqueNegativo}
                  />
                </section>

                <section className="rounded-2xl border border-violet-200 bg-white p-4 shadow-sm">
                  <div className="mb-3 flex items-center gap-2">
                    <Package size={16} className="text-violet-600" />
                    <div>
                      <p className="text-xs font-bold text-slate-900">Kits vendidos junto</p>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        O sistema baixa automaticamente cada produto que compõe o kit.
                      </p>
                    </div>
                  </div>
                  <KitsVendaEditor
                    kits={kits}
                    itens={itensKits}
                    onChange={setItensKits}
                    compact
                  />
                </section>

                {estoqueInsuficiente.length > 0 ? (
                  <section className="rounded-2xl border border-amber-300 bg-amber-50 p-4">
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle size={18} className="mt-0.5 shrink-0 text-amber-700" />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-amber-900">Estoque insuficiente</p>
                        <p className="mt-1 text-[11px] leading-5 text-amber-800">
                          {estoqueInsuficiente
                            .map((item) => `${item.nome}: precisa ${item.necessario}, disponível ${item.disponivel}`)
                            .join("; ")}
                        </p>
                        {podeAutorizarEstoqueNegativo ? (
                          <label className="mt-3 flex items-start gap-2 rounded-xl border border-amber-300 bg-white/70 p-3">
                            <input
                              type="checkbox"
                              checked={permitirEstoqueNegativo}
                              onChange={(event) => setPermitirEstoqueNegativo(event.target.checked)}
                              className="mt-0.5 size-4"
                            />
                            <span className="text-xs font-semibold text-amber-900">
                              Autorizar estoque negativo nesta finalização. A autorização ficará registrada.
                            </span>
                          </label>
                        ) : (
                          <p className="mt-2 text-[11px] font-semibold text-amber-900">
                            Ajuste os itens ou solicite autorização de um administrador.
                          </p>
                        )}
                      </div>
                    </div>
                  </section>
                ) : null}

                <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label>
                      <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-400">Forma de pagamento</span>
                      <select
                        value={formaPagamentoConfigId ? String(formaPagamentoConfigId) : ""}
                        onChange={(event) =>
                          setFormaPagamentoConfigId(
                            event.target.value ? Number(event.target.value) : null,
                          )
                        }
                        disabled={formasPagamento.length === 0}
                        className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 outline-none focus:border-violet-400 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {formasPagamento.length === 0 ? (
                          <option value="">Nenhuma forma ativa cadastrada</option>
                        ) : (
                          formasPagamento.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.nome}
                            </option>
                          ))
                        )}
                      </select>
                    </label>
                    <label>
                      <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-400">Status</span>
                      <select
                        value={statusPagamento}
                        onChange={(event) => setStatusPagamento(event.target.value)}
                        className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 outline-none focus:border-violet-400"
                      >
                        <option value="Pago">Pago</option>
                        <option value="Pendente">Pendente / a receber</option>
                      </select>
                    </label>
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <ResumoValor label="Serviço" value={valorServico} />
                    {totais.totalExtras > 0 ? (
                      <ResumoValor
                        label="Outros procedimentos"
                        value={totais.totalExtras}
                      />
                    ) : null}
                    <ResumoValor label="Produtos" value={totais.totalProdutos} />
                    <ResumoValor label="Custo direto" value={totais.custo} />
                    <ResumoValor label="Total da venda" value={totais.total} destaque />
                  </div>
                  {totais.total > 0 && formaConfig ? (
                    <div className="mt-3 rounded-xl border border-violet-100 bg-violet-50/70 p-3">
                      <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-[11px] sm:grid-cols-4">
                        <ResumoPagamento label="Taxa" value={formatCurrency(pagamentoPrevisto.taxaPagamento)} />
                        <ResumoPagamento label="Líquido" value={formatCurrency(pagamentoPrevisto.valorLiquido)} />
                        <ResumoPagamento
                          label="Prazo"
                          value={formaConfig.prazoDias > 0 ? `D+${formaConfig.prazoDias}` : "Mesmo dia"}
                        />
                        <ResumoPagamento
                          label="Margem após taxa"
                          value={`${formatCurrency(pagamentoPrevisto.margemLiquida)} · ${pagamentoPrevisto.margemLiquidaPercentual.toFixed(1).replace(".", ",")}%`}
                          negativo={pagamentoPrevisto.margemLiquida < 0}
                        />
                      </div>
                      <p className="mt-2 text-[10px] leading-4 text-violet-700">
                        Taxa configurada: {pagamentoPrevisto.taxaPercentual.toFixed(2).replace(".", ",")}% + {formatCurrency(pagamentoPrevisto.taxaFixa)} por transação.
                      </p>
                    </div>
                  ) : totais.total > 0 ? (
                    <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-800">
                      Nenhuma forma de pagamento ativa está disponível. Cadastre uma no Financeiro antes de concluir a cobrança.
                    </p>
                  ) : null}
                  <p className="mt-3 text-right text-xs text-slate-500">
                    Margem direta antes das taxas: <strong className={totais.margem >= 0 ? "text-emerald-700" : "text-rose-700"}>{formatCurrency(totais.margem)} ({totais.margemPercentual.toFixed(1).replace(".", ",")}%)</strong>
                  </p>
                </section>
              </div>
            </main>

            <footer className="shrink-0 border-t border-slate-200 bg-white p-3 sm:p-4">
              {error ? (
                // Aviso tambem perto do botao: quem esta no fim da tela via
                // so que "nao acontecia nada".
                <p role="alert" className="mb-2 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-semibold leading-4 text-rose-700">
                  <AlertCircle size={14} className="mt-0.5 shrink-0" />
                  <span>{error}</span>
                </p>
              ) : fotosPendentes.pendentes > 0 ? (
                <p className="mb-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-semibold leading-4 text-amber-800">
                  {fotosPendentes.pendentes === 1 ? "1 foto ainda não foi salva." : `${fotosPendentes.pendentes} fotos ainda não foram salvas.`} Salve antes de finalizar.
                </p>
              ) : null}
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={limparEFechar} className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50">Cancelar</button>
                <button type="button" onClick={validarAntesDeConfirmar} className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-violet-600 px-3 text-xs font-semibold text-white hover:bg-violet-700">
                  <ClipboardCheck size={15} /> Revisar {formatCurrency(totais.total)}
                </button>
              </div>
            </footer>
          </>
        ) : (
          <>
            <main className="min-h-0 flex-1 overflow-y-auto px-3 py-3.5 sm:px-5 sm:py-5">
              <div className="space-y-3">
                {error ? (
                  <div className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 p-3.5">
                    <AlertCircle size={18} className="mt-0.5 text-rose-700" />
                    <p className="text-xs text-rose-700">{error}</p>
                  </div>
                ) : null}

                <section className="rounded-2xl border border-amber-200 bg-amber-50 p-3.5">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle size={18} className="mt-0.5 shrink-0 text-amber-700" />
                    <div>
                      <p className="text-xs font-bold text-amber-900">Confirmar finalização?</p>
                      <p className="mt-1 text-[11px] leading-4 text-amber-800">
                        {atendimentoRetorno
                          ? "Esta operação conclui o retorno sem gerar receita de serviço. Produtos e kits, quando adicionados, seguem o fluxo normal de venda e estoque."
                          : "Esta operação conclui o atendimento, a venda, o financeiro e as baixas de estoque em uma única transação."}
                        {!evolucaoRegistradaNestaFinalizacao
                          ? " A evolução será marcada como pendente para preenchimento posterior."
                          : " A evolução será registrada agora."}
                      </p>
                    </div>
                  </div>
                </section>

                <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <ResumoLinha label="Cliente" value={currentAppointment.cliente.nome} />
                  {/* Cada procedimento com o seu valor (antes o extra nao aparecia
                      aqui e nao dava para saber se tinha entrado). */}
                  <div className="border-b border-slate-100 py-2.5">
                    <p className="text-xs text-slate-500">
                      {procedimentosExtras.length > 0 ? "Procedimentos" : "Procedimento"}
                    </p>
                    <div className="mt-1.5 space-y-1.5">
                      {[
                        { chave: "principal", nome: procedimentoFinal, valor: valorServico },
                        ...procedimentosExtras
                          .filter((item) => item.nome.trim())
                          .map((item) => ({ chave: item.chave, nome: item.nome.trim(), valor: item.valor })),
                      ].map((item) => (
                        <div key={item.chave} className="flex items-start justify-between gap-3 text-xs">
                          <span className="min-w-0 break-words font-semibold text-slate-800">{item.nome}</span>
                          <span className="shrink-0 text-right">
                            <strong className="text-slate-900">{formatCurrency(item.valor)}</strong>
                            {item.valor <= 0 && !atendimentoRetorno && !atendimentoAvaliacao ? (
                              <span className="block text-[10px] font-bold text-amber-700">sem valor · confira</span>
                            ) : null}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                  {pacotesComSessao.length > 0 ? (
                    <div className="border-b border-slate-100 py-2.5">
                      <p className="text-xs text-slate-500">Pacote</p>
                      {pacotesMarcados.length > 0 ? (
                        <div className="mt-1.5 space-y-1">
                          {pacotesMarcados.map((pacote) => (
                            <div key={pacote.id} className="flex items-start justify-between gap-3 text-xs">
                              <span className="min-w-0 break-words font-semibold text-slate-800">{pacote.descricao}</span>
                              <strong className="shrink-0 text-violet-700">
                                fica {(pacote.sessoesFeitas ?? 0) + 1} de {pacote.sessoes}
                              </strong>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="mt-1 text-xs font-bold text-amber-700">
                          Nenhum pacote marcado: a sessão não será contada
                        </p>
                      )}
                    </div>
                  ) : null}
                  <ResumoLinha label="Produtos" value={formatCurrency(totais.totalProdutos)} />
                  <ResumoLinha label="Total" value={formatCurrency(totais.total)} forte />
                  {sinalAbatidoPrevisto > 0 ? (
                    <>
                      <ResumoLinha label="Sinal já recebido" value={`- ${formatCurrency(sinalAbatidoPrevisto)}`} />
                      <ResumoLinha label="Cobrar agora" value={formatCurrency(Math.max(0, totais.total - sinalAbatidoPrevisto))} forte />
                    </>
                  ) : null}
                  <ResumoLinha label="Custo direto histórico" value={formatCurrency(totais.custo)} />
                  <ResumoLinha label="Margem direta" value={`${formatCurrency(totais.margem)} · ${totais.margemPercentual.toFixed(1).replace(".", ",")}%`} />
                  <ResumoLinha
                    label="Pagamento"
                    value={`${formaConfig?.nome || "Sem forma configurada"} · ${statusPagamento}`}
                  />
                  {totais.total > 0 && formaConfig ? (
                    <>
                      <ResumoLinha label="Taxa prevista" value={formatCurrency(pagamentoPrevisto.taxaPagamento)} />
                      <ResumoLinha label="Valor líquido" value={formatCurrency(pagamentoPrevisto.valorLiquido)} forte />
                      <ResumoLinha
                        label="Prazo configurado"
                        value={formaConfig.prazoDias > 0 ? `D+${formaConfig.prazoDias}` : "Mesmo dia"}
                      />
                    </>
                  ) : null}
                  <ResumoLinha
                    label="Evolução"
                    value={
                      evolucaoRegistradaNestaFinalizacao
                        ? "Será registrada agora"
                        : "Ficará pendente para depois"
                    }
                  />
                </section>

                {itensProdutos.length > 0 ? (
                  <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Produtos</p>
                    <div className="mt-2 space-y-2">
                      {itensProdutos.map((item) => (
                        <div key={item.produtoId} className="flex justify-between gap-3 text-xs">
                          <span className="text-slate-600">{item.quantidade}x {item.nome}</span>
                          <strong className="text-slate-900">{formatCurrency(item.valorUnitario * item.quantidade)}</strong>
                        </div>
                      ))}
                    </div>
                  </section>
                ) : null}

                {itensKits.length > 0 ? (
                  <section className="rounded-2xl border border-violet-200 bg-violet-50 p-4 shadow-sm">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-violet-500">Kits</p>
                    <div className="mt-2 space-y-3">
                      {itensKits.map((item) => (
                        <div key={item.clientKey} className="text-xs">
                          <div className="flex justify-between gap-3">
                            <span className="font-semibold text-slate-700">
                              {item.quantidadeKits}x {item.nome}
                            </span>
                            <strong className="text-slate-900">
                              {formatCurrency(
                                valorUnitarioKit(item) * item.quantidadeKits,
                              )}
                            </strong>
                          </div>
                          <p className="mt-1 text-[10px] leading-4 text-slate-500">
                            {item.componentes
                              .map(
                                (componente) =>
                                  `${componente.quantidadePorKit}x ${componente.nome} por kit`,
                              )
                              .join(", ")}
                          </p>
                        </div>
                      ))}
                    </div>
                  </section>
                ) : null}

                <section className="rounded-2xl border border-violet-200 bg-violet-50 p-3.5">
                  <div className="flex items-start gap-2.5">
                    <RotateCcw size={17} className="mt-0.5 text-violet-700" />
                    <p className="text-[11px] leading-4 text-violet-800">Após confirmar, você poderá deixar o próximo horário ou voltar para a agenda.</p>
                  </div>
                </section>
              </div>
            </main>

            <footer className="shrink-0 border-t border-slate-200 bg-white p-3 sm:p-4">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmando(false);
                    setError(null);
                  }}
                  disabled={isPending}
                  className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Voltar
                </button>
                <button
                  type="button"
                  onClick={handleFinalizarConfirmado}
                  disabled={isPending}
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <CheckCircle2 size={15} />
                  {isPending
                    ? "Finalizando..."
                    : evolucaoRegistradaNestaFinalizacao
                      ? `Confirmar ${formatCurrency(totais.total)}`
                      : "Finalizar e deixar evolução pendente"}
                </button>
              </div>
            </footer>
          </>
        )}
      </div>
    </div>
  );
}

function ResumoPagamento({
  label,
  value,
  negativo = false,
}: {
  label: string;
  value: string;
  negativo?: boolean;
}) {
  return (
    <div>
      <p className="font-semibold uppercase tracking-wide text-violet-500">{label}</p>
      <p className={`mt-0.5 font-bold ${negativo ? "text-rose-700" : "text-slate-900"}`}>
        {value}
      </p>
    </div>
  );
}

function ResumoValor({
  label,
  value,
  destaque = false,
}: {
  label: string;
  value: number;
  destaque?: boolean;
}) {
  return (
    <div className={`rounded-xl border p-2.5 ${destaque ? "border-violet-200 bg-violet-50" : "border-slate-200 bg-slate-50"}`}>
      <p className="text-[9px] font-bold uppercase tracking-wide text-slate-400">{label}</p>
      <p className={`mt-1 text-sm font-black ${destaque ? "text-violet-800" : "text-slate-900"}`}>{formatCurrency(value)}</p>
    </div>
  );
}

function ResumoLinha({
  label,
  value,
  forte = false,
}: {
  label: string;
  value: string;
  forte?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-slate-100 py-2.5 last:border-0">
      <span className="text-xs text-slate-500">{label}</span>
      <span className={`text-right text-xs ${forte ? "font-black text-violet-700" : "font-bold text-slate-900"}`}>{value}</span>
    </div>
  );
}