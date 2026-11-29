// からだのふしぎ研究所：通知だけを扱う Service Worker（キャッシュはしない）
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

const MESSAGES = [
  'そろそろ、ちょこトレひとつどうですか？ 椅子から立つだけでもOKです。',
  '筋肉くんが待っています。30秒のちょこトレからでも大丈夫。',
  'ひと息つくついでに、かかと上げ10回はいかがですか？',
];
self.addEventListener('push', e => {
  const body = MESSAGES[Math.floor(Math.random() * MESSAGES.length)];
  e.waitUntil(self.registration.showNotification('からだのふしぎ研究所', {
    body, icon: 'img/icon.png', badge: 'img/icon.png', tag: 'chokotore',
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of list) if (c.url.includes('/lab/')) return c.focus();
    return self.clients.openWindow('./');
  })());
});
