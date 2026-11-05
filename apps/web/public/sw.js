/*
 * Service worker do ElderWatch: recebe as notificações push e abre o painel no toque.
 * Não guarda páginas em cache (o painel sempre busca a versão mais recente).
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: 'ElderWatch', body: event.data ? event.data.text() : '' };
  }
  const critical = Boolean(data.critical);
  const title = data.title || 'ElderWatch';
  const options = {
    body: data.body || '',
    tag: data.tag || 'elderwatch',
    renotify: true,
    requireInteraction: critical,
    silent: false,
    vibrate: critical ? [500, 200, 500, 200, 900] : [200],
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-72.png',
    timestamp: typeof data.sentAt === 'number' ? data.sentAt : Date.now(),
    data: { url: data.url || '/', alertId: data.alertId || null },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windows) {
        if (new URL(client.url).origin === self.location.origin && 'focus' in client) {
          await client.focus();
          if ('navigate' in client) await client.navigate(target);
          return;
        }
      }
      await self.clients.openWindow(target);
    })(),
  );
});
