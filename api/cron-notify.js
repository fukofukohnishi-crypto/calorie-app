// 毎日 13:00（日本時間）に Vercel Cron から呼ばれる。
// 決めた日数のあいだ記録がない端末にだけ、本文なしのプッシュを1回送る（同じ日に2回は送らない）。
import { REDIS_URL, REDIS_TOKEN, redis, getVapid, sendPush, DAY, jstMidnight } from './_push.js';

export default async function handler(req, res) {
  // CRON_SECRET を設定している場合は、Vercel Cron からの呼び出しだけを受け付ける
  if (process.env.CRON_SECRET && req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) return res.status(401).end();
  if (!REDIS_URL || !REDIS_TOKEN) return res.status(503).json({ error: '保存先（Upstash）が未設定です' });
  try {
    const now = Date.now(), today0 = jstMidnight(now);
    const [ids] = await redis([['SMEMBERS', 'notify:ids']]);
    if (!ids || !ids.length) return res.status(200).json({ sent: 0, checked: 0 });
    const recs = await redis(ids.map(id => ['GET', 'notify:dev:' + id]));
    const vapid = await getVapid();
    let sent = 0;
    for (let i = 0; i < ids.length; i++) {
      if (!recs[i]) { await redis([['SREM', 'notify:ids', ids[i]]]); continue; }
      const r = JSON.parse(recs[i]);
      // days=1 なら今日の0時以降、days=2 なら昨日の0時以降に記録がなければ知らせる
      const since = today0 - ((r.days || 2) - 1) * DAY;
      if (r.last >= since || (r.notified || 0) >= today0) continue;
      const status = await sendPush(r.sub, vapid);
      if (status === 404 || status === 410) { await redis([['DEL', 'notify:dev:' + ids[i]], ['SREM', 'notify:ids', ids[i]]]); continue; }
      if (status >= 200 && status < 300) { r.notified = now; sent++; await redis([['SET', 'notify:dev:' + ids[i], JSON.stringify(r)]]); }
    }
    return res.status(200).json({ sent, checked: ids.length });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
}
