"use server";

import { revalidatePath } from "next/cache";

import { requirePermission } from "@/lib/auth";
import {
  ORIGEM_CONTA_FIXA,
  competenciaAtual,
  gerarContasFixasPendentes,
  proximaCompetencia,
  vencimentoNaCompetencia,
} from "@/lib/contas-fixas";
import { prisma } from "@/lib/prisma";

function revalidar() {
  revalidatePath("/financeiro");
  revalidatePath("/gestao");
  revalidatePath("/relatorios");
  revalidatePath("/");
}

function arredondar(valor: number) {
  return Math.round((Number(valor) || 0) * 100) / 100;
}

export type SalvarContaFixaInput = {
  id?: number | null;
  nome: string;
  valor: number;
  diaVencimento: number;
  categoria?: string | null;
  contaFinanceiraId?: number | null;
  valorVariavel?: boolean;
  // So no cadastro: comecar a lancar neste mes ou so a partir do proximo.
  comecar?: "este" | "proximo";
  observacoes?: string | null;
};

export async function salvarContaFixa(dados: SalvarContaFixaInput) {
  const usuario = await requirePermission("financeiro.gerenciar");

  const nome = dados.nome?.trim();
  const valor = arredondar(dados.valor);
  const dia = Math.trunc(Number(dados.diaVencimento));
  if (!nome) throw new Error("Informe o nome da conta (ex.: Aluguel).");
  if (valor <= 0) throw new Error("Informe um valor maior que zero.");
  if (!dia || dia < 1 || dia > 31) throw new Error("O dia do vencimento vai de 1 a 31.");

  const base = {
    nome,
    valor,
    diaVencimento: dia,
    categoria: dados.categoria?.trim() || null,
    contaFinanceiraId: dados.contaFinanceiraId || null,
    valorVariavel: Boolean(dados.valorVariavel),
    observacoes: dados.observacoes?.trim() || null,
  };

  if (dados.id) {
    const id = Math.trunc(Number(dados.id));
    await prisma.$transaction(async (tx) => {
      await tx.contaFixa.update({ where: { id }, data: base });

      // As contas ainda NAO pagas acompanham a mudanca (valor, nome, dia).
      // Parcela adiada continua na data combinada: so o "vencimento normal" muda.
      const pendentes = await tx.lancamento.findMany({
        where: { contaFixaId: id, statusPagamento: "Pendente" },
        select: { id: true, competencia: true, vencimentoOriginal: true },
      });
      for (const item of pendentes) {
        const novoNormal = item.competencia
          ? vencimentoNaCompetencia(item.competencia, dia)
          : undefined;
        const adiada = Boolean(item.vencimentoOriginal);
        const vencimento = adiada ? undefined : novoNormal;
        await tx.lancamento.update({
          where: { id: item.id },
          data: {
            descricao: nome,
            valor,
            valorLiquido: valor,
            categoria: base.categoria,
            contaFinanceiraId: base.contaFinanceiraId,
            ...(vencimento ? { vencimento, data: vencimento } : {}),
            ...(adiada && novoNormal ? { vencimentoOriginal: novoNormal } : {}),
          },
        });
      }

      await tx.auditoria.create({
        data: {
          modulo: "Financeiro",
          acao: "Conta fixa alterada",
          entidade: "ContaFixa",
          entidadeId: String(id),
          usuario: usuario.email,
          detalhes: `${nome} · R$ ${valor.toFixed(2)} · todo dia ${dia}.`,
        },
      });
    });
  } else {
    const atual = competenciaAtual();
    const criada = await prisma.contaFixa.create({
      data: {
        ...base,
        status: "Ativa",
        inicioCompetencia: dados.comecar === "proximo" ? proximaCompetencia(atual) : atual,
      },
    });
    await prisma.auditoria.create({
      data: {
        modulo: "Financeiro",
        acao: "Conta fixa cadastrada",
        entidade: "ContaFixa",
        entidadeId: String(criada.id),
        usuario: usuario.email,
        detalhes: `${nome} · R$ ${valor.toFixed(2)} · todo dia ${dia}.`,
      },
    });
    await gerarContasFixasPendentes();
  }

  revalidar();
  return { ok: true };
}

/**
 * Pausar ou encerrar: as contas ainda nao pagas sao canceladas (ficam no
 * historico, fora do saldo). Reativar volta a lancar a partir deste mes.
 */
export async function alterarSituacaoContaFixa(id: number, situacao: "Ativa" | "Pausada" | "Encerrada") {
  const usuario = await requirePermission("financeiro.gerenciar");
  const contaId = Math.trunc(Number(id));
  if (!["Ativa", "Pausada", "Encerrada"].includes(situacao)) throw new Error("Situação inválida.");

  await prisma.$transaction(async (tx) => {
    const conta = await tx.contaFixa.findUnique({ where: { id: contaId } });
    if (!conta) throw new Error("Conta fixa não encontrada.");

    if (situacao === "Ativa") {
      await tx.contaFixa.update({
        where: { id: contaId },
        data: { status: "Ativa", inicioCompetencia: competenciaAtual() },
      });
    } else {
      await tx.contaFixa.update({ where: { id: contaId }, data: { status: situacao } });
      await tx.lancamento.updateMany({
        where: { contaFixaId: contaId, statusPagamento: "Pendente" },
        data: {
          statusPagamento: "Cancelado",
          observacoes: `Conta fixa ${situacao === "Pausada" ? "pausada" : "encerrada"} antes do pagamento.`,
        },
      });
    }

    await tx.auditoria.create({
      data: {
        modulo: "Financeiro",
        acao: `Conta fixa ${situacao === "Ativa" ? "reativada" : situacao.toLowerCase()}`,
        entidade: "ContaFixa",
        entidadeId: String(contaId),
        usuario: usuario.email,
        detalhes: conta.nome,
      },
    });
  });

  if (situacao === "Ativa") await gerarContasFixasPendentes();
  revalidar();
  return { ok: true };
}

