// 通知の共通処理：Upstash Redis（REST）と Web Push（VAPID、本文なしのプッシュ）
// 外部パッケージは使わず、Node 標準の crypto だけで署名する。
import { generateKeyPairSync, createPrivateKey, sign } from 'crypto';

// 接続時の Custom Prefix によって変数名が変わるので、*_REST_API_URL / *_REST_API_TOKEN の組を探す
function findRedisEnv() {
  const env = process.env;
  if (env.KV_REST_API_URL && env.KV_REST_API_TOKEN) return [env.KV_REST_API_URL, env.KV_REST_API_TOKEN];
  if (env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN) return [env.UPSTASH_REDIS_REST_URL, env.UPSTASH_REDIS_REST_TOKEN];
  for (const k of Object.keys(env)) {
    const m = k.match(/^(.*)_REST_API_URL$/);
    if (m && env[m[1] + '_REST_API_TOKEN']) return [env[k], env[m[1] + '_REST_API_TOKEN']];
  }
  return [];
}
export const [REDIS_URL, REDIS_TOKEN] = findRedisEnv();

export async function redis(cmds) {
  const r = await fetch(REDIS_URL + '/pipeline', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + REDIS_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmds),
  });
  if (!r.ok) throw new Error('storage HTTP ' + r.status);
  const out = await r.json();
  const bad = out.find(x => x.error);
  if (bad) throw new Error('storage: ' + bad.error);
  return out.map(x => x.result);
}

const b64url = buf => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = s => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');

// VAPID の鍵：初回にサーバーで作って Redis に保存する（環境変数の設定を不要にするため）
export async function getVapid() {
  let [saved] = await redis([['GET', 'notify:vapid']]);
  if (!saved) {
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const jwk = privateKey.export({ format: 'jwk' });
    const pub = b64url(Buffer.concat([Buffer.from([4]), fromB64url(jwk.x), fromB64url(jwk.y)]));
    // 同時に作られても先に保存された方を使う
    await redis([['SET', 'notify:vapid', JSON.stringify({ jwk, pub }), 'NX']]);
    [saved] = await redis([['GET', 'notify:vapid']]);
  }
  return JSON.parse(saved);
}

// 送り先として許す配信サービス（任意の URL にリクエストを送らせないため）
const PUSH_HOSTS = [/^web\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];
export function validSubscription(sub) {
  try {
    const u = new URL(sub.endpoint);
    return u.protocol === 'https:' && PUSH_HOSTS.some(re => re.test(u.hostname));
  } catch (e) { return false; }
}

// 本文なしのプッシュを送る。戻り値は HTTP ステータス
export async function sendPush(sub, vapid) {
  const u = new URL(sub.endpoint);
  const header = b64url(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const site = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL || 'calorie-app.vercel.app';
  const claims = b64url(JSON.stringify({ aud: u.origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'https://' + site }));
  const key = createPrivateKey({ key: vapid.jwk, format: 'jwk' });
  const sig = b64url(sign('sha256', Buffer.from(header + '.' + claims), { key, dsaEncoding: 'ieee-p1363' }));
  const r = await fetch(sub.endpoint, {
    method: 'POST',
    headers: { TTL: '43200', Urgency: 'normal', Authorization: `vapid t=${header}.${claims}.${sig}, k=${vapid.pub}`, 'Content-Length': '0' },
  });
  return r.status;
}

export const DAY = 86400000;
export const JST = 9 * 3600000;
// 日本時間の「今日の0時」（UTC のミリ秒）
export function jstMidnight(now) { return Math.floor((now + JST) / DAY) * DAY - JST; }
