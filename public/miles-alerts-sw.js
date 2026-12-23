// Show alerts on the producer's phone (Miles phase 3). It listens for pushes and nothing else: no
// fetch handler, no cache, so it can never serve anyone an old page.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let alert = {};
  try { alert = event.data ? event.data.json() : {}; } catch { alert = {}; }
  event.waitUntil((async () => {
    await self.registration.showNotification(alert.title || "West Peek Live", {
      body: alert.body || "Open the event to see what happened.",
      icon: "/icon.png",
      tag: alert.id,
      data: { url: alert.url || "/app" },
    });
    if (alert.id) {
      await fetch("/api/miles/alert-shown", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: alert.id }) }).catch(() => undefined);
    }
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || "/app", self.location.origin);
  // Only ever a page of this app.
  const url = target.origin === self.location.origin ? target.href : self.location.origin + "/app";
  event.waitUntil(self.clients.openWindow(url));
});
