// Service worker do Studio Realçar: so cuida dos avisos no celular.
// Nao guarda paginas em cache (o sistema continua sempre atualizado).
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let aviso = { titulo: "Studio Realçar", corpo: "", url: "/agenda", tag: undefined };
  try {
    aviso = { ...aviso, ...(event.data ? event.data.json() : {}) };
  } catch {
    aviso.corpo = event.data ? event.data.text() : "";
  }
  event.waitUntil(
    self.registration.showNotification(aviso.titulo, {
      body: aviso.corpo,
      icon: "/icon.png",
      badge: "/icon.png",
      tag: aviso.tag,
      data: { url: aviso.url || "/agenda" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/agenda";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((janelas) => {
      for (const janela of janelas) {
        if ("focus" in janela) {
          janela.navigate(url).catch(() => undefined);
          return janela.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
