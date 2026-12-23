"use server";

import { enviarAgendamentoConfirmado } from "@/lib/agendamento-confirmado";
import { buscarDisponibilidadeAgenda } from "@/actions/agendamento.actions";
import { requirePermission } from "@/lib/auth";
import { aplicarImpostoMetaManuais } from "@/lib/gasto-meta-ads";
import { ajustarValorPrevistoDoLead } from "@/lib/valor-previsto-lead";
import { prisma } from "@/lib/prisma";
import { diaValido, diasEntre, distribuirValor } from "@/lib/gasto-google-ads";
import { sincronizarSinalNoTx, valorSinalPadrao } from "@/lib/sinal";
import { avisarNovoAgendamento } from "@/lib/aviso-agendamento";
import { revalidatePath } from "next/cache";
import { esquecerAlertasAnuncios } from "@/lib/alerta-anuncios";
import type { LeadEtapa } from "@/app/(app)/marketing/types";

// O codigo de atendimento vem do clique no botao de WhatsApp da landing page
// (ex.: SR-LIM-GPTPJ). Guardamos sempre em maiusculo e sem espacos para que a
// busca funcione independente de como foi digitado.
function normalizarCodigoAtendimento(valor?: string) {
  const limpo = (valor || "").trim().toUpperCase();
  return limpo || null;
}

export type CriarLeadInput = {
  nome: string;
  telefone?: string;
  origem?: string;
  interesse?: string;
  etapa: string;
  valorPrevisto: number;
  observacoes?: string;
  campanhaId?: number | null;
  codigoAtendimento?: string;
  resolucaoTelefone?: "vincular" | "pessoa_diferente";
  clienteIdVinculo?: number | null;
};

export type AtualizarLeadInput = CriarLeadInput & {
  id: number;
};

function normalizarUtmCampaign(valor?: string) {
  const limpo = (valor || "").trim().toLowerCase();
  return limpo || null;
}

export type CriarCampanhaInput = {
  nome: string;
  canal: string;
  utmCampaign?: string;
  investimento: number;
  leads?: number;
  status: string;
  inicio?: string;
  fim?: string;
  observacoes?: string;
  // Procedimento da campanha (Ranking dos procedimentos).
  procedimentoServicoId?: number | null;
};

export type AgendarAvaliacaoLeadInput = {
  leadId: number;
  profissionalId: number;
  procedimento: string;
  data: string;
  hora: string;
  duracao: number;
  valor: number;
  sinalPago?: boolean;
  // Valor do sinal (padrao em Configuracoes > Agenda). Vai para o Financeiro.
  valorSinal?: number;
  permitirEncaixeSemIntervalo?: boolean;
};

function limparTexto(value?: string | null) {
  const texto = value?.trim();
  return texto ? texto : null;
}

function limparNumero(value: number) {
  return Number.isFinite(value) ? value : 0;
}

function normalizarTelefone(value?: string | null) {
  return (value || "").replace(/\D/g, "");
}

function dataSeguimento(value?: string | null) {
  if (!value) return null;
  return new Date(`${value}T12:00:00-03:00`);
}

function dataSeguimentoAutomaticoEmDias(dias: number) {
  const formatador = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });

  const hoje = formatador.format(new Date());
  const base = new Date(`${hoje}T12:00:00-03:00`);
  const alvo = new Date(base.getTime() + dias * 24 * 60 * 60 * 1000);

  return dataSeguimento(formatador.format(alvo));
}

async function localizarClientePorTelefone(telefone?: string | null) {
  const alvo = normalizarTelefone(telefone);
  if (alvo.length < 8) return null;

  const candidatos = await prisma.cliente.findMany({
    where: {
      OR: [{ telefone: { not: "" } }, { whatsapp: { not: null } }],
    },
    select: {
      id: true,
      nome: true,
      telefone: true,
      whatsapp: true,
    },
    take: 1500,
  });

  return (
    candidatos.find((cliente) => {
      const telefoneCliente = normalizarTelefone(cliente.telefone);
      const whatsappCliente = normalizarTelefone(cliente.whatsapp);
      return telefoneCliente === alvo || whatsappCliente === alvo;
    }) || null
  );
}

async function localizarLeadAtivoDuplicado(telefone?: string | null, ignoreId?: number) {
  const alvo = normalizarTelefone(telefone);
  if (alvo.length < 8) return null;

  const candidatos = await prisma.lead.findMany({
    where: {
      telefone: { not: null },
      etapa: { notIn: ["Convertido", "Perdido"] },
      ...(ignoreId ? { id: { not: ignoreId } } : {}),
    },
    select: {
      id: true,
      nome: true,
      telefone: true,
      etapa: true,
    },
    take: 1500,
  });

  return candidatos.find((lead) => normalizarTelefone(lead.telefone) === alvo) || null;
}

async function registrarInteracao(leadId: number, tipo: string, descricao?: string | null) {
  await prisma.leadInteracao.create({
    data: {
      leadId,
      tipo,
      descricao: limparTexto(descricao),
    },
  });
}

export async function verificarTelefoneLead(telefone?: string | null) {
  await requirePermission("marketing.gerenciar");

  const [clienteExistente, leadAtivo] = await Promise.all([
    localizarClientePorTelefone(telefone),
    localizarLeadAtivoDuplicado(telefone),
  ]);

  return {
    clienteExistente: clienteExistente
      ? {
          id: clienteExistente.id,
          nome: clienteExistente.nome,
          telefone: clienteExistente.telefone,
          whatsapp: clienteExistente.whatsapp,
        }
      : null,
    leadAtivo: leadAtivo
      ? {
          id: leadAtivo.id,
          nome: leadAtivo.nome,
          telefone: leadAtivo.telefone,
          etapa: leadAtivo.etapa,
        }
      : null,
  };
}

