import { procedimentoEhDepilacao } from "@/lib/whatsapp";

// Envio de mensagens pelo WhatsApp oficial (Telnyx + Meta).
// Tudo fica desligado ate as variaveis estarem no Railway:
//   TELNYX_API_KEY            chave da Telnyx (secreta)
//   WHATSAPP_NUMERO_STUDIO    numero que envia, ex.: +5511946413388
//   WHATSAPP_CONFIRMACAO_AUTOMATICA  "ligado" (clientes) | "teste" (so o numero de teste)
//   WHATSAPP_TELEFONE_TESTE   numero que recebe no modo teste
//   WHATSAPP_CONFIRMACAO_HORA hora a partir da qual envia (padrao 10)
//   TELNYX_MESSAGING_PROFILE_ID  perfil de mensagens da Telnyx (obrigatorio
//                             quando o numero do WhatsApp nao e da Telnyx)
//
// Aniversario automatico (presente), separado da confirmacao:
//   WHATSAPP_ANIVERSARIO            "ligado" (clientes) | "teste" (so o numero de teste)
//   WHATSAPP_TEMPLATE_ANIVERSARIO   nome do modelo aprovado (padrao aniversario_presente)
//   WHATSAPP_ANIVERSARIO_PRESENTE   texto do presente (padrao: o creme CH-01)
//
// Lembrete de sessoes do pacote (modelo de Utilidade):
//   WHATSAPP_PACOTES                "ligado" (clientes) | "teste" (so o numero de teste)
//   WHATSAPP_TEMPLATE_PACOTE        nome do modelo aprovado (padrao lembrete_pacote)
//
// "Saudade de voce" (modelo de Marketing), enviado pela pagina Retornos:
//   WHATSAPP_SAUDADE                "ligado" (clientes) | "teste" (so o numero de teste)
//   WHATSAPP_TEMPLATE_SAUDADE       nome do modelo aprovado (padrao saudade_de_voce)
//   WHATSAPP_CUSTO_MARKETING        custo estimado por mensagem, em reais (padrao 0,35)
//
// "Agendamento confirmado" (modelo de Utilidade), na hora em que o horario
// fica garantido (sinal pago):
//   WHATSAPP_AGENDAMENTO            "ligado" (clientes) | "teste" (so o numero de teste)
//   WHATSAPP_TEMPLATE_AGENDAMENTO   nome do modelo aprovado (padrao agendamento_confirmado).
//                                   Se o nome tiver "foto" (agendamento_confirmado_foto),
//                                   vai junto a foto do predio no cabecalho.
//   WHATSAPP_TEMPLATE_AGENDAMENTO_SEM_SINAL  modelo para horario SEM sinal
//                                   (avaliacao gratuita, sessao de pacote). Sem ela,
//                                   horario sem sinal nao recebe mensagem.
//   WHATSAPP_URL_PUBLICA            endereco do CRM (ex.: https://crm.seudominio.com.br);
//                                   sem ela, usa o endereco do Railway.
//
// 2a chamada de confirmacao (modelo de Utilidade), a tarde, so para quem nao
// respondeu a confirmacao da manha:
//   WHATSAPP_CONFIRMACAO_LEMBRETE           "ligado" | "teste"
//   WHATSAPP_TEMPLATE_CONFIRMACAO_LEMBRETE  nome do modelo (padrao confirmacao_lembrete)
//   WHATSAPP_CONFIRMACAO_LEMBRETE_HORA      hora (padrao 15)
//
// Pre-reserva (modelo de Utilidade), 7 dias antes, para a cliente confirmar:
//   WHATSAPP_PRE_RESERVA            "ligado" | "teste"
//   WHATSAPP_TEMPLATE_PRE_RESERVA   nome do modelo (padrao pre_reserva_confirmar)
//
// Pedido de avaliacao no Google (modelo de Utilidade), no dia seguinte:
//   WHATSAPP_AVALIACAO              "ligado" (clientes) | "teste" (so o numero de teste)
//   WHATSAPP_TEMPLATE_AVALIACAO     nome do modelo aprovado (padrao avaliacao_atendimento)

const URL_TELNYX = "https://api.telnyx.com/v2/messages/whatsapp";

export const TEMPLATE_CONFIRMACAO = "confirmacao_agendamento";
export const TEMPLATE_CONFIRMACAO_DEPILACAO = "confirmacao_depilacao";

export type ModoConfirmacao = "desligado" | "teste" | "ligado";

export function modoConfirmacaoAutomatica(): ModoConfirmacao {
  if (!process.env.TELNYX_API_KEY || !process.env.WHATSAPP_NUMERO_STUDIO) return "desligado";
  const modo = (process.env.WHATSAPP_CONFIRMACAO_AUTOMATICA || "").trim().toLowerCase();
  if (modo === "ligado") return "ligado";
  if (modo === "teste" && process.env.WHATSAPP_TELEFONE_TESTE) return "teste";
  return "desligado";
}

export function horaEnvioConfirmacao() {
  const hora = Number(process.env.WHATSAPP_CONFIRMACAO_HORA);
  return Number.isInteger(hora) && hora >= 6 && hora <= 20 ? hora : 10;
}

/** "(11) 94641-3388" -> "+5511946413388". Sem DDD valido: null. */
export function telefoneInternacional(telefone?: string | null) {
  let digitos = (telefone || "").replace(/\D/g, "");
  if (digitos.startsWith("00")) digitos = digitos.slice(2);
  if (digitos.length === 10 || digitos.length === 11) digitos = `55${digitos}`;
  if (!digitos.startsWith("55") || digitos.length < 12 || digitos.length > 13) return null;
  return `+${digitos}`;
}

/** Ultimos 8 digitos: compara telefones escritos de jeitos diferentes. */
export function finalTelefone(telefone?: string | null) {
  return (telefone || "").replace(/\D/g, "").slice(-8);
}

