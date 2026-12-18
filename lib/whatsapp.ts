const APPOINTMENT_TIMEZONE = "America/Sao_Paulo";

export type WhatsAppTemplateType =
  | "reminder"
  | "confirmation"
  | "reschedule"
  | "postCare"
  | "returnVisit";

export type WhatsAppClientTemplateType =
  | "welcome"
  | "birthday"
  | "returnInvite"
  | "reactivation"
  | "postCare";

export type WhatsAppAppointmentMessageInput = {
  template: WhatsAppTemplateType;
  clientName: string;
  procedure: string;
  appointmentDate: Date | string;
  clinicName?: string;
};

export type WhatsAppClientMessageInput = {
  template: WhatsAppClientTemplateType;
  clientName: string;
  clinicName?: string;
};

export type WhatsAppTemplateOption = {
  id: WhatsAppTemplateType;
  title: string;
  description: string;
};

export type WhatsAppClientTemplateOption = {
  id: WhatsAppClientTemplateType;
  title: string;
  description: string;
};

export const WHATSAPP_TEMPLATE_OPTIONS: WhatsAppTemplateOption[] = [
  {
    id: "reminder",
    title: "Lembrete de agendamento",
    description: "Mensagem direta para lembrar data e horário.",
  },
  {
    id: "confirmation",
    title: "Confirmação de presença",
    description: "Pede confirmação objetiva do comparecimento.",
  },
  {
    id: "reschedule",
    title: "Reagendamento",
    description: "Usada quando é necessário ajustar o horário.",
  },
  {
    id: "postCare",
    title: "Pós-atendimento",
    description: "Acompanhamento após o procedimento realizado.",
  },
  {
    id: "returnVisit",
    title: "Retorno",
    description: "Convite para retorno ou manutenção do tratamento.",
  },
];

export const WHATSAPP_CLIENT_TEMPLATE_OPTIONS: WhatsAppClientTemplateOption[] = [
  {
    id: "welcome",
    title: "Boas-vindas",
    description: "Mensagem inicial para cliente recém-cadastrado.",
  },
  {
    id: "birthday",
    title: "Aniversário",
    description: "Mensagem de relacionamento para aniversariantes.",
  },
  {
    id: "returnInvite",
    title: "Convite de retorno",
    description: "Chamada para manutenção, avaliação ou novo atendimento.",
  },
  {
    id: "reactivation",
    title: "Reativação",
    description: "Contato para cliente sem visita recente.",
  },
  {
    id: "postCare",
    title: "Pós-atendimento",
    description: "Acompanhamento leve após procedimento.",
  },
];



export type WhatsAppMarketingTemplateType =
  | "firstContact"
  | "evaluationInvite"
  | "promotion"
  | "followUp"
  | "reactivationLead";

export type WhatsAppMarketingMessageInput = {
  template: WhatsAppMarketingTemplateType;
  leadName: string;
  interest?: string | null;
  clinicName?: string;
};

export type WhatsAppMarketingTemplateOption = {
  id: WhatsAppMarketingTemplateType;
  title: string;
  description: string;
};

export const WHATSAPP_MARKETING_TEMPLATE_OPTIONS: WhatsAppMarketingTemplateOption[] = [
  {
    id: "firstContact",
    title: "Primeiro contato",
    description: "Resposta profissional para lead recém-chegado.",
  },
  {
    id: "evaluationInvite",
    title: "Convite para avaliação",
    description: "Chamada para transformar interesse em horário marcado.",
  },
  {
    id: "promotion",
    title: "Campanha ou condição",
    description: "Mensagem comercial leve para apresentar oportunidade.",
  },
  {
    id: "followUp",
    title: "Follow-up",
    description: "Retomada de conversa sem pressão.",
  },
  {
    id: "reactivationLead",
    title: "Reativação de lead",
    description: "Contato para lead parado no pipeline.",
  },
];

