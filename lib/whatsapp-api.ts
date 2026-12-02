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