async function converterLeadInterno(id: number) {
  const lead = await prisma.lead.findUnique({ where: { id } });

  if (!lead) {
    throw new Error("Lead não encontrado.");
  }

  let clienteId = lead.clienteId;

  if (!clienteId && !lead.ignorarVinculoTelefone) {
    const existente = await localizarClientePorTelefone(lead.telefone);
    clienteId = existente?.id || null;
  }

  const resultado = await prisma.$transaction(async (tx) => {
    if (!clienteId) {
      const cliente = await tx.cliente.create({
        data: {
          nome: lead.nome,
          telefone: lead.telefone?.trim() || "Não informado",
          whatsapp: limparTexto(lead.telefone),
          origem: limparTexto(lead.origem),
          procedimentoInteresse: limparTexto(lead.interesse),
          procedimento: limparTexto(lead.interesse),
          valorGasto: 0,
          status: "Ativa",
          campanhaAquisicaoId: lead.campanhaId,
          observacoes: lead.observacoes
            ? `Convertido do CRM. Origem: ${lead.origem || "não informada"}. Observações: ${lead.observacoes}`
            : `Convertido do CRM. Origem: ${lead.origem || "não informada"}.`,
        },
      });
      clienteId = cliente.id;
    }

    if (clienteId && lead.campanhaId) {
      await tx.cliente.updateMany({
        where: { id: clienteId, campanhaAquisicaoId: null },
        data: { campanhaAquisicaoId: lead.campanhaId },
      });
    }

    const atualizado = await tx.lead.update({
      where: { id },
      data: {
        clienteId,
        etapa: "Convertido",
        convertidoEm: new Date(),
        proximoContatoEm: null,
        motivoPerda: null,
        ...chamouWhatsappSeAindaNaoMarcado(lead.chamouWhatsapp),
      },
    });

    await tx.leadInteracao.create({
      data: {
        leadId: id,
        tipo: "Conversão",
        descricao: `Lead convertido e vinculado ao cliente #${clienteId}.`,
      },
    });

    await tx.auditoria.create({
      data: {
        modulo: "Marketing",
        acao: "Converteu lead em cliente",
        entidade: "Lead",
        entidadeId: String(id),
        usuario: "Equipe Studio Realçar",
        detalhes: `${lead.nome} · cliente #${clienteId}`,
      },
    });

    return atualizado;
  });

  return { lead: resultado, clienteId: clienteId! };
}

export async function criarLead(dados: CriarLeadInput) {
  await requirePermission("marketing.gerenciar");
  const nome = dados.nome.trim();

  if (!nome) {
    throw new Error("Nome do lead é obrigatório.");
  }

  const [duplicado, clienteExistente] = await Promise.all([
    localizarLeadAtivoDuplicado(dados.telefone),
    localizarClientePorTelefone(dados.telefone),
  ]);

  const pessoaDiferente = dados.resolucaoTelefone === "pessoa_diferente";

  if (duplicado && !pessoaDiferente) {
    throw new Error(
      `Já existe um lead ativo com este telefone: ${duplicado.nome} (${duplicado.etapa}). Confirme explicitamente se o novo cadastro representa outra pessoa que compartilha o mesmo número.`,
    );
  }

  let clienteId: number | null = null;
  let ignorarVinculoTelefone = false;

  if (clienteExistente) {
    if (dados.resolucaoTelefone === "vincular") {
      if (!dados.clienteIdVinculo || dados.clienteIdVinculo !== clienteExistente.id) {
        throw new Error("O cliente selecionado não corresponde ao telefone informado. Revise os dados antes de continuar.");
      }
      clienteId = clienteExistente.id;
    } else if (pessoaDiferente) {
      ignorarVinculoTelefone = true;
    } else {
      throw new Error(
        `Este telefone já pertence ao cliente ${clienteExistente.nome}. Confirme se deseja vincular a oportunidade ao cadastro existente ou cadastrar uma pessoa diferente.`,
      );
    }
  } else if (pessoaDiferente) {
    // Pode haver outro lead ativo com o mesmo telefone, por exemplo em número compartilhado por familiares.
    ignorarVinculoTelefone = Boolean(duplicado);
  }

  const lead = await prisma.$transaction(async (tx) => {
    const criado = await tx.lead.create({
      data: {
        nome,
        telefone: limparTexto(dados.telefone),
        origem: limparTexto(dados.origem),
        interesse: limparTexto(dados.interesse),
        etapa: dados.etapa || "Novo",
        valorPrevisto: limparNumero(dados.valorPrevisto),
        observacoes: limparTexto(dados.observacoes),
        campanhaId: dados.campanhaId || null,
        codigoAtendimento: normalizarCodigoAtendimento(dados.codigoAtendimento),
        clienteId,
        ignorarVinculoTelefone,
      },
    });

    // Valor previsto vazio: preco do procedimento de interesse.
    await ajustarValorPrevistoDoLead(criado.id, tx);

    const descricaoCriacao = clienteId
      ? `Lead criado e vinculado ao cliente existente ${clienteExistente?.nome || `#${clienteId}`}, após confirmação manual.`
      : ignorarVinculoTelefone
        ? "Lead criado como pessoa diferente apesar de o telefone também existir em outro cadastro. O vínculo automático por telefone foi desativado para esta oportunidade."
        : "Lead criado no CRM comercial.";

    await tx.leadInteracao.create({
      data: {
        leadId: criado.id,
        tipo: "Criação",
        descricao: descricaoCriacao,
      },
    });

    await tx.auditoria.create({
      data: {
        modulo: "Marketing",
        acao: "Criou lead",
        entidade: "Lead",
        entidadeId: String(criado.id),
        usuario: "Equipe Studio Realçar",
        detalhes: ignorarVinculoTelefone
          ? `${criado.nome} · telefone compartilhado confirmado manualmente`
          : criado.nome,
      },
    });

    return criado;
  });

  revalidatePath("/marketing");
  revalidatePath("/");
  return lead;
}