// O WhatsApp recusa variavel com quebra de linha, tab ou muitos espacos.
function textoVariavel(valor: string) {
  return valor.replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ").trim().slice(0, 200) || "-";
}

export type DadosConfirmacao = {
  agendamentoId: number;
  telefone: string;
  primeiroNome: string;
  procedimento: string;
  data: string; // "segunda-feira, 01/12/2026"
  horario: string; // "10:00"
};

// Modelos novos (depois de aprovados pela Meta) entram pelo Railway, sem mexer no codigo:
//   WHATSAPP_TEMPLATE_CONFIRMACAO / WHATSAPP_TEMPLATE_DEPILACAO
export function templateDaConfirmacao(procedimento: string) {
  const novoGeral = (process.env.WHATSAPP_TEMPLATE_CONFIRMACAO || "").trim();
  const novoDepilacao = (process.env.WHATSAPP_TEMPLATE_DEPILACAO || "").trim();
  return procedimentoEhDepilacao(procedimento)
    ? novoDepilacao || TEMPLATE_CONFIRMACAO_DEPILACAO
    : novoGeral || TEMPLATE_CONFIRMACAO;
}

/** Manda a confirmacao (template aprovado, com os botoes Confirmo / Preciso remarcar). */
export async function enviarConfirmacaoWhatsapp(dados: DadosConfirmacao) {
  const chave = process.env.TELNYX_API_KEY;
  const de = telefoneInternacional(process.env.WHATSAPP_NUMERO_STUDIO);
  const para = telefoneInternacional(dados.telefone);
  if (!chave || !de) return { ok: false as const, erro: "WhatsApp automático não configurado." };
  if (!para) return { ok: false as const, erro: "Telefone da cliente inválido." };

  const template = templateDaConfirmacao(dados.procedimento);
  const perfil = (process.env.TELNYX_MESSAGING_PROFILE_ID || "").trim();
  const corpo = {
    from: de,
    to: para,
    ...(perfil ? { messaging_profile_id: perfil } : {}),
    whatsapp_message: {
      type: "template",
      template: {
        name: template,
        language: { policy: "deterministic", code: "pt_BR" },
        components: [
          {
            type: "body",
            parameters: [
              { type: "text", text: textoVariavel(dados.primeiroNome) },
              { type: "text", text: textoVariavel(dados.procedimento) },
              { type: "text", text: textoVariavel(dados.data) },
              { type: "text", text: textoVariavel(dados.horario) },
            ],
          },
          {
            type: "button",
            sub_type: "quick_reply",
            index: 0,
            parameters: [{ type: "payload", payload: `CONFIRMAR:${dados.agendamentoId}` }],
          },
          {
            type: "button",
            sub_type: "quick_reply",
            index: 1,
            parameters: [{ type: "payload", payload: `REMARCAR:${dados.agendamentoId}` }],
          },
        ],
      },
    },
  };

  try {
    const resposta = await fetch(URL_TELNYX, {
      method: "POST",
      headers: { Authorization: `Bearer ${chave}`, "Content-Type": "application/json" },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(10000),
    });
    if (!resposta.ok) {
      const texto = (await resposta.text().catch(() => "")).slice(0, 500);
      console.error("[whatsapp] envio recusado", resposta.status, texto);
      return { ok: false as const, erro: `Telnyx respondeu ${resposta.status}.`, template };
    }
    return { ok: true as const, template };
  } catch (erro) {
    console.error("[whatsapp] falha no envio", erro);
    return { ok: false as const, erro: "Sem resposta da Telnyx.", template };
  }
}

// ---------------------------------------------------------------------------
// Aniversario com presente (modelo de Marketing, botoes Quero agendar / Nao
// quero receber). Liga e desliga sozinho, sem mexer na confirmacao.

export const TEMPLATE_ANIVERSARIO = "aniversario_presente";
export const PRESENTE_ANIVERSARIO_PADRAO = "um Creme Hidratante Principia CH-01 (valor R$ 39)";
/** Quantos dias o presente vale depois do aniversario. */
export const DIAS_VALIDADE_PRESENTE = 30;

export function modoAniversarioAutomatico(): ModoConfirmacao {
  if (!process.env.TELNYX_API_KEY || !process.env.WHATSAPP_NUMERO_STUDIO) return "desligado";
  const modo = (process.env.WHATSAPP_ANIVERSARIO || "").trim().toLowerCase();
  if (modo === "ligado") return "ligado";
  if (modo === "teste" && process.env.WHATSAPP_TELEFONE_TESTE) return "teste";
  return "desligado";
}

export function templateDoAniversario() {
  return (process.env.WHATSAPP_TEMPLATE_ANIVERSARIO || "").trim() || TEMPLATE_ANIVERSARIO;
}

export function presenteDoAniversario() {
  return (process.env.WHATSAPP_ANIVERSARIO_PRESENTE || "").trim() || PRESENTE_ANIVERSARIO_PADRAO;
}

export type DadosAniversario = {
  /** 0 no modo teste (o numero de teste nao e uma cliente). */
  clienteId: number;
  telefone: string;
  primeiroNome: string;
  presente: string;
  validoAte: string; // "15/01"
};

