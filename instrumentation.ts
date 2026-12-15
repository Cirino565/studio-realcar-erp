// Roda uma vez quando o servidor sobe (Next.js). So no servidor Node.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { iniciarAgendadorWhatsapp } = await import("./lib/agendador-whatsapp");
    iniciarAgendadorWhatsapp();
    const { iniciarAgendadorMeta } = await import("./lib/agendador-meta");
    iniciarAgendadorMeta();
    // Leads abertos com R$ 0,00: preco do procedimento de interesse (uma vez ao subir).
    setTimeout(() => {
      import("./lib/valor-previsto-lead")
        .then(({ preencherValorPrevistoAbertos }) => preencherValorPrevistoAbertos())
        .then((total) => {
          if (total) console.log(`[leads] valor previsto preenchido em ${total} lead(s)`);
        })
        .catch((erro) => console.error("[leads] valor previsto", erro));
    }, 90 * 1000);
  }
}