export async function atualizarLead(dados: AtualizarLeadInput) {
  await requirePermission("marketing.gerenciar");

  if (!dados.id || !dados.nome.trim()) {
    throw new Error("Lead inválido ou nome não informado.");
  }

  const duplicado = await localizarLeadAtivoDuplicado(dados.telefone, dados.id);
  if (duplicado) {
    throw new Error(
      `Já existe outro lead ativo com este telefone: ${duplicado.nome} (${duplicado.etapa}).`,
    );
  }

  const anterior = await prisma.lead.findUnique({
    where: { id: dados.id },
    select: { valorPrevisto: true, valorPrevistoAutomatico: true },
  });
  const valorNovo = limparNumero(dados.valorPrevisto);
  // Mudou o valor na mao: passa a ser digitado (nunca mais muda sozinho).
  const valorDigitado = anterior ? valorNovo !== anterior.valorPrevisto && valorNovo > 0 : true;

  const lead = await prisma.$transaction(async (tx) => {
    await tx.lead.update({
      where: { id: dados.id },
      data: {
        nome: dados.nome.trim(),
        telefone: limparTexto(dados.telefone),
        origem: limparTexto(dados.origem),
        interesse: limparTexto(dados.interesse),
        valorPrevisto: valorNovo,
        ...(valorDigitado || valorNovo <= 0 ? { valorPrevistoAutomatico: false } : {}),
        observacoes: limparTexto(dados.observacoes),
        campanhaId: dados.campanhaId || null,
        codigoAtendimento: normalizarCodigoAtendimento(dados.codigoAtendimento),
      },
    });
    // Interesse trocado com valor automatico (ou valor vazio): preco do novo interesse.
    await ajustarValorPrevistoDoLead(dados.id, tx);
    const atualizado = await tx.lead.findUniqueOrThrow({ where: { id: dados.id } });

    await tx.leadInteracao.create({
      data: {
        leadId: dados.id,
        tipo: "Atualização",
        descricao: "Dados comerciais do lead atualizados.",
      },
    });

    return atualizado;
  });

  revalidatePath("/marketing");
  revalidatePath("/");
  return lead;
}

export type ChamouWhatsappStatus = "Chamou" | "Não chamou" | "A verificar";

const CHAMOU_WHATSAPP_VALORES: ChamouWhatsappStatus[] = [
  "A verificar",
  "Chamou",
  "Não chamou",
];

/**
 * Marca se o lead de fato chamou no WhatsApp ou nao. O botao da landing page
 * so abre a conversa com o texto pronto - quem envia de verdade e a pessoa,
 * entao existe codigo gerado sem conversa nenhuma. Isso mede esse vazamento.
 */
export async function atualizarChamouWhatsapp(
  id: number,
  valor: ChamouWhatsappStatus,
) {
  await requirePermission("marketing.gerenciar");

  if (!CHAMOU_WHATSAPP_VALORES.includes(valor)) {
    throw new Error("Valor inválido para o campo Chamou no WhatsApp.");
  }

  const lead = await prisma.lead.findUnique({
    where: { id },
    select: { nome: true, codigoAtendimento: true },
  });
  if (!lead) throw new Error("Lead não encontrado.");

  await prisma.$transaction(async (tx) => {
    await tx.lead.update({
      where: { id },
      data: { chamouWhatsapp: valor },
    });

    await tx.leadInteracao.create({
      data: {
        leadId: id,
        tipo: "Atualização",
        descricao: `Marcado como "${valor}" no WhatsApp${lead.codigoAtendimento ? ` (código ${lead.codigoAtendimento})` : ""}.`,
      },
    });
  });

  revalidatePath("/marketing");
}

/**
 * Sempre que o lead sai de "Novo" por um caminho que so acontece depois de
 * uma conversa de verdade - mover a etapa a mao, agendar, converter - o
 * "Chamou no WhatsApp?" e marcado junto, se ainda estiver em "A verificar".
 * Poupa o segundo clique: quem move o lead ja confirmou que houve conversa.
 *
 * "Perdido" fica de fora de proposito. Ir pra Perdido pode ser porque a
 * pessoa nunca respondeu nada - marcar "Chamou" nesse caso estragaria
 * justamente a métrica que esse campo existe para medir.
 */
function chamouWhatsappSeAindaNaoMarcado(chamouAtual: string) {
  return chamouAtual === "A verificar" ? { chamouWhatsapp: "Chamou" } : {};
}

/** Lead em Perdido que voltou a conversar: volta para o funil. */
export async function reabrirLeadPerdido(id: number) {
  await requirePermission("marketing.gerenciar");
  const reaberto = await prisma.lead.updateMany({
    where: { id, etapa: "Perdido" },
    data: { etapa: "Aguardando resposta", motivoPerda: null, proximoContatoEm: new Date() },
  });
  if (reaberto.count > 0) {
    await prisma.leadInteracao.create({
      data: { leadId: id, tipo: "Contato", descricao: "Trazido de volta do Perdido para Aguardando resposta." },
    });
  }
  revalidatePath("/marketing");
}

export async function atualizarEtapaLead(id: number, etapa: LeadEtapa) {
  await requirePermission("marketing.gerenciar");

  if (etapa === "Convertido") {
    await converterLeadInterno(id);
    revalidatePath("/marketing");
    revalidatePath("/clientes");
    revalidatePath("/");
    return;
  }

  if (etapa === "Perdido") {
    throw new Error("Informe o motivo da perda para encerrar este lead.");
  }

  const anterior = await prisma.lead.findUnique({
    where: { id },
    select: {
      etapa: true,
      nome: true,
      chamouWhatsapp: true,
      proximoContatoEm: true,
    },
  });
  if (!anterior) throw new Error("Lead não encontrado.");

  // Quando uma conversa termina em "vou pensar", "vou pesquisar", etc.,
  // o CRM programa sozinho um retorno para daqui a 2 dias.
  //
  // Se ja existir uma data definida manualmente, ela e preservada.
  const proximoContatoAutomatico =
    etapa === "Aguardando resposta" &&
    anterior.etapa !== "Aguardando resposta" &&
    !anterior.proximoContatoEm
      ? dataSeguimentoAutomaticoEmDias(2)
      : null;

  await prisma.$transaction(async (tx) => {
    await tx.lead.update({
      where: { id },
      data: {
        etapa,
        motivoPerda: null,
        ...(proximoContatoAutomatico
          ? { proximoContatoEm: proximoContatoAutomatico }
          : {}),
        ...chamouWhatsappSeAindaNaoMarcado(anterior.chamouWhatsapp),
      },
    });

    if (anterior.etapa !== etapa) {
      const descricaoFollowUp = proximoContatoAutomatico
        ? ` Próximo contato programado automaticamente para ${proximoContatoAutomatico.toLocaleDateString(
            "pt-BR",
            { timeZone: "America/Sao_Paulo" },
          )}.`
        : "";

      await tx.leadInteracao.create({
        data: {
          leadId: id,
          tipo: "Etapa",
          descricao: `${anterior.etapa} → ${etapa}.${descricaoFollowUp}`,
        },
      });
    }
  });

  revalidatePath("/marketing");
  revalidatePath("/");
}