/** Manda o "Feliz aniversario" com o presente (modelo aprovado pela Meta). */
export async function enviarAniversarioWhatsapp(dados: DadosAniversario) {
  const chave = process.env.TELNYX_API_KEY;
  const de = telefoneInternacional(process.env.WHATSAPP_NUMERO_STUDIO);
  const para = telefoneInternacional(dados.telefone);
  const template = templateDoAniversario();
  if (!chave || !de) return { ok: false as const, erro: "WhatsApp automático não configurado.", template };
  if (!para) return { ok: false as const, erro: "Telefone da cliente inválido.", template };

  const perfil = (process.env.TELNYX_MESSAGING_PROFILE_ID || "").trim();
  const corpo = {
    from: de,
    to: para,
    ...(perfil ? { messaging_profile_id: perfil } : {}),
    whatsapp_message: {
      type: "template",
      template: {
        name: template,
        language: { policy: "deterministic", code: "pt_BR" },
        components: [
          {
            type: "body",
            parameters: [
              { type: "text", text: textoVariavel(dados.primeiroNome) },
              { type: "text", text: textoVariavel(dados.presente) },
              { type: "text", text: textoVariavel(dados.validoAte) },
            ],
          },
          {
            type: "button",
            sub_type: "quick_reply",
            index: 0,
            parameters: [{ type: "payload", payload: `ANIVERSARIO_AGENDAR:${dados.clienteId}` }],
          },
          {
            type: "button",
            sub_type: "quick_reply",
            index: 1,
            parameters: [{ type: "payload", payload: `SAIR_LISTA:${dados.clienteId}` }],
          },
        ],
      },
    },
  };

  try {
    const resposta = await fetch(URL_TELNYX, {
      method: "POST",
      headers: { Authorization: `Bearer ${chave}`, "Content-Type": "application/json" },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(10000),
    });
    if (!resposta.ok) {
      const texto = (await resposta.text().catch(() => "")).slice(0, 500);
      console.error("[whatsapp] aniversario recusado", resposta.status, texto);
      return { ok: false as const, erro: `Telnyx respondeu ${resposta.status}.`, template };
    }
    return { ok: true as const, template };
  } catch (erro) {
    console.error("[whatsapp] falha no envio do aniversario", erro);
    return { ok: false as const, erro: "Sem resposta da Telnyx.", template };
  }
}

// ---------------------------------------------------------------------------
// Lembrete de sessoes do pacote (modelo de Utilidade: fala de algo que a
// cliente ja comprou). Botoes: Quero agendar / Agora nao.

export const TEMPLATE_PACOTE = "lembrete_pacote";

export function modoLembretePacote(): ModoConfirmacao {
  if (!process.env.TELNYX_API_KEY || !process.env.WHATSAPP_NUMERO_STUDIO) return "desligado";
  const modo = (process.env.WHATSAPP_PACOTES || "").trim().toLowerCase();
  if (modo === "ligado") return "ligado";
  if (modo === "teste" && process.env.WHATSAPP_TELEFONE_TESTE) return "teste";
  return "desligado";
}

export function templateDoPacote() {
  return (process.env.WHATSAPP_TEMPLATE_PACOTE || "").trim() || TEMPLATE_PACOTE;
}

export type DadosLembretePacote = {
  /** 0 no modo teste (o numero de teste nao e uma cliente). */
  clienteId: number;
  telefone: string;
  primeiroNome: string;
  /** "3 sessões" / "1 sessão" */
  sessoesRestantes: string;
  /** Nome do pacote, como esta no cadastro. */
  pacote: string;
};

export async function enviarLembretePacoteWhatsapp(dados: DadosLembretePacote) {
  const chave = process.env.TELNYX_API_KEY;
  const de = telefoneInternacional(process.env.WHATSAPP_NUMERO_STUDIO);
  const para = telefoneInternacional(dados.telefone);
  const template = templateDoPacote();
  if (!chave || !de) return { ok: false as const, erro: "WhatsApp automático não configurado.", template };
  if (!para) return { ok: false as const, erro: "Telefone da cliente inválido.", template };

  const perfil = (process.env.TELNYX_MESSAGING_PROFILE_ID || "").trim();
  const corpo = {
    from: de,
    to: para,
    ...(perfil ? { messaging_profile_id: perfil } : {}),
    whatsapp_message: {
      type: "template",
      template: {
        name: template,
        language: { policy: "deterministic", code: "pt_BR" },
        components: [
          {
            type: "body",
            parameters: [
              { type: "text", text: textoVariavel(dados.primeiroNome) },
              { type: "text", text: textoVariavel(dados.sessoesRestantes) },
              { type: "text", text: textoVariavel(dados.pacote) },
            ],
          },
          {
            type: "button",
            sub_type: "quick_reply",
            index: 0,
            parameters: [{ type: "payload", payload: `PACOTE_AGENDAR:${dados.clienteId}` }],
          },
          {
            type: "button",
            sub_type: "quick_reply",
            index: 1,
            parameters: [{ type: "payload", payload: `PACOTE_DEPOIS:${dados.clienteId}` }],
          },
        ],
      },
    },
  };

  try {
    const resposta = await fetch(URL_TELNYX, {
      method: "POST",
      headers: { Authorization: `Bearer ${chave}`, "Content-Type": "application/json" },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(10000),
    });
    if (!resposta.ok) {
      const texto = (await resposta.text().catch(() => "")).slice(0, 500);
      console.error("[whatsapp] lembrete de pacote recusado", resposta.status, texto);
      return { ok: false as const, erro: `Telnyx respondeu ${resposta.status}.`, template };
    }
    return { ok: true as const, template };
  } catch (erro) {
    console.error("[whatsapp] falha no envio do lembrete de pacote", erro);
    return { ok: false as const, erro: "Sem resposta da Telnyx.", template };
  }
}

// ---------------------------------------------------------------------------
// "Saudade de voce": convite para voltar (modelo de Marketing), disparado a
// partir da pagina Retornos. Botoes: Quero agendar / Nao quero receber.

export const TEMPLATE_SAUDADE = "saudade_de_voce";

export function modoSaudade(): ModoConfirmacao {
  if (!process.env.TELNYX_API_KEY || !process.env.WHATSAPP_NUMERO_STUDIO) return "desligado";
  const modo = (process.env.WHATSAPP_SAUDADE || "").trim().toLowerCase();
  if (modo === "ligado") return "ligado";
  if (modo === "teste" && process.env.WHATSAPP_TELEFONE_TESTE) return "teste";
  return "desligado";
}

export function templateDaSaudade() {
  return (process.env.WHATSAPP_TEMPLATE_SAUDADE || "").trim() || TEMPLATE_SAUDADE;
}

