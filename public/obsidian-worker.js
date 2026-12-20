/* global self */
const alertas = new URL("/dashboard/alerts", self.location.origin).href;

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.mode !== "navigate" || request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(fetch(request).catch(() => new Response(
    '<!doctype html><html lang="es-AR"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Obsidian sin conexión</title><main><h1>Estás sin conexión</h1><p>Volvé a conectarte y recargá para usar Obsidian.</p></main></html>',
    { status: 503, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } },
  )));
});

self.addEventListener("push", (event) => {
  let kind;
  try { kind = event.data?.json()?.kind; } catch {}
  event.waitUntil(self.registration.showNotification("Obsidian Finances", {
    body: kind === "test" ? "Las notificaciones están funcionando." : "Tenés un vencimiento próximo.",
    icon: "/obsidian-192.png",
    tag: kind === "test" ? "obsidian-test" : "obsidian-deadline",
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const tab = windows.find((client) => {
      try {
        const parsed = new URL(client.url);
        return parsed.origin === self.location.origin && parsed.pathname === "/dashboard/alerts";
      } catch {
        return false;
      }
    });
    return tab ? tab.focus() : self.clients.openWindow(alertas);
  })());
});