function formatAppointmentDate(value: Date | string) {
  const date = new Date(value);

  return new Intl.DateTimeFormat("pt-BR", {
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: APPOINTMENT_TIMEZONE,
  }).format(date);
}

function formatAppointmentTime(value: Date | string) {
  const date = new Date(value);

  return new Intl.DateTimeFormat("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: APPOINTMENT_TIMEZONE,
  }).format(date);
}

function getFirstName(clientName: string) {
  return clientName.trim().split(" ")[0] || clientName;
}

export function normalizeBrazilianPhone(phone?: string | null) {
  if (!phone) return "";

  const onlyDigits = phone.replace(/\D/g, "");

  if (!onlyDigits) return "";

  if (onlyDigits.startsWith("55")) {
    return onlyDigits;
  }

  return `55${onlyDigits}`;
}

// Cuidados antes da depilacao a laser: vao junto da confirmacao/lembrete
// sempre que o procedimento for de depilacao (ninguem precisa lembrar).
export const CUIDADOS_PRE_DEPILACAO = [
  "*CUIDADOS PRÉ-DEPILAÇÃO A LASER*",
  "",
  "• Evite exposição solar e bronzeamento antes da sessão.",
  "• Não utilize cera, pinça ou outros métodos que arranquem os pelos pela raiz.",
  "• Raspe os pelos com lâmina, preferencialmente 24 horas antes.",
  "• Compareça com a pele limpa, sem cremes, óleos ou desodorantes na região.",
  "• Evite esfoliações e produtos irritantes nos dias anteriores.",
  "• Informe sobre medicamentos em uso, alterações na pele ou procedimentos recentes.",
  "• Não realize a sessão se a pele estiver queimada, irritada ou lesionada sem avaliação profissional.",
  "",
  "Em caso de dúvidas, entre em contato antes da sessão.",
].join("\n");