/** Custo estimado de 1 mensagem de marketing (Meta + Telnyx), em reais. */
export function custoMensagemMarketing() {
  const valor = Number(String(process.env.WHATSAPP_CUSTO_MARKETING || "").replace(",", "."));
  return Number.isFinite(valor) && valor > 0 ? valor : 0.35;
}

export type DadosSaudade = {
  /** 0 no modo teste (o numero de teste nao e uma cliente). */
  clienteId: number;
  telefone: string;
  primeiroNome: string;
  /** "repetir a sua limpeza de pele" / "cuidar de você de novo" */
  frase: string;
};

export async function enviarSaudadeWhatsapp(dados: DadosSaudade) {
  const chave = process.env.TELNYX_API_KEY;
  const de = telefoneInternacional(process.env.WHATSAPP_NUMERO_STUDIO);
  const para = telefoneInternacional(dados.telefone);
  const template = templateDaSaudade();
  if (!chave || !de) return { ok: false as const, erro: "WhatsApp automático não configurado.", template };
  if (!para) return { ok: false as const, erro: "Telefone inválido.", template };

  const perfil = (process.env.TELNYX_MESSAGING_PROFILE_ID || "").trim();
  const corpo = {
    from: de,
    to: para,
    ...(perfil ? { messaging_profile_id: perfil } : {}),
    whatsapp_message: {
      type: "template",
      template: {
        name: template,
        language: { policy: "deterministic", code: "pt_BR" },
        components: [
          {
            type: "body",
            parameters: [
              { type: "text", text: textoVariavel(dados.primeiroNome) },
              { type: "text", text: textoVariavel(dados.frase) },
            ],
          },
          {
            type: "button",
            sub_type: "quick_reply",
            index: 0,
            parameters: [{ type: "payload", payload: `RETORNO_AGENDAR:${dados.clienteId}` }],
          },
          {
            type: "button",
            sub_type: "quick_reply",
            index: 1,
            parameters: [{ type: "payload", payload: `SAIR_LISTA:${dados.clienteId}` }],
          },
        ],
      },
    },
  };

  try {
    const resposta = await fetch(URL_TELNYX, {
      method: "POST",
      headers: { Authorization: `Bearer ${chave}`, "Content-Type": "application/json" },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(10000),
    });
    if (!resposta.ok) {
      const texto = (await resposta.text().catch(() => "")).slice(0, 500);
      console.error("[whatsapp] saudade recusada", resposta.status, texto);
      return { ok: false as const, erro: `Telnyx respondeu ${resposta.status}.`, template };
    }
    return { ok: true as const, template };
  } catch (erro) {
    console.error("[whatsapp] falha no envio da saudade", erro);
    return { ok: false as const, erro: "Sem resposta da Telnyx.", template };
  }
}

// ---------------------------------------------------------------------------
// "Agendamento confirmado" (modelo de Utilidade): sai quando o horario fica
// garantido. O botao "Ver localizacao" e fixo no modelo (nao vai aqui).

export const TEMPLATE_AGENDAMENTO = "agendamento_confirmado";

export function modoAgendamentoConfirmado(): ModoConfirmacao {
  if (!process.env.TELNYX_API_KEY || !process.env.WHATSAPP_NUMERO_STUDIO) return "desligado";
  const modo = (process.env.WHATSAPP_AGENDAMENTO || "").trim().toLowerCase();
  if (modo === "ligado") return "ligado";
  if (modo === "teste" && process.env.WHATSAPP_TELEFONE_TESTE) return "teste";
  return "desligado";
}

export function templateDoAgendamento() {
  return (process.env.WHATSAPP_TEMPLATE_AGENDAMENTO || "").trim() || TEMPLATE_AGENDAMENTO;
}

/** Modelo para horario sem sinal (null = nao manda nada sem sinal). */
export function templateDoAgendamentoSemSinal() {
  return (process.env.WHATSAPP_TEMPLATE_AGENDAMENTO_SEM_SINAL || "").trim() || null;
}

/** Foto do predio (public/whatsapp) para o cabecalho do modelo "com foto". */
export const CAMINHO_FOTO_PREDIO = "/whatsapp/como-chegar-studio-entrada.jpg";

export function enderecoPublicoDoCrm() {
  const configurado = (process.env.WHATSAPP_URL_PUBLICA || "").trim().replace(/\/+$/, "");
  if (configurado) return configurado.startsWith("http") ? configurado : `https://${configurado}`;
  const railway = (process.env.RAILWAY_PUBLIC_DOMAIN || "").trim();
  return railway ? `https://${railway}` : null;
}

export type DadosAgendamentoConfirmado = {
  telefone: string;
  primeiroNome: string;
  data: string; // "sexta-feira, 05/12"
  horario: string; // "14:00"
  procedimento: string;
  /** Modelo a usar (padrao: o de horario com sinal). */
  template?: string;
};