/** "Paguei": confirma a conta do mes com o valor real e a data do pagamento. */
export async function pagarContaFixa(dados: {
  lancamentoId: number;
  valor: number;
  data: string; // aaaa-mm-dd
  contaFinanceiraId?: number | null;
  formaPagamento?: string | null;
}) {
  const usuario = await requirePermission("financeiro.gerenciar");
  const id = Math.trunc(Number(dados.lancamentoId));
  const valor = arredondar(dados.valor);
  if (valor <= 0) throw new Error("Informe o valor pago.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dados.data || "")) throw new Error("Informe a data do pagamento.");

  const existente = await prisma.lancamento.findUnique({
    where: { id },
    select: { id: true, contaFixaId: true, statusPagamento: true, descricao: true, contaFinanceiraId: true, formaPagamento: true },
  });
  if (!existente || !existente.contaFixaId) throw new Error("Conta não encontrada.");
  if (existente.statusPagamento !== "Pendente") {
    return { ok: false, mensagem: "Esta conta já foi paga ou cancelada." };
  }

  const atualizado = await prisma.lancamento.updateMany({
    where: { id, statusPagamento: "Pendente" },
    data: {
      statusPagamento: "Pago",
      valor,
      valorLiquido: valor,
      data: new Date(`${dados.data}T12:00:00-03:00`),
      contaFinanceiraId: dados.contaFinanceiraId || existente.contaFinanceiraId,
      formaPagamento: dados.formaPagamento?.trim() || existente.formaPagamento,
      origem: ORIGEM_CONTA_FIXA,
    },
  });
  if (atualizado.count !== 1) {
    return { ok: false, mensagem: "Esta conta foi alterada por outra pessoa. Atualize a página." };
  }

  await prisma.auditoria.create({
    data: {
      modulo: "Financeiro",
      acao: "Conta fixa paga",
      entidade: "Lancamento",
      entidadeId: String(id),
      usuario: usuario.email,
      detalhes: `${existente.descricao} · R$ ${valor.toFixed(2)} em ${dados.data}.`,
    },
  });

  revalidar();
  return { ok: true, mensagem: `${existente.descricao} marcada como paga.` };
}

function diaFormatadoBr(data: Date) {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" }).format(data);
}

function diaISOBrasilia(data: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(data);
}

/**
 * Adiar UMA parcela (so a daquele mes) para outra data, sem pagar e sem mudar a
 * regra da conta fixa. Ela deixa de aparecer como atrasada e passa a vencer na
 * nova data. Adiar de volta para o dia normal desfaz o adiamento.
 */
export async function adiarParcelaContaFixa(dados: { lancamentoId: number; novaData: string }) {
  const usuario = await requirePermission("financeiro.gerenciar");
  const id = Math.trunc(Number(dados.lancamentoId));
  const novaData = String(dados.novaData || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(novaData)) throw new Error("Escolha a nova data.");

  const hoje = diaISOBrasilia(new Date());
  if (novaData < hoje) return { ok: false, mensagem: "A nova data precisa ser hoje ou depois." };
  const [ano, mes, dia] = hoje.split("-").map(Number);
  const limite = new Date(Date.UTC(ano + 1, mes - 1, dia)).toISOString().slice(0, 10);
  if (novaData > limite) return { ok: false, mensagem: "Escolha uma data até 1 ano para frente." };

  const existente = await prisma.lancamento.findUnique({
    where: { id },
    select: {
      id: true,
      contaFixaId: true,
      statusPagamento: true,
      descricao: true,
      vencimento: true,
      vencimentoOriginal: true,
      data: true,
    },
  });
  if (!existente || !existente.contaFixaId) throw new Error("Conta não encontrada.");
  if (existente.statusPagamento !== "Pendente") {
    return { ok: false, mensagem: "Esta conta já foi paga ou cancelada." };
  }

  const normal = existente.vencimentoOriginal ?? existente.vencimento ?? existente.data;
  const vencimento = new Date(`${novaData}T12:00:00-03:00`);
  const voltouAoNormal = diaISOBrasilia(normal) === novaData;

  const atualizado = await prisma.lancamento.updateMany({
    where: { id, statusPagamento: "Pendente" },
    data: {
      vencimento,
      data: vencimento,
      vencimentoOriginal: voltouAoNormal ? null : normal,
    },
  });
  if (atualizado.count !== 1) {
    return { ok: false, mensagem: "Esta conta foi alterada por outra pessoa. Atualize a página." };
  }

  await prisma.auditoria.create({
    data: {
      modulo: "Financeiro",
      acao: voltouAoNormal ? "Adiamento de conta fixa desfeito" : "Conta fixa adiada",
      entidade: "Lancamento",
      entidadeId: String(id),
      usuario: usuario.email,
      detalhes: `${existente.descricao}: vencimento normal ${diaFormatadoBr(normal)}, agora ${diaFormatadoBr(vencimento)}.`,
    },
  });

  revalidar();
  return {
    ok: true,
    mensagem: voltouAoNormal
      ? `${existente.descricao} voltou para o vencimento normal (${diaFormatadoBr(vencimento)}).`
      : `${existente.descricao} adiada para ${diaFormatadoBr(vencimento)}.`,
  };
}