export async function marcarLeadPerdido(id: number, motivo: string) {
  await requirePermission("marketing.gerenciar");
  const motivoLimpo = motivo.trim();

  if (!motivoLimpo) {
    throw new Error("Informe o motivo da perda.");
  }

  await prisma.$transaction(async (tx) => {
    const lead = await tx.lead.update({
      where: { id },
      data: {
        etapa: "Perdido",
        motivoPerda: motivoLimpo,
        proximoContatoEm: null,
        perdidoEm: new Date(),
      },
    });

    await tx.leadInteracao.create({
      data: {
        leadId: id,
        tipo: "Perda",
        descricao: motivoLimpo,
      },
    });

    await tx.auditoria.create({
      data: {
        modulo: "Marketing",
        acao: "Marcou lead como perdido",
        entidade: "Lead",
        entidadeId: String(id),
        usuario: "Equipe Studio Realçar",
        detalhes: `${lead.nome} · ${motivoLimpo}`,
      },
    });
  });

  revalidatePath("/marketing");
  revalidatePath("/");
}

export async function registrarContatoLead(id: number, proximoContato?: string | null) {
  const usuario = await requirePermission("marketing.gerenciar");

  const lead = await prisma.lead.findUnique({ where: { id } });
  if (!lead) throw new Error("Lead não encontrado.");

  const agora = new Date();
  const proximo = dataSeguimento(proximoContato);

  // Antes, registrar um contato movia sozinho o lead de "Novo" para a
  // proxima etapa - so porque o OPERADOR clicou em abrir o WhatsApp, sem
  // saber se a cliente respondeu de verdade. A regra combinada em 18/08 e
  // clara: o card so muda quando o CLIENTE muda de comportamento, nunca
  // por uma acao do operador. Quem decide mover para "Aguardando resposta"
  // agora e a pessoa que atende, pelo seletor de etapa no proprio cartao.
  await prisma.$transaction(async (tx) => {
    await tx.lead.update({
      where: { id },
      data: {
        ultimoContatoEm: agora,
        proximoContatoEm: proximo,
      },
    });

    await tx.leadInteracao.create({
      data: {
        leadId: id,
        tipo: "WhatsApp",
        descricao: proximo
          ? `Contato iniciado pelo WhatsApp. Próximo acompanhamento programado para ${proximoContato}.`
          : "Contato iniciado pelo WhatsApp.",
      },
    });

    await tx.comunicacaoRegistro.create({
      data: {
        clienteId: lead.clienteId,
        leadId: id,
        agendamentoId: lead.agendamentoId,
        destinatarioNome: lead.nome,
        telefone: lead.telefone,
        categoria: "Follow-up comercial",
        canal: "WhatsApp",
        mensagem: "Contato iniciado pelo WhatsApp a partir do CRM.",
        status: "Aberta",
        usuario: usuario.email,
        abertoEm: agora,
      },
    });
  });

  revalidatePath("/marketing");
  revalidatePath("/");
}

export type RegistrarResultadoContatoLeadInput = {
  leadId: number;
  resultado: string;
  proximoContato: string;
  houveResposta: boolean;
};

export async function registrarResultadoContatoLead(
  dados: RegistrarResultadoContatoLeadInput,
) {
  await requirePermission("marketing.gerenciar");

  const resultado = dados.resultado.trim();
  if (!resultado) {
    throw new Error("Informe o resultado do contato.");
  }

  const proximo = dataSeguimento(dados.proximoContato);
  if (!proximo) {
    throw new Error("Informe quando o lead deve voltar para a fila.");
  }

  const lead = await prisma.lead.findUnique({
    where: { id: dados.leadId },
    select: {
      id: true,
      nome: true,
      etapa: true,
      chamouWhatsapp: true,
    },
  });

  if (!lead) {
    throw new Error("Lead não encontrado.");
  }

  if (!["Novo", "Aguardando resposta"].includes(lead.etapa)) {
    throw new Error(
      "Este lead não está em uma etapa que aceita resultado de follow-up.",
    );
  }

  const agora = new Date();
  const proximaEtapa =
    lead.etapa === "Novo"
      ? "Aguardando resposta"
      : lead.etapa;

  await prisma.$transaction(async (tx) => {
    await tx.lead.update({
      where: { id: lead.id },
      data: {
        etapa: proximaEtapa,
        ultimoContatoEm: agora,
        proximoContatoEm: proximo,
        motivoPerda: null,
        ...(dados.houveResposta
          ? chamouWhatsappSeAindaNaoMarcado(lead.chamouWhatsapp)
          : {}),
      },
    });

    await tx.leadInteracao.create({
      data: {
        leadId: lead.id,
        tipo: dados.houveResposta
          ? "Resultado"
          : "Tentativa sem resposta",
        descricao: `${resultado} Próximo contato programado para ${dados.proximoContato}.`,
      },
    });

    if (lead.etapa !== proximaEtapa) {
      await tx.leadInteracao.create({
        data: {
          leadId: lead.id,
          tipo: "Etapa",
          descricao: `${lead.etapa} → ${proximaEtapa}.`,
        },
      });
    }
  });

  revalidatePath("/marketing");
  revalidatePath("/");
}

export async function definirProximoContatoLead(id: number, data?: string | null) {
  await requirePermission("marketing.gerenciar");
  const proximo = dataSeguimento(data);

  await prisma.$transaction(async (tx) => {
    await tx.lead.update({
      where: { id },
      data: { proximoContatoEm: proximo },
    });

    await tx.leadInteracao.create({
      data: {
        leadId: id,
        tipo: "Follow-up",
        descricao: proximo
          ? `Próximo contato programado para ${data}.`
          : "Programação de próximo contato removida.",
      },
    });
  });

  revalidatePath("/marketing");
  revalidatePath("/");
}

export async function registrarObservacaoLead(id: number, descricao: string) {
  await requirePermission("marketing.gerenciar");
  const texto = descricao.trim();
  if (!texto) throw new Error("Digite uma observação.");

  await registrarInteracao(id, "Observação", texto);
  revalidatePath("/marketing");
}