/** Manda o "Seu agendamento esta confirmado" (modelo aprovado pela Meta). */
export async function enviarAgendamentoConfirmadoWhatsapp(dados: DadosAgendamentoConfirmado) {
  const chave = process.env.TELNYX_API_KEY;
  const de = telefoneInternacional(process.env.WHATSAPP_NUMERO_STUDIO);
  const para = telefoneInternacional(dados.telefone);
  const template = dados.template || templateDoAgendamento();
  if (!chave || !de) return { ok: false as const, erro: "WhatsApp automático não configurado.", template };
  if (!para) return { ok: false as const, erro: "Telefone da cliente inválido.", template };
  const comFoto = template.toLowerCase().includes("foto");
  const base = enderecoPublicoDoCrm();
  if (comFoto && !base) {
    return { ok: false as const, erro: "Falta WHATSAPP_URL_PUBLICA no Railway (endereço do CRM, para a foto).", template };
  }

  const perfil = (process.env.TELNYX_MESSAGING_PROFILE_ID || "").trim();
  const corpo = {
    from: de,
    to: para,
    ...(perfil ? { messaging_profile_id: perfil } : {}),
    whatsapp_message: {
      type: "template",
      template: {
        name: template,
        language: { policy: "deterministic", code: "pt_BR" },
        components: [
          ...(comFoto
            ? [{ type: "header", parameters: [{ type: "image", image: { link: `${base}${CAMINHO_FOTO_PREDIO}` } }] }]
            : []),
          {
            type: "body",
            parameters: [
              { type: "text", text: textoVariavel(dados.primeiroNome) },
              { type: "text", text: textoVariavel(dados.data) },
              { type: "text", text: textoVariavel(dados.horario) },
              { type: "text", text: textoVariavel(dados.procedimento) },
            ],
          },
        ],
      },
    },
  };

  try {
    const resposta = await fetch(URL_TELNYX, {
      method: "POST",
      headers: { Authorization: `Bearer ${chave}`, "Content-Type": "application/json" },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(10000),
    });
    if (!resposta.ok) {
      const texto = (await resposta.text().catch(() => "")).slice(0, 500);
      console.error("[whatsapp] agendamento confirmado recusado", resposta.status, texto);
      return { ok: false as const, erro: `Telnyx respondeu ${resposta.status}.`, template };
    }
    return { ok: true as const, template };
  } catch (erro) {
    console.error("[whatsapp] falha no envio do agendamento confirmado", erro);
    return { ok: false as const, erro: "Sem resposta da Telnyx.", template };
  }
}

// ---------------------------------------------------------------------------
// Pedido de avaliacao no Google (modelo de Utilidade), no dia seguinte ao
// atendimento. O botao "Avaliar no Google" e fixo no modelo.

export const TEMPLATE_AVALIACAO = "avaliacao_atendimento";

export function modoAvaliacao(): ModoConfirmacao {
  if (!process.env.TELNYX_API_KEY || !process.env.WHATSAPP_NUMERO_STUDIO) return "desligado";
  const modo = (process.env.WHATSAPP_AVALIACAO || "").trim().toLowerCase();
  if (modo === "ligado") return "ligado";
  if (modo === "teste" && process.env.WHATSAPP_TELEFONE_TESTE) return "teste";
  return "desligado";
}

export function templateDaAvaliacao() {
  return (process.env.WHATSAPP_TEMPLATE_AVALIACAO || "").trim() || TEMPLATE_AVALIACAO;
}

/** Manda o pedido de avaliacao (nome e procedimento). */
export async function enviarAvaliacaoWhatsapp(dados: { telefone: string; primeiroNome: string; procedimento: string }) {
  const chave = process.env.TELNYX_API_KEY;
  const de = telefoneInternacional(process.env.WHATSAPP_NUMERO_STUDIO);
  const para = telefoneInternacional(dados.telefone);
  const template = templateDaAvaliacao();
  if (!chave || !de) return { ok: false as const, erro: "WhatsApp automático não configurado.", template };
  if (!para) return { ok: false as const, erro: "Telefone da cliente inválido.", template };

  const perfil = (process.env.TELNYX_MESSAGING_PROFILE_ID || "").trim();
  const corpo = {
    from: de,
    to: para,
    ...(perfil ? { messaging_profile_id: perfil } : {}),
    whatsapp_message: {
      type: "template",
      template: {
        name: template,
        language: { policy: "deterministic", code: "pt_BR" },
        components: [
          {
            type: "body",
            parameters: [
              { type: "text", text: textoVariavel(dados.primeiroNome) },
              { type: "text", text: textoVariavel(dados.procedimento) },
            ],
          },
        ],
      },
    },
  };

  try {
    const resposta = await fetch(URL_TELNYX, {
      method: "POST",
      headers: { Authorization: `Bearer ${chave}`, "Content-Type": "application/json" },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(10000),
    });
    if (!resposta.ok) {
      const texto = (await resposta.text().catch(() => "")).slice(0, 500);
      console.error("[whatsapp] avaliacao recusada", resposta.status, texto);
      return { ok: false as const, erro: `Telnyx respondeu ${resposta.status}.`, template };
    }
    return { ok: true as const, template };
  } catch (erro) {
    console.error("[whatsapp] falha no envio da avaliacao", erro);
    return { ok: false as const, erro: "Sem resposta da Telnyx.", template };
  }
}

// ---------------------------------------------------------------------------
// 2a chamada de confirmacao: mesmos botoes (Confirmo / Preciso remarcar) e os
// mesmos codigos, entao a resposta funciona igual a da 1a mensagem.

export const TEMPLATE_CONFIRMACAO_LEMBRETE = "confirmacao_lembrete";

export function modoLembreteConfirmacao(): ModoConfirmacao {
  if (!process.env.TELNYX_API_KEY || !process.env.WHATSAPP_NUMERO_STUDIO) return "desligado";
  const modo = (process.env.WHATSAPP_CONFIRMACAO_LEMBRETE || "").trim().toLowerCase();
  if (modo === "ligado") return "ligado";
  if (modo === "teste" && process.env.WHATSAPP_TELEFONE_TESTE) return "teste";
  return "desligado";
}

export function horaLembreteConfirmacao() {
  const hora = Number(process.env.WHATSAPP_CONFIRMACAO_LEMBRETE_HORA);
  return Number.isInteger(hora) && hora >= 11 && hora <= 19 ? hora : 15;
}

export function templateDoLembreteConfirmacao() {
  return (process.env.WHATSAPP_TEMPLATE_CONFIRMACAO_LEMBRETE || "").trim() || TEMPLATE_CONFIRMACAO_LEMBRETE;
}

