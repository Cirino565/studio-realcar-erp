import { prisma } from "@/lib/prisma";
import { agoraSaoPaulo, inicioDia } from "@/lib/aniversario-automatico";
import { formatarReais, resumoDaSemana, textoPrevisao, type LinhaDaSemana } from "@/lib/alerta-anuncios";
import { enviarPush } from "@/lib/push";
import {
  enviarModeloTextoLongo,
  enviarTextoWhatsapp,
  telefoneInternacional,
  templateDoResumoAnuncios,
} from "@/lib/whatsapp-api";

/*
 * Toda segunda a partir das 9h: resumo da semana passada de cada campanha
 * ativa no WhatsApp do dono (gasto, clientes, quanto custou cada uma e se esta
 * OK ou precisa pausar). Uma vez por segunda. Vai pelo modelo aprovado; se o
 * modelo ainda nao estiver aprovado, tenta texto normal; se nada sair, vira
 * aviso no celular (push) para ninguem ficar sem o resumo.
 */

export const HORA_RESUMO_ANUNCIOS = 9;
const TIPO_EVENTO = "resumo-anuncios";

/** WhatsApp do dono: o de Configuracoes; senao o telefone do usuario administrador. */
export async function whatsappDoDono(): Promise<{ telefone: string | null; deOnde: "configuracoes" | "usuario" | null; nomeUsuario?: string }> {
  const linhas = await prisma
    .$queryRaw<Array<{ numero: string | null }>>`SELECT "whatsappDonoAlertas" AS "numero" FROM "ConfiguracaoClinica" ORDER BY "id" ASC LIMIT 1`
    .catch(() => [] as Array<{ numero: string | null }>);
  const configurado = (linhas[0]?.numero || "").trim();
  if (configurado && telefoneInternacional(configurado)) return { telefone: configurado, deOnde: "configuracoes" };

  const dono = await telefoneDoAdministrador();
  return dono ? { telefone: dono.telefone, deOnde: "usuario", nomeUsuario: dono.nome } : { telefone: null, deOnde: null };
}

/** Telefone do primeiro usuario administrador ativo (o dono). */
export async function telefoneDoAdministrador(): Promise<{ nome: string; telefone: string } | null> {
  const admins = await prisma.usuario.findMany({
    where: {
      status: "Ativo",
      telefone: { not: null },
      OR: [{ tipo: { equals: "admin", mode: "insensitive" } }, { perfil: { is: { nivel: { gte: 5 } } } }],
    },
    select: { nome: true, telefone: true },
    orderBy: { id: "asc" },
  });
  const dono = admins.find((usuario) => telefoneInternacional(usuario.telefone));
  return dono?.telefone ? { nome: dono.nome, telefone: dono.telefone } : null;
}

function diaCurto(dia: string) {
  return `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
}

function situacaoEmTexto(linha: LinhaDaSemana) {
  const vermelho = linha.alertas.find((alerta) => alerta.nivel === "vermelho");
  if (vermelho) return `🔴 Precisa pausar: ${vermelho.titulo.toLowerCase()}`;
  const amarelo = linha.alertas.find((alerta) => alerta.nivel === "amarelo");
  if (amarelo) return `🟡 Atenção: ${amarelo.titulo.toLowerCase()}`;
  if (linha.situacao === "sem-gasto") return "sem gasto";
  return "✅ OK";
}

function linhaDaCampanha(linha: LinhaDaSemana) {
  const clientes = `${linha.clientes} cliente${linha.clientes === 1 ? "" : "s"}`;
  const cada = linha.custoPorCliente === null ? "" : `, ${formatarReais(linha.custoPorCliente)} cada`;
  const google = linha.googleIncompleto ? " (gasto do Google pode estar incompleto)" : "";
  const desde = linha.medindoDesde ? ` (desde ${diaCurto(linha.medindoDesde)})` : "";
  const agendadas =
    linha.agendadasFuturas > 0
      ? ` ${linha.agendadasFuturas} agendada${linha.agendadasFuturas === 1 ? "" : "s"}; ${textoPrevisao(linha, linha.limite).replace(/^Se/, "se")}`
      : "";
  return `${linha.nome}${desde}: gastou ${formatarReais(linha.gasto)}, ${clientes}${cada}.${agendadas} ${situacaoEmTexto(linha)}${google}`;
}

export function montarResumoAnuncios(de: string, ate: string, linhas: LinhaDaSemana[]) {
  const titulo = `Resumo dos anúncios de ${diaCurto(de)} a ${diaCurto(ate)}`;
  if (linhas.length === 0) {
    return { titulo, texto: `📊 ${titulo}\n\nNenhuma campanha ativa.`, umaLinha: "Nenhuma campanha ativa." };
  }
  const itens = linhas.map(linhaDaCampanha);
  return {
    titulo,
    texto: `📊 *${titulo}*\n\n${itens.map((item) => `• ${item}`).join("\n\n")}\n\n(OK ou pausar olha os últimos 14 dias.)`,
    umaLinha: itens.join(" | "),
  };
}

export async function enviarResumoSemanalAnuncios(agora: Date = new Date()) {
  const { hojeISO, hora } = agoraSaoPaulo(agora);
  const diaDaSemana = new Date(`${hojeISO}T12:00:00Z`).getUTCDay();
  if (diaDaSemana !== 1) return { enviado: false, motivo: "não é segunda" };
  if (hora < HORA_RESUMO_ANUNCIOS || hora >= 21) return { enviado: false, motivo: "fora do horário" };

  const jaEnviou = await prisma.whatsappEvento.count({
    where: { tipo: TIPO_EVENTO, createdAt: { gte: inicioDia(hojeISO) } },
  });
  if (jaEnviou > 0) return { enviado: false, motivo: "já enviado hoje" };
  // Marca antes de mandar: duas rodadas juntas nunca mandam duas vezes.
  const evento = await prisma.whatsappEvento.create({
    data: { tipo: TIPO_EVENTO, acao: "preparando", bruto: "{}" },
  });

  const { de, ate, linhas } = await resumoDaSemana(agora);
  const resumo = montarResumoAnuncios(de, ate, linhas);
  const dono = await whatsappDoDono();

  let como = "push";
  let erro = dono.telefone ? "" : "sem WhatsApp do dono cadastrado";
  if (dono.telefone) {
    const modelo = await enviarModeloTextoLongo({
      template: templateDoResumoAnuncios(),
      telefone: dono.telefone,
      // O modelo ja diz "Resumo semanal dos anuncios do Studio Realcar: {{1}}. ..."
      texto: `de ${diaCurto(de)} a ${diaCurto(ate)}: ${resumo.umaLinha.replace(/[.\s]+$/, "")}`,
    });
    if (modelo.ok) como = "modelo";
    else {
      const numero = telefoneInternacional(dono.telefone) || dono.telefone;
      const texto = await enviarTextoWhatsapp(numero, resumo.texto);
      if (texto.ok) como = "texto";
      else erro = `${modelo.erro} / ${texto.erro}`;
    }
  }
  if (como === "push") {
    await enviarPush({
      titulo: resumo.titulo,
      corpo: resumo.umaLinha.slice(0, 300),
      url: "/painel-dono",
      tag: TIPO_EVENTO,
    }).catch(() => undefined);
  }
  await prisma.whatsappEvento
    .update({
      where: { id: evento.id },
      data: {
        telefone: dono.telefone,
        acao: como === "push" ? `push (WhatsApp não saiu: ${erro})` : `enviado por ${como}`,
      },
    })
    .catch(() => undefined);
  return { enviado: como !== "push", motivo: como === "push" ? erro : como };
}