/**
 * Troca o cliente vinculado a um lead. Serve para corrigir o caso em que a
 * conversão criou um cadastro duplicado (por exemplo, o telefone do lead
 * não bateu com o telefone de um cliente que já existia) - aqui a família
 * escolhe o cliente certo à mão, sem precisar mexer no banco.
 *
 * Se o lead tiver campanha e o cliente escolhido ainda não tiver campanha de
 * aquisição, ela é propagada - mesma regra já usada na conversão normal.
 */
export async function vincularLeadAOutroCliente(leadId: number, clienteId: number) {
  await requirePermission("marketing.gerenciar");

  const lead = await prisma.lead.findUnique({ where: { id: leadId } });
  if (!lead) throw new Error("Lead não encontrado.");

  const cliente = await prisma.cliente.findUnique({
    where: { id: clienteId },
    select: { id: true, nome: true, campanhaAquisicaoId: true },
  });
  if (!cliente) throw new Error("Cliente não encontrado.");

  await prisma.$transaction(async (tx) => {
    await tx.lead.update({
      where: { id: leadId },
      data: { clienteId },
    });

    if (lead.campanhaId && !cliente.campanhaAquisicaoId) {
      await tx.cliente.update({
        where: { id: clienteId },
        data: { campanhaAquisicaoId: lead.campanhaId },
      });
    }

    await tx.leadInteracao.create({
      data: {
        leadId,
        tipo: "Atualização",
        descricao: `Vínculo corrigido manualmente para o cliente ${cliente.nome} (#${clienteId}).`,
      },
    });

    await tx.auditoria.create({
      data: {
        modulo: "Marketing",
        acao: "Trocou o cliente vinculado ao lead",
        entidade: "Lead",
        entidadeId: String(leadId),
        usuario: "Equipe Studio Realçar",
        detalhes: `${lead.nome} · agora vinculado a ${cliente.nome} (#${clienteId})`,
      },
    });
  });

  revalidatePath("/marketing");
  revalidatePath("/clientes");
  revalidatePath("/");
}

export async function converterLeadEmCliente(id: number) {
  await requirePermission("marketing.gerenciar");
  const resultado = await converterLeadInterno(id);

  revalidatePath("/marketing");
  revalidatePath("/clientes");
  revalidatePath(`/clientes/${resultado.clienteId}`);
  revalidatePath("/");

  return resultado;
}

export async function agendarAvaliacaoLead(dados: AgendarAvaliacaoLeadInput) {
  await requirePermission("marketing.gerenciar");
  const usuarioAgenda = await requirePermission("agenda.gerenciar");

  if (!dados.leadId || !dados.profissionalId || !dados.data || !dados.hora) {
    throw new Error("Preencha profissional, data e horário da avaliação.");
  }

  const procedimento = dados.procedimento.trim() || "Avaliação";
  const duracao = Math.max(15, Math.trunc(Number(dados.duracao) || 30));
  const valor = Math.max(0, Number(dados.valor) || 0);

  const lead = await prisma.lead.findUnique({
    where: { id: dados.leadId },
    include: {
      agendamento: {
        select: {
          id: true,
          status: true,
        },
      },
    },
  });
  if (!lead) throw new Error("Lead não encontrado.");
  if (["Convertido", "Perdido"].includes(lead.etapa)) {
    throw new Error("Este lead já está encerrado. Reabra a oportunidade antes de agendar.");
  }

  const agendamentoEditavel =
    lead.agendamento &&
    !["Atendido", "Em atendimento", "Cancelado"].includes(lead.agendamento.status)
      ? lead.agendamento
      : null;

  const disponibilidade = await buscarDisponibilidadeAgenda({
    profissionalId: dados.profissionalId,
    data: dados.data,
    duracao,
    ignoreId: agendamentoEditavel?.id,
    permitirEncaixeSemIntervalo: Boolean(
      dados.permitirEncaixeSemIntervalo,
    ),
  });

  const horario = disponibilidade.find((item) => item.hora === dados.hora);
  if (!horario) {
    throw new Error("O horário escolhido está fora do expediente ou não corresponde ao intervalo configurado da agenda.");
  }
  if (!horario.disponivel) {
    throw new Error(`Horário indisponível: ${horario.motivo || "já existe um compromisso neste período"}.`);
  }

  let clienteId = lead.clienteId;
  if (!clienteId && !lead.ignorarVinculoTelefone) {
    const existente = await localizarClientePorTelefone(lead.telefone);
    clienteId = existente?.id || null;
  }

  const dataHora = new Date(`${dados.data}T${dados.hora}:00-03:00`);

  const resultado = await prisma.$transaction(async (tx) => {
    if (!clienteId) {
      const cliente = await tx.cliente.create({
        data: {
          nome: lead.nome,
          telefone: lead.telefone?.trim() || "Não informado",
          whatsapp: limparTexto(lead.telefone),
          origem: limparTexto(lead.origem),
          procedimentoInteresse: limparTexto(lead.interesse) || procedimento,
          valorGasto: 0,
          status: "Ativa",
          campanhaAquisicaoId: lead.campanhaId,
          observacoes: `Cliente criado automaticamente a partir do CRM para agendamento de ${procedimento}.`,
        },
      });
      clienteId = cliente.id;
    }

    if (clienteId && lead.campanhaId) {
      await tx.cliente.updateMany({
        where: { id: clienteId, campanhaAquisicaoId: null },
        data: { campanhaAquisicaoId: lead.campanhaId },
      });
    }

    const dadosAgendamento = {
      clienteId: clienteId!,
      profissionalId: dados.profissionalId,
      procedimento,
      data: dataHora,
      duracao,
      valor,
      status: "Agendado",
      // Não repete "veio de campanha/lead" aqui: essa origem já fica
      // registrada em campanhaAquisicaoId do cliente e no próprio Lead.
      // O campo de observação do agendamento fica livre para anotações
      // reais sobre o atendimento (ex.: "trouxe foto de referência").
      observacoes: null,
    };

    const agendamento = agendamentoEditavel
      ? await tx.agendamento.update({
          where: { id: agendamentoEditavel.id },
          data: {
            ...dadosAgendamento,
            ...(dados.sinalPago ? { sinalPago: true } : {}),
          },
        })
      : await tx.agendamento.create({
          data: {
            ...dadosAgendamento,
            sinalPago: Boolean(dados.sinalPago),
            criadoPor: usuarioAgenda.nome || usuarioAgenda.email || null,
          },
        });

    if (dados.sinalPago) {
      await sincronizarSinalNoTx(tx, {
        agendamentoId: agendamento.id,
        sinalPago: true,
        valorSinal:
          dados.valorSinal ??
          valorSinalPadrao(
            (await tx.configuracaoClinica.findFirst({ select: { sinalPadrao: true } }))?.sinalPadrao,
          ),
      });
    }

    await tx.lead.update({
      where: { id: lead.id },
      data: {
        clienteId,
        agendamentoId: agendamento.id,
        etapa: "Agendado",
        proximoContatoEm: null,
        ...chamouWhatsappSeAindaNaoMarcado(lead.chamouWhatsapp),
      },
    });

    await tx.leadInteracao.create({
      data: {
        leadId: lead.id,
        tipo: agendamentoEditavel ? "Reagendamento" : "Agendamento",
        descricao: `${procedimento} ${agendamentoEditavel ? "reagendado" : "agendado"} para ${dados.data} às ${dados.hora}. Agendamento #${agendamento.id}.${dados.sinalPago ? " Sinal marcado como pago." : ""}`,
      },
    });

    await tx.auditoria.create({
      data: {
        modulo: "Marketing",
        acao: agendamentoEditavel ? "Reagendou avaliação de lead" : "Agendou avaliação de lead",
        entidade: "Lead",
        entidadeId: String(lead.id),
        usuario: "Equipe Studio Realçar",
        detalhes: `${lead.nome} · ${procedimento} · ${dados.data} ${dados.hora}`,
      },
    });

    return { agendamentoId: agendamento.id, clienteId: clienteId! };
  });

  revalidatePath("/marketing");
  revalidatePath("/agenda");
  revalidatePath("/clientes");
  revalidatePath(`/clientes/${resultado.clienteId}`);
  revalidatePath("/");

  // Aviso no celular de quem usa o sistema (menos de quem marcou).
  void avisarNovoAgendamento({
    clienteId: resultado.clienteId,
    data: dataHora,
    usuarioEmail: usuarioAgenda.email,
    usuarioNome: usuarioAgenda.nome,
  });
  // "Seu agendamento esta confirmado" (so com o sinal pago; uma vez por horario).
  void enviarAgendamentoConfirmado(resultado.agendamentoId);

  return resultado;
}