/** "Ainda nao recebemos sua confirmacao..." (nome, dia, hora + botoes). */
export async function enviarLembreteConfirmacaoWhatsapp(dados: {
  agendamentoId: number;
  telefone: string;
  primeiroNome: string;
  dia: string; // "amanhã" ou "segunda-feira"
  horario: string;
}) {
  const chave = process.env.TELNYX_API_KEY;
  const de = telefoneInternacional(process.env.WHATSAPP_NUMERO_STUDIO);
  const para = telefoneInternacional(dados.telefone);
  const template = templateDoLembreteConfirmacao();
  if (!chave || !de) return { ok: false as const, erro: "WhatsApp automático não configurado.", template };
  if (!para) return { ok: false as const, erro: "Telefone da cliente inválido.", template };

  const perfil = (process.env.TELNYX_MESSAGING_PROFILE_ID || "").trim();
  const corpo = {
    from: de,
    to: para,
    ...(perfil ? { messaging_profile_id: perfil } : {}),
    whatsapp_message: {
      type: "template",
      template: {
        name: template,
        language: { policy: "deterministic", code: "pt_BR" },
        components: [
          {
            type: "body",
            parameters: [
              { type: "text", text: textoVariavel(dados.primeiroNome) },
              { type: "text", text: textoVariavel(dados.dia) },
              { type: "text", text: textoVariavel(dados.horario) },
            ],
          },
          {
            type: "button",
            sub_type: "quick_reply",
            index: 0,
            parameters: [{ type: "payload", payload: `CONFIRMAR:${dados.agendamentoId}` }],
          },
          {
            type: "button",
            sub_type: "quick_reply",
            index: 1,
            parameters: [{ type: "payload", payload: `REMARCAR:${dados.agendamentoId}` }],
          },
        ],
      },
    },
  };

  try {
    const resposta = await fetch(URL_TELNYX, {
      method: "POST",
      headers: { Authorization: `Bearer ${chave}`, "Content-Type": "application/json" },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(10000),
    });
    if (!resposta.ok) {
      const texto = (await resposta.text().catch(() => "")).slice(0, 500);
      console.error("[whatsapp] 2a confirmacao recusada", resposta.status, texto);
      return { ok: false as const, erro: `Telnyx respondeu ${resposta.status}.`, template };
    }
    return { ok: true as const, template };
  } catch (erro) {
    console.error("[whatsapp] falha no envio da 2a confirmacao", erro);
    return { ok: false as const, erro: "Sem resposta da Telnyx.", template };
  }
}

// ---------------------------------------------------------------------------
// Pre-reserva: "Seu horario de ... esta reservado. Podemos confirmar?" com os
// botoes "Confirmo o horário" (PRE_CONFIRMAR:id) e "Preciso remarcar" (REMARCAR:id).

export const TEMPLATE_PRE_RESERVA = "pre_reserva_confirmar";

export function modoPreReserva(): ModoConfirmacao {
  if (!process.env.TELNYX_API_KEY || !process.env.WHATSAPP_NUMERO_STUDIO) return "desligado";
  const modo = (process.env.WHATSAPP_PRE_RESERVA || "").trim().toLowerCase();
  if (modo === "ligado") return "ligado";
  if (modo === "teste" && process.env.WHATSAPP_TELEFONE_TESTE) return "teste";
  return "desligado";
}

export function templateDaPreReserva() {
  return (process.env.WHATSAPP_TEMPLATE_PRE_RESERVA || "").trim() || TEMPLATE_PRE_RESERVA;
}

export async function enviarPreReservaWhatsapp(dados: {
  agendamentoId: number;
  telefone: string;
  primeiroNome: string;
  data: string; // "segunda-feira, 14/12"
  horario: string;
  procedimento: string;
}) {
  const chave = process.env.TELNYX_API_KEY;
  const de = telefoneInternacional(process.env.WHATSAPP_NUMERO_STUDIO);
  const para = telefoneInternacional(dados.telefone);
  const template = templateDaPreReserva();
  if (!chave || !de) return { ok: false as const, erro: "WhatsApp automático não configurado.", template };
  if (!para) return { ok: false as const, erro: "Telefone da cliente inválido.", template };

  const perfil = (process.env.TELNYX_MESSAGING_PROFILE_ID || "").trim();
  const corpo = {
    from: de,
    to: para,
    ...(perfil ? { messaging_profile_id: perfil } : {}),
    whatsapp_message: {
      type: "template",
      template: {
        name: template,
        language: { policy: "deterministic", code: "pt_BR" },
        components: [
          {
            type: "body",
            parameters: [
              { type: "text", text: textoVariavel(dados.primeiroNome) },
              { type: "text", text: textoVariavel(dados.data) },
              { type: "text", text: textoVariavel(dados.horario) },
              { type: "text", text: textoVariavel(dados.procedimento) },
            ],
          },
          {
            type: "button",
            sub_type: "quick_reply",
            index: 0,
            parameters: [{ type: "payload", payload: `PRE_CONFIRMAR:${dados.agendamentoId}` }],
          },
          {
            type: "button",
            sub_type: "quick_reply",
            index: 1,
            parameters: [{ type: "payload", payload: `REMARCAR:${dados.agendamentoId}` }],
          },
        ],
      },
    },
  };

  try {
    const resposta = await fetch(URL_TELNYX, {
      method: "POST",
      headers: { Authorization: `Bearer ${chave}`, "Content-Type": "application/json" },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(10000),
    });
    if (!resposta.ok) {
      const texto = (await resposta.text().catch(() => "")).slice(0, 500);
      console.error("[whatsapp] pre-reserva recusada", resposta.status, texto);
      return { ok: false as const, erro: `Telnyx respondeu ${resposta.status}.`, template };
    }
    return { ok: true as const, template };
  } catch (erro) {
    console.error("[whatsapp] falha no envio da pre-reserva", erro);
    return { ok: false as const, erro: "Sem resposta da Telnyx.", template };
  }
}

