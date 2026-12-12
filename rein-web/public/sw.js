// REIN のプッシュ通知（2026-12-12）。サーバー（lib/rein-push-server.ts）から届いた通知を出す。
// 何も保存しない（キャッシュしない）。ページや API の読み込みには一切触らない。
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = {}; }
  event.waitUntil(self.registration.showNotification(data.title || "REIN", {
    body: data.body || "",
    icon: "/rein-icon-192.png",
    badge: "/rein-icon-192.png",
    tag: data.tag || undefined,
    renotify: Boolean(data.tag),
    data: { url: data.url || "/" },
  }));
});
// 通知を押したら、開いている REIN があればそれを前に出して移動、無ければ新しく開く。
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || "/", self.location.origin).href;
  event.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of list) {
      if (new URL(client.url).origin !== self.location.origin) continue;
      try { client.postMessage({ type: "rein-push-open", url }); await client.focus(); return; } catch (e) { /* 次へ */ }
    }
    await self.clients.openWindow(url);
  })());
});