export async function excluirLead(id: number) {
  await requirePermission("marketing.gerenciar");
  const lead = await prisma.lead.delete({ where: { id } });

  await prisma.auditoria.create({
    data: {
      modulo: "Marketing",
      acao: "Excluiu lead",
      entidade: "Lead",
      entidadeId: String(id),
      usuario: "Equipe Studio Realçar",
      detalhes: lead.nome,
    },
  });

  revalidatePath("/marketing");
  revalidatePath("/");
}

export async function criarCampanha(dados: CriarCampanhaInput) {
  await requirePermission("marketing.gerenciar");
  const nome = dados.nome.trim();
  const canal = dados.canal.trim();

  if (!nome || !canal) {
    throw new Error("Nome e canal da campanha são obrigatórios.");
  }

  const campanha = await prisma.campanhaMarketing.create({
    data: {
      nome,
      canal,
      // Identificador que o anuncio manda no parametro utm_campaign.
      // E por ele que o clique acha a campanha certa no CRM, ja que o nome
      // aqui e escrito para humano e o do anuncio nao.
      utmCampaign: normalizarUtmCampaign(dados.utmCampaign),
      investimento: limparNumero(dados.investimento),
      leads: 0,
      status: dados.status || "Ativa",
      inicio: dados.inicio ? new Date(`${dados.inicio}T12:00:00-03:00`) : null,
      fim: dados.fim ? new Date(`${dados.fim}T12:00:00-03:00`) : null,
      observacoes: limparTexto(dados.observacoes),
      procedimentoServicoId: dados.procedimentoServicoId ? Number(dados.procedimentoServicoId) : null,
    },
  });

  await prisma.auditoria.create({
    data: {
      modulo: "Marketing",
      acao: "Criou campanha",
      entidade: "CampanhaMarketing",
      entidadeId: String(campanha.id),
      usuario: "Equipe Studio Realçar",
      detalhes: campanha.nome,
    },
  });

  revalidatePath("/marketing");
}

export async function atualizarCampanha(dados: CriarCampanhaInput & { id: number }) {
  await requirePermission("marketing.gerenciar");
  esquecerAlertasAnuncios();

  const nome = dados.nome.trim();
  const canal = dados.canal.trim();

  if (!nome || !canal) {
    throw new Error("Nome e canal da campanha são obrigatórios.");
  }

  const campanha = await prisma.campanhaMarketing.update({
    where: { id: dados.id },
    data: {
      nome,
      canal,
      utmCampaign: normalizarUtmCampaign(dados.utmCampaign),
      investimento: limparNumero(dados.investimento),
      status: dados.status || "Ativa",
      inicio: dados.inicio ? new Date(`${dados.inicio}T12:00:00-03:00`) : null,
      fim: dados.fim ? new Date(`${dados.fim}T12:00:00-03:00`) : null,
      observacoes: limparTexto(dados.observacoes),
      ...(dados.procedimentoServicoId !== undefined
        ? { procedimentoServicoId: dados.procedimentoServicoId ? Number(dados.procedimentoServicoId) : null }
        : {}),
    },
  });

  await prisma.auditoria.create({
    data: {
      modulo: "Marketing",
      acao: "Atualizou campanha",
      entidade: "CampanhaMarketing",
      entidadeId: String(campanha.id),
      usuario: "Equipe Studio Realçar",
      detalhes: campanha.nome,
    },
  });

  revalidatePath("/marketing");
}