// ---------------------------------------------------------------------------
// "Vamos remarcar?" para quem desmarcou/faltou e ficou de remarcar (lista
// "Para remarcar" da Agenda). Botoes: Quero remarcar / Agora nao.
//
//   WHATSAPP_LEMBRETE_REMARCAR   desligado (padrao) | teste | ligado
//   WHATSAPP_TEMPLATE_REMARCAR   nome do modelo (padrao lembrete_remarcar)

export const TEMPLATE_REMARCAR = "lembrete_remarcar";

export function modoLembreteRemarcar(): ModoConfirmacao {
  if (!process.env.TELNYX_API_KEY || !process.env.WHATSAPP_NUMERO_STUDIO) return "desligado";
  const modo = (process.env.WHATSAPP_LEMBRETE_REMARCAR || "").trim().toLowerCase();
  if (modo === "ligado") return "ligado";
  if (modo === "teste" && process.env.WHATSAPP_TELEFONE_TESTE) return "teste";
  return "desligado";
}

export function templateDoRemarcar() {
  return (process.env.WHATSAPP_TEMPLATE_REMARCAR || "").trim() || TEMPLATE_REMARCAR;
}

export async function enviarLembreteRemarcarWhatsapp(dados: {
  /** 0 no modo teste. */
  agendamentoId: number;
  telefone: string;
  primeiroNome: string;
  procedimento: string;
}) {
  const chave = process.env.TELNYX_API_KEY;
  const de = telefoneInternacional(process.env.WHATSAPP_NUMERO_STUDIO);
  const para = telefoneInternacional(dados.telefone);
  const template = templateDoRemarcar();
  if (!chave || !de) return { ok: false as const, erro: "WhatsApp automático não configurado.", template };
  if (!para) return { ok: false as const, erro: "Telefone inválido.", template };

  const perfil = (process.env.TELNYX_MESSAGING_PROFILE_ID || "").trim();
  const corpo = {
    from: de,
    to: para,
    ...(perfil ? { messaging_profile_id: perfil } : {}),
    whatsapp_message: {
      type: "template",
      template: {
        name: template,
        language: { policy: "deterministic", code: "pt_BR" },
        components: [
          {
            type: "body",
            parameters: [
              { type: "text", text: textoVariavel(dados.primeiroNome) },
              { type: "text", text: textoVariavel(dados.procedimento) },
            ],
          },
          {
            type: "button",
            sub_type: "quick_reply",
            index: 0,
            parameters: [{ type: "payload", payload: `REMARCAR_SIM:${dados.agendamentoId}` }],
          },
          {
            type: "button",
            sub_type: "quick_reply",
            index: 1,
            parameters: [{ type: "payload", payload: `REMARCAR_DEPOIS:${dados.agendamentoId}` }],
          },
        ],
      },
    },
  };

  try {
    const resposta = await fetch(URL_TELNYX, {
      method: "POST",
      headers: { Authorization: `Bearer ${chave}`, "Content-Type": "application/json" },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(10000),
    });
    if (!resposta.ok) {
      const texto = (await resposta.text().catch(() => "")).slice(0, 500);
      console.error("[whatsapp] lembrete de remarcar recusado", resposta.status, texto);
      return { ok: false as const, erro: `Telnyx respondeu ${resposta.status}.`, template };
    }
    return { ok: true as const, template };
  } catch (erro) {
    console.error("[whatsapp] falha no lembrete de remarcar", erro);
    return { ok: false as const, erro: "Sem resposta da Telnyx.", template };
  }
}

// ---------------------------------------------------------------------------
// Atendente virtual (IA): responde as clientes com texto livre (so dentro das
// 24 horas depois da ultima mensagem dela, regra do WhatsApp).
//
//   ATENDIMENTO_IA         desligado (padrao) | teste | ligado
//                          teste = so responde o WHATSAPP_TELEFONE_TESTE
//   ANTHROPIC_API_KEY      chave da IA (vai direto no Railway)
//   ATENDIMENTO_IA_MODELO  opcional (padrao claude-haiku-5-5)

export function modoAtendimentoIa(): ModoConfirmacao {
  if (!process.env.TELNYX_API_KEY || !process.env.WHATSAPP_NUMERO_STUDIO || !process.env.ANTHROPIC_API_KEY) {
    return "desligado";
  }
  const modo = (process.env.ATENDIMENTO_IA || "").trim().toLowerCase();
  if (modo === "ligado") return "ligado";
  if (modo === "teste" && process.env.WHATSAPP_TELEFONE_TESTE) return "teste";
  return "desligado";
}