/** O procedimento e de depilacao? (Depilação, depilacao, DEPILAÇÃO a laser...) */
export function procedimentoEhDepilacao(procedimento?: string | null) {
  return (procedimento || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .includes("depila");
}

export function buildWhatsAppMessage({
  template,
  clientName,
  procedure,
  appointmentDate,
  clinicName = "Studio Realçar",
}: WhatsAppAppointmentMessageInput) {
  const firstName = getFirstName(clientName);
  const date = formatAppointmentDate(appointmentDate);
  const time = formatAppointmentTime(appointmentDate);

  const templates: Record<WhatsAppTemplateType, string> = {
    reminder: `Olá, ${firstName}! Tudo bem?\n\nPassando para lembrar do seu horário no ${clinicName}.\n\nProcedimento: ${procedure}\nData: ${date}\nHorário: ${time}\n\nCaso precise remarcar, me avise por aqui. Te esperamos!`,
    confirmation: `Olá, ${firstName}! Tudo bem?\n\nConfirmando seu agendamento no ${clinicName}:\n\nProcedimento: ${procedure}\nData: ${date}\nHorário: ${time}\n\nPode me confirmar sua presença, por favor?`,
    reschedule: `Olá, ${firstName}! Tudo bem?\n\nSobre seu agendamento no ${clinicName} para ${procedure}, preciso verificar com você a possibilidade de ajustar o horário.\n\nO horário atual está para ${date}, às ${time}.\n\nPode me chamar por aqui para combinarmos o melhor horário?`,
    postCare: `Olá, ${firstName}! Tudo bem?\n\nPassando para saber como você está após o procedimento de ${procedure} no ${clinicName}.\n\nSe tiver qualquer dúvida ou desconforto, pode me chamar por aqui.`,
    returnVisit: `Olá, ${firstName}! Tudo bem?\n\nPassando para lembrar que podemos programar seu retorno/manutenção do procedimento de ${procedure} no ${clinicName}.\n\nQuando quiser, me chama por aqui para vermos o melhor horário para você.`,
  };

  if ((template === "confirmation" || template === "reminder") && procedimentoEhDepilacao(procedure)) {
    return `${templates[template]}\n\n${CUIDADOS_PRE_DEPILACAO}`;
  }
  return templates[template];
}

export function buildClientWhatsAppMessage({
  template,
  clientName,
  clinicName = "Studio Realçar",
}: WhatsAppClientMessageInput) {
  const firstName = getFirstName(clientName);

  const templates: Record<WhatsAppClientTemplateType, string> = {
    welcome: `Olá, ${firstName}! Tudo bem?\n\nAqui é do ${clinicName}. Seu cadastro foi realizado com sucesso.\n\nSempre que precisar agendar, tirar dúvidas ou remarcar um horário, pode nos chamar por aqui.`,
    birthday: `Olá, ${firstName}! Tudo bem?\n\nHoje é um dia especial e o ${clinicName} deseja a você um feliz aniversário.\n\nQue seu novo ciclo seja leve, bonito e cheio de boas conquistas.`,
    returnInvite: `Olá, ${firstName}! Tudo bem?\n\nPassando para saber como você está e deixar o convite para programarmos seu próximo atendimento no ${clinicName}.\n\nQuando quiser, me chama por aqui para vermos o melhor horário.`,
    reactivation: `Olá, ${firstName}! Tudo bem?\n\nFaz um tempinho que não nos vemos no ${clinicName}. Passando para saber como você está e se deseja agendar uma nova avaliação ou retorno.\n\nPosso te ajudar por aqui.`,
    postCare: `Olá, ${firstName}! Tudo bem?\n\nPassando para saber como você ficou após seu atendimento no ${clinicName}.\n\nSe tiver qualquer dúvida, pode me chamar por aqui.`,
  };

  return templates[template];
}


export function buildMarketingWhatsAppMessage({
  template,
  leadName,
  interest,
  clinicName = "Studio Realçar",
}: WhatsAppMarketingMessageInput) {
  const firstName = getFirstName(leadName);
  const interestText = interest ? ` sobre ${interest}` : "";

  const templates: Record<WhatsAppMarketingTemplateType, string> = {
    firstContact: `Olá, ${firstName}! Tudo bem?\n\nAqui é do ${clinicName}. Recebemos seu contato${interestText} e posso te ajudar por aqui.\n\nVocê prefere que eu te explique as opções ou que eu veja um horário para avaliação?`,
    evaluationInvite: `Olá, ${firstName}! Tudo bem?\n\nPara te orientar melhor${interestText}, o ideal é fazermos uma avaliação no ${clinicName}.\n\nPosso verificar alguns horários disponíveis para você?`,
    promotion: `Olá, ${firstName}! Tudo bem?\n\nPassando para te avisar que o ${clinicName} está com uma condição especial${interestText}.\n\nSe fizer sentido para você, posso te enviar os detalhes e horários disponíveis.`,
    followUp: `Olá, ${firstName}! Tudo bem?\n\nPassando para retomar nossa conversa${interestText}.\n\nFicou alguma dúvida ou quer que eu veja um horário para você no ${clinicName}?`,
    reactivationLead: `Olá, ${firstName}! Tudo bem?\n\nFaz um tempo que conversamos${interestText} e passei para saber se ainda deseja avaliar esse cuidado no ${clinicName}.\n\nPosso te ajudar por aqui quando quiser.`,
  };

  return templates[template];
}

export type WhatsAppReactivationMessageInput = {
  clientName: string;
  procedure?: string | null;
  lastVisit?: Date | string | null;
  clinicName?: string;
  /** Prazo de retorno cadastrado no procedimento (Configuracoes > servicos). */
  intervaloDias?: number | null;
};

// Mensagem de reativacao pensada para fidelizar: cita ha quanto tempo foi
// o ultimo atendimento, explica por que repetir faz diferenca e termina com
// uma pergunta facil de responder (dia e periodo). Para limpeza de pele usa
// o texto especifico; para os outros procedimentos, um texto geral.
export function buildReactivationWhatsAppMessage({
  clientName,
  procedure,
  lastVisit,
  clinicName = "Studio Realçar",
  intervaloDias = null,
}: WhatsAppReactivationMessageInput) {
  const firstName = getFirstName(clientName);
  const procedimento = (procedure || "").trim();
  const ehLimpezaDePele = /limpeza/i.test(procedimento);

  let tempo = "";
  if (lastVisit) {
    const dias = Math.max(
      0,
      Math.floor((Date.now() - new Date(lastVisit).getTime()) / 86400000),
    );
    const meses = Math.round(dias / 30);
    tempo = dias >= 60 ? `cerca de ${meses} meses` : `${dias} dias`;
  }

  if (ehLimpezaDePele) {
    const abertura = tempo
      ? `já faz ${tempo} desde a sua última limpeza de pele aqui no ${clinicName}`
      : `senti sua falta por aqui no ${clinicName}`;

    return `Oi, ${firstName}! Tudo bem? 😊\n\nPassando para te contar que ${abertura}.\n\n${intervaloDias && intervaloDias > 0 ? `O ideal é repetir a limpeza a cada ${intervaloDias} dias, mais ou menos` : "O ideal é repetir a limpeza com regularidade"}: é assim que a pele continua limpa, uniforme e com viço, e o resultado vai ficando melhor a cada sessão.\n\nQuer que eu veja um horário para você nesta semana? Me conta qual dia e período (manhã ou tarde) ficam melhores e eu já reservo para você. 💜`;
  }

  const abertura = tempo
    ? `já faz ${tempo} desde o seu último atendimento aqui no ${clinicName}${procedimento ? ` (${procedimento})` : ""}`
    : `senti sua falta por aqui no ${clinicName}`;

  return `Oi, ${firstName}! Tudo bem? 😊\n\nPassando para te contar que ${abertura}.\n\nManter o cuidado com regularidade é o que faz o resultado durar e ficar cada vez melhor.\n\nQuer que eu veja um horário para você? Me conta qual dia e período (manhã ou tarde) ficam melhores e eu já reservo. 💜`;
}

/**
 * 2a tentativa de retorno (a 1a mensagem ficou sem resposta). Texto curto e
 * diferente da primeira, com uma pergunta facil de responder. Nao sugere
 * horario fixo: quem atende confere a agenda antes de oferecer.
 */
export function buildReactivationSecondWhatsAppMessage({
  clientName,
  procedure,
  disseQueIaMarcar = false,
}: WhatsAppReactivationMessageInput & { disseQueIaMarcar?: boolean }) {
  const firstName = getFirstName(clientName);
  const procedimento = (procedure || "").trim();
  const oQue = /limpeza/i.test(procedimento)
    ? "sua próxima limpeza de pele"
    : procedimento
      ? `seu próximo atendimento de ${procedimento.toLowerCase()}`
      : "seu próximo atendimento";

  // Texto neutro: serve tanto para quem nao respondeu quanto para quem disse
  // que ia marcar (o sistema nao tem como saber com certeza).
  void disseQueIaMarcar;
  const lembrarDe = `${oQue.startsWith("sua") ? "da" : "do"} ${oQue}`;

  return `Oi, ${firstName}! Tudo bem? 😊\n\nPassando de novo por aqui para lembrar ${lembrarDe}, que já está na época.\n\nQuer que eu veja um horário para você? É só me responder com o dia e o período (manhã ou tarde) que ficam melhores. 💜`;
}

export function buildWhatsAppUrl(phone: string | null | undefined, message: string) {
  const normalizedPhone = normalizeBrazilianPhone(phone);
  const params = new URLSearchParams();

  if (normalizedPhone) {
    params.set("phone", normalizedPhone);
  }

  // O URLSearchParams aplica codificação UTF-8 corretamente, inclusive para emojis.
  params.set("text", message.normalize("NFC"));

  return `https://api.whatsapp.com/send?${params.toString()}`;
}