export async function vincularClienteCampanha(dados: {
  clienteId: number;
  campanhaId: number;
  vincularReceitasExistentes?: boolean;
}) {
  const usuario = await requirePermission("marketing.gerenciar");
  const clienteId = Math.trunc(Number(dados.clienteId));
  const campanhaId = Math.trunc(Number(dados.campanhaId));

  const [cliente, campanha] = await Promise.all([
    prisma.cliente.findUnique({ where: { id: clienteId }, select: { id: true, nome: true } }),
    prisma.campanhaMarketing.findUnique({ where: { id: campanhaId }, select: { id: true, nome: true } }),
  ]);
  if (!cliente) throw new Error("Cliente não encontrada.");
  if (!campanha) throw new Error("Campanha não encontrada.");

  const resultado = await prisma.$transaction(async (tx) => {
    await tx.cliente.update({
      where: { id: cliente.id },
      data: { campanhaAquisicaoId: campanha.id },
    });

    let vendas = 0;
    let lancamentos = 0;
    if (dados.vincularReceitasExistentes) {
      vendas = (
        await tx.venda.updateMany({
          where: {
            clienteId: cliente.id,
            situacao: { not: "CANCELADA" },
            campanhaId: null,
          },
          data: { campanhaId: campanha.id },
        })
      ).count;

      lancamentos = (
        await tx.lancamento.updateMany({
          where: {
            clienteId: cliente.id,
            tipo: "ENTRADA",
            statusPagamento: { not: "Cancelado" },
            campanhaId: null,
          },
          data: { campanhaId: campanha.id },
        })
      ).count;
    }

    await tx.auditoria.create({
      data: {
        modulo: "Marketing",
        acao: "Vinculou cliente à campanha",
        entidade: "Cliente",
        entidadeId: String(cliente.id),
        usuario: usuario.email,
        detalhes: `${cliente.nome} -> ${campanha.nome}. Receitas retroativas: ${dados.vincularReceitasExistentes ? "sim" : "não"}. Vendas: ${vendas}. Lançamentos: ${lancamentos}.`,
      },
    });

    return { vendas, lancamentos };
  });

  revalidatePath("/marketing");
  revalidatePath("/clientes");
  revalidatePath(`/clientes/${cliente.id}`);
  revalidatePath("/vendas");
  revalidatePath("/financeiro");
  revalidatePath("/");

  return { ok: true, ...resultado };
}

export async function vincularReceitaCampanha(dados: {
  lancamentoId: number;
  campanhaId: number;
}) {
  const usuario = await requirePermission("marketing.gerenciar");
  const lancamentoId = Math.trunc(Number(dados.lancamentoId));
  const campanhaId = Math.trunc(Number(dados.campanhaId));

  const [lancamento, campanha] = await Promise.all([
    prisma.lancamento.findUnique({
      where: { id: lancamentoId },
      select: {
        id: true,
        descricao: true,
        valor: true,
        tipo: true,
        statusPagamento: true,
        campanhaId: true,
        venda: { select: { id: true } },
      },
    }),
    prisma.campanhaMarketing.findUnique({
      where: { id: campanhaId },
      select: { id: true, nome: true },
    }),
  ]);

  if (!lancamento) throw new Error("Receita não encontrada.");
  if (!campanha) throw new Error("Campanha não encontrada.");
  if (lancamento.tipo !== "ENTRADA") throw new Error("Somente receitas podem ser vinculadas à campanha.");
  if (lancamento.statusPagamento.toLowerCase() === "cancelado") {
    throw new Error("Uma receita cancelada não pode ser vinculada.");
  }
  if (lancamento.campanhaId && lancamento.campanhaId !== campanha.id) {
    throw new Error("Esta receita já pertence a outra campanha.");
  }

  await prisma.$transaction(async (tx) => {
    await tx.lancamento.update({
      where: { id: lancamento.id },
      data: { campanhaId: campanha.id },
    });

    if (lancamento.venda) {
      await tx.venda.updateMany({
        where: { id: lancamento.venda.id, situacao: { not: "CANCELADA" } },
        data: { campanhaId: campanha.id },
      });
    }

    await tx.auditoria.create({
      data: {
        modulo: "Marketing",
        acao: "Vinculou receita à campanha",
        entidade: "Lancamento",
        entidadeId: String(lancamento.id),
        usuario: usuario.email,
        detalhes: `${lancamento.descricao} · R$ ${lancamento.valor.toFixed(2)} -> ${campanha.nome}.`,
      },
    });
  });

  revalidatePath("/marketing");
  revalidatePath("/financeiro");
  revalidatePath("/vendas");
  revalidatePath("/gestao");
  revalidatePath("/");

  return { ok: true };
}

/**
 * Tira uma venda ou receita da campanha (o dinheiro continua no Financeiro,
 * so deixa de contar como resultado da campanha). Usado na lista do "Entrou".
 */
export async function desvincularReceitaCampanha(dados: {
  tipo: "venda" | "lancamento";
  id: number;
}) {
  const usuario = await requirePermission("marketing.gerenciar");
  const id = Math.trunc(Number(dados.id));
  if (!id) throw new Error("Item inválido.");

  const resumo = await prisma.$transaction(async (tx) => {
    if (dados.tipo === "venda") {
      const venda = await tx.venda.findUnique({
        where: { id },
        select: {
          id: true,
          valorTotal: true,
          lancamentoId: true,
          campanha: { select: { nome: true } },
          cliente: { select: { nome: true } },
        },
      });
      if (!venda) throw new Error("Venda não encontrada.");
      await tx.venda.update({ where: { id: venda.id }, data: { campanhaId: null } });
      if (venda.lancamentoId) {
        await tx.lancamento.updateMany({
          where: { id: venda.lancamentoId },
          data: { campanhaId: null },
        });
      }
      return {
        entidade: "Venda",
        texto: `Venda #${venda.id} · ${venda.cliente?.nome || "sem cliente"} · R$ ${venda.valorTotal.toFixed(2)} saiu de ${venda.campanha?.nome || "campanha"}.`,
      };
    }

    const lancamento = await tx.lancamento.findUnique({
      where: { id },
      select: {
        id: true,
        descricao: true,
        valor: true,
        tipo: true,
        campanha: { select: { nome: true } },
        venda: { select: { id: true } },
      },
    });
    if (!lancamento) throw new Error("Receita não encontrada.");
    if (lancamento.tipo !== "ENTRADA") {
      throw new Error("Por aqui só dá para tirar receitas da campanha.");
    }
    await tx.lancamento.update({ where: { id: lancamento.id }, data: { campanhaId: null } });
    if (lancamento.venda) {
      await tx.venda.update({ where: { id: lancamento.venda.id }, data: { campanhaId: null } });
    }
    return {
      entidade: "Lancamento",
      texto: `${lancamento.descricao} · R$ ${lancamento.valor.toFixed(2)} saiu de ${lancamento.campanha?.nome || "campanha"}.`,
    };
  });

  await prisma.auditoria.create({
    data: {
      modulo: "Marketing",
      acao: "Tirou receita da campanha",
      entidade: resumo.entidade,
      entidadeId: String(id),
      usuario: usuario.email,
      detalhes: resumo.texto,
    },
  });

  revalidatePath("/marketing");
  revalidatePath("/financeiro");
  revalidatePath("/vendas");
  revalidatePath("/gestao");
  revalidatePath("/");

  return { ok: true };
}

