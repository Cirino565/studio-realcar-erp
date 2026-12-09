// Roda uma vez quando o servidor sobe (Next.js). So no servidor Node.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { iniciarAgendadorWhatsapp } = await import("./lib/agendador-whatsapp");
    iniciarAgendadorWhatsapp();
    const { iniciarAgendadorMeta } = await import("./lib/agendador-meta");
    iniciarAgendadorMeta();
  }
}
