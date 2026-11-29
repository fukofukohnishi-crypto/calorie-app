// からだのふしぎ研究所の通知の登録・記録時刻の更新
// 保存するのは、端末ID・通知の宛先・最後に記録した時刻・何日で知らせるか、だけ。記録の中身は受け取らない。
import { REDIS_URL, REDIS_TOKEN, redis, getVapid, validSubscription, sendPush } from './_push.js';

const ID_RE = /^[a-z0-9]{8,32}$/;

export default async function handler(req, res) {
  if (!REDIS_URL || !REDIS_TOKEN) return res.status(503).json({ error: '保存先（Upstash）が未設定です' });
  try {
    if (req.method === 'GET') {
      const v = await getVapid();
      return res.status(200).json({ publicKey: v.pub });
    }
    if (req.method !== 'POST') return res.status(405).end();
    const { action, id } = req.body || {};
    if (!ID_RE.test(id || '')) return res.status(400).json({ error: 'id が不正です' });
    const key = 'notify:dev:' + id;
    const days = Math.min(3, Math.max(1, parseInt((req.body || {}).days) || 2));

    if (action === 'subscribe') {
      const sub = (req.body || {}).subscription;
      if (!sub || !validSubscription(sub) || JSON.stringify(sub).length > 2000) return res.status(400).json({ error: '通知の宛先が不正です' });
      const [cur] = await redis([['GET', key]]);
      const old = cur ? JSON.parse(cur) : {};
      const last = Math.min(Date.now(), parseInt((req.body || {}).last) || old.last || Date.now());
      await redis([['SET', key, JSON.stringify({ sub: { endpoint: sub.endpoint }, days, last, notified: old.notified || 0 })], ['SADD', 'notify:ids', id]]);
      return res.status(200).json({ ok: true });
    }
    const [cur] = await redis([['GET', key]]);
    if (!cur) return res.status(404).json({ error: '登録されていません' });
    const rec = JSON.parse(cur);

    if (action === 'ping') { rec.last = Date.now(); }
    else if (action === 'settings') { rec.days = days; }
    else if (action === 'unsubscribe') { await redis([['DEL', key], ['SREM', 'notify:ids', id]]); return res.status(200).json({ ok: true }); }
    else if (action === 'test') {
      const status = await sendPush(rec.sub, await getVapid());
      return res.status(200).json({ ok: status >= 200 && status < 300, status });
    }
    else return res.status(400).json({ error: 'unknown action' });
    await redis([['SET', key, JSON.stringify(rec)]]);
    return res.status(200).json({ ok: true });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
}