export async function registrarCustoCampanha(dados: {
  campanhaId: number;
  descricao: string;
  valor: number;
  data: string;
  // Opcional: ultimo dia do periodo. Com ele, o valor e dividido por igual
  // entre os dias (um lancamento por dia), em vez de ficar todo num dia so.
  dataFim?: string | null;
  contaFinanceiraId?: number | null;
  observacoes?: string;
}) {
  const usuario = await requirePermission("marketing.gerenciar");
  esquecerAlertasAnuncios();
  await requirePermission("financeiro.gerenciar");

  const campanhaId = Math.trunc(Number(dados.campanhaId));
  const valor = Math.round(Math.max(0, Number(dados.valor) || 0) * 100) / 100;
  if (valor <= 0) throw new Error("Informe um custo maior que zero.");
  if (!dados.descricao.trim()) throw new Error("Informe a descrição do custo.");

  const campanha = await prisma.campanhaMarketing.findUnique({
    where: { id: campanhaId },
    select: { id: true, nome: true },
  });
  if (!campanha) throw new Error("Campanha não encontrada.");

  const contaId =
    dados.contaFinanceiraId ||
    (
      await prisma.contaFinanceira.findFirst({
        where: { principal: true, status: "Ativa" },
        select: { id: true },
      })
    )?.id ||
    null;

  if (!contaId) {
    throw new Error("Cadastre e selecione uma conta financeira antes de lançar o custo da campanha.");
  }

  // Custo por periodo: espalha o valor pelos dias (de "data" ate "dataFim").
  const dataFim = dados.dataFim?.trim() || "";
  if (dataFim && diaValido(dados.data) && diaValido(dataFim) && dataFim > dados.data) {
    const dias = diasEntre(dados.data, dataFim);
    if (dias.length > 120) throw new Error("O período pode ter no máximo 120 dias.");
    const partes = distribuirValor(valor, dias.map(() => 1));

    const criados = await prisma.$transaction(
      dias.map((dia, indice) =>
        prisma.lancamento.create({
          data: {
            descricao: `${dados.descricao.trim()} (dia ${indice + 1}/${dias.length})`,
            valor: partes[indice],
            valorLiquido: partes[indice],
            tipo: "SAIDA",
            categoria: "Marketing",
            observacoes: limparTexto(
              [dados.observacoes, `Parte de ${valor.toFixed(2)} dividido de ${dados.data} a ${dataFim}.`]
                .filter(Boolean)
                .join(" "),
            ),
            data: new Date(`${dia}T12:00:00-03:00`),
            statusPagamento: "Pago",
            origem: "Marketing",
            campanhaId: campanha.id,
            contaFinanceiraId: contaId,
          },
          select: { id: true },
        }),
      ),
    );

    await prisma.auditoria.create({
      data: {
        modulo: "Marketing",
        acao: "Lançou custo de campanha por período",
        entidade: "CampanhaMarketing",
        entidadeId: String(campanha.id),
        usuario: usuario.email,
        detalhes: `${campanha.nome}. R$ ${valor.toFixed(2)} de ${dados.data} a ${dataFim} (${dias.length} dias). Lançamentos: ${criados.map((item) => item.id).join(", ")}.`,
      },
    });

    // Campanha da Meta: soma os impostos da Meta ao valor do anuncio.
    await aplicarImpostoMetaManuais({ campanhaId: campanha.id }).catch(() => undefined);
    revalidatePath("/marketing");
    revalidatePath("/financeiro");
    revalidatePath("/gestao");
    revalidatePath("/");

    return { ok: true, lancamentoId: criados[0]?.id ?? 0 };
  }

  const lancamento = await prisma.lancamento.create({
    data: {
      descricao: dados.descricao.trim(),
      valor,
      valorLiquido: valor,
      tipo: "SAIDA",
      categoria: "Marketing",
      observacoes: limparTexto(dados.observacoes),
      data: new Date(`${dados.data}T12:00:00-03:00`),
      statusPagamento: "Pago",
      origem: "Marketing",
      campanhaId: campanha.id,
      contaFinanceiraId: contaId,
    },
  });

  await prisma.auditoria.create({
    data: {
      modulo: "Marketing",
      acao: "Lançou custo de campanha",
      entidade: "Lancamento",
      entidadeId: String(lancamento.id),
      usuario: usuario.email,
      detalhes: `${campanha.nome}. R$ ${valor.toFixed(2)}.`,
    },
  });
  // Campanha da Meta: soma os impostos da Meta ao valor do anuncio.
  await aplicarImpostoMetaManuais({ campanhaId: campanha.id }).catch(() => undefined);

  revalidatePath("/marketing");
  revalidatePath("/financeiro");
  revalidatePath("/gestao");
  revalidatePath("/");

  return { ok: true, lancamentoId: lancamento.id };
}

export async function excluirCampanha(id: number) {
  await requirePermission("marketing.gerenciar");
  esquecerAlertasAnuncios();
  const [clientes, leads, vendas, lancamentos] = await Promise.all([
    prisma.cliente.count({ where: { campanhaAquisicaoId: id } }),
    prisma.lead.count({ where: { campanhaId: id } }),
    prisma.venda.count({ where: { campanhaId: id } }),
    prisma.lancamento.count({ where: { campanhaId: id } }),
  ]);
  if (clientes + leads + vendas + lancamentos > 0) {
    throw new Error("A campanha possui clientes, leads, vendas ou custos vinculados. Pause ou finalize a campanha em vez de excluí-la.");
  }
  const campanha = await prisma.campanhaMarketing.delete({ where: { id } });

  await prisma.auditoria.create({
    data: {
      modulo: "Marketing",
      acao: "Excluiu campanha",
      entidade: "CampanhaMarketing",
      entidadeId: String(id),
      usuario: "Equipe Studio Realçar",
      detalhes: campanha.nome,
    },
  });

  revalidatePath("/marketing");
}