/** Texto livre (sem modelo). `para` e o numero como o WhatsApp mandou. */
export async function enviarTextoWhatsapp(para: string, texto: string) {
  const chave = process.env.TELNYX_API_KEY;
  const de = telefoneInternacional(process.env.WHATSAPP_NUMERO_STUDIO);
  const digitos = para.replace(/\D/g, "");
  if (!chave || !de) return { ok: false as const, erro: "WhatsApp automático não configurado." };
  if (digitos.length < 12 || digitos.length > 13) return { ok: false as const, erro: "Telefone inválido." };
  const perfil = (process.env.TELNYX_MESSAGING_PROFILE_ID || "").trim();
  try {
    const resposta = await fetch(URL_TELNYX, {
      method: "POST",
      headers: { Authorization: `Bearer ${chave}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: de,
        to: `+${digitos}`,
        ...(perfil ? { messaging_profile_id: perfil } : {}),
        whatsapp_message: { type: "text", text: { body: texto.slice(0, 4000) } },
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!resposta.ok) {
      const corpo = (await resposta.text().catch(() => "")).slice(0, 500);
      console.error("[whatsapp] texto recusado", resposta.status, corpo);
      return { ok: false as const, erro: `Telnyx respondeu ${resposta.status}.` };
    }
    return { ok: true as const };
  } catch (erro) {
    console.error("[whatsapp] falha ao mandar texto", erro);
    return { ok: false as const, erro: "Sem resposta da Telnyx." };
  }
}

// ---------------------------------------------------------------------------
// Modelos com nome + procedimento e dois botoes de resposta rapida:
//  - cliente_faltou ("Sentimos sua falta hoje"): sai na hora em que a equipe
//    marca "Faltou" (mesmo interruptor do "Vamos remarcar?");
//  - ultima_chamada_lead: para o lead que foi para Perdido sem responder.
//
//   WHATSAPP_ULTIMA_CHAMADA_LEAD   desligado (padrao) | teste | ligado
//   WHATSAPP_TEMPLATE_FALTOU       nome do modelo (padrao cliente_faltou)
//   WHATSAPP_TEMPLATE_ULTIMA_CHAMADA  nome do modelo (padrao ultima_chamada_lead)

export function modoUltimaChamadaLead(): ModoConfirmacao {
  if (!process.env.TELNYX_API_KEY || !process.env.WHATSAPP_NUMERO_STUDIO) return "desligado";
  const modo = (process.env.WHATSAPP_ULTIMA_CHAMADA_LEAD || "").trim().toLowerCase();
  if (modo === "ligado") return "ligado";
  if (modo === "teste" && process.env.WHATSAPP_TELEFONE_TESTE) return "teste";
  return "desligado";
}

export function templateDaFalta() {
  return (process.env.WHATSAPP_TEMPLATE_FALTOU || "").trim() || "cliente_faltou";
}

export function templateDaUltimaChamada() {
  return (process.env.WHATSAPP_TEMPLATE_ULTIMA_CHAMADA || "").trim() || "ultima_chamada_lead";
}

export async function enviarModeloNomeProcedimento(dados: {
  template: string;
  telefone: string;
  primeiroNome: string;
  procedimento: string;
  /** Codigos dos dois botoes (ex.: REMARCAR_SIM:12, REMARCAR_DEPOIS:12). */
  botoes: [string, string];
}) {
  const chave = process.env.TELNYX_API_KEY;
  const de = telefoneInternacional(process.env.WHATSAPP_NUMERO_STUDIO);
  const para = telefoneInternacional(dados.telefone);
  const template = dados.template;
  if (!chave || !de) return { ok: false as const, erro: "WhatsApp automático não configurado.", template };
  if (!para) return { ok: false as const, erro: "Telefone inválido.", template };

  const perfil = (process.env.TELNYX_MESSAGING_PROFILE_ID || "").trim();
  const corpo = {
    from: de,
    to: para,
    ...(perfil ? { messaging_profile_id: perfil } : {}),
    whatsapp_message: {
      type: "template",
      template: {
        name: template,
        language: { policy: "deterministic", code: "pt_BR" },
        components: [
          {
            type: "body",
            parameters: [
              { type: "text", text: textoVariavel(dados.primeiroNome) },
              { type: "text", text: textoVariavel(dados.procedimento) },
            ],
          },
          ...dados.botoes.map((payload, index) => ({
            type: "button",
            sub_type: "quick_reply",
            index,
            parameters: [{ type: "payload", payload }],
          })),
        ],
      },
    },
  };

  try {
    const resposta = await fetch(URL_TELNYX, {
      method: "POST",
      headers: { Authorization: `Bearer ${chave}`, "Content-Type": "application/json" },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(10000),
    });
    if (!resposta.ok) {
      const texto = (await resposta.text().catch(() => "")).slice(0, 500);
      console.error(`[whatsapp] ${template} recusado`, resposta.status, texto);
      return { ok: false as const, erro: `Telnyx respondeu ${resposta.status}.`, template };
    }
    return { ok: true as const, template };
  } catch (erro) {
    console.error(`[whatsapp] falha no envio de ${template}`, erro);
    return { ok: false as const, erro: "Sem resposta da Telnyx.", template };
  }
}

// ---------------------------------------------------------------------------
// Resumo semanal dos anuncios para o WhatsApp do dono (toda segunda, 9h).
//   WHATSAPP_TEMPLATE_RESUMO_ANUNCIOS  nome do modelo (padrao resumo_anuncios_semana)
// Modelo de Utilidade com uma variavel {{1}} (o resumo numa linha so).

export function templateDoResumoAnuncios() {
  return (process.env.WHATSAPP_TEMPLATE_RESUMO_ANUNCIOS || "").trim() || "resumo_anuncios_semana";
}

/** Modelo com uma variavel de texto longo (ate 900 letras, numa linha so). */
export async function enviarModeloTextoLongo(dados: { template: string; telefone: string; texto: string }) {
  const chave = process.env.TELNYX_API_KEY;
  const de = telefoneInternacional(process.env.WHATSAPP_NUMERO_STUDIO);
  const para = telefoneInternacional(dados.telefone);
  if (!chave || !de) return { ok: false as const, erro: "WhatsApp automático não configurado." };
  if (!para) return { ok: false as const, erro: "Telefone inválido." };
  const variavel =
    dados.texto.replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ").trim().slice(0, 900) || "-";
  const perfil = (process.env.TELNYX_MESSAGING_PROFILE_ID || "").trim();
  try {
    const resposta = await fetch(URL_TELNYX, {
      method: "POST",
      headers: { Authorization: `Bearer ${chave}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: de,
        to: para,
        ...(perfil ? { messaging_profile_id: perfil } : {}),
        whatsapp_message: {
          type: "template",
          template: {
            name: dados.template,
            language: { policy: "deterministic", code: "pt_BR" },
            components: [{ type: "body", parameters: [{ type: "text", text: variavel }] }],
          },
        },
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!resposta.ok) {
      const corpo = (await resposta.text().catch(() => "")).slice(0, 500);
      console.error(`[whatsapp] ${dados.template} recusado`, resposta.status, corpo);
      return { ok: false as const, erro: `Telnyx respondeu ${resposta.status}.` };
    }
    return { ok: true as const };
  } catch (erro) {
    console.error(`[whatsapp] falha no envio de ${dados.template}`, erro);
    return { ok: false as const, erro: "Sem resposta da Telnyx." };
  }
}
