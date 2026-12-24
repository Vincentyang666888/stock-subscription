// 記住哪些裝置要收通知。App 來登記或取消，GitHub Actions 用密碼讀取清單。
const SITE = 'https://vincentyang666888.github.io';
const MAX_DEVICES = 200; // 網址是公開的，設上限避免被灌爆
// 只收各家瀏覽器的推播伺服器，避免清單被塞進任意網址
const PUSH_HOSTS = /^(fcm\.googleapis\.com|web\.push\.apple\.com|updates\.push\.services\.mozilla\.com|[\w.-]+\.notify\.windows\.com)$/;

const reply = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: {
    'content-type': 'application/json', 'cache-control': 'no-store',
    'access-control-allow-origin': SITE, 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'POST',
  },
});

async function isAdmin(request, env) {
  if (!env.ADMIN_TOKEN) return false;
  const hash = async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  const [a, b] = await Promise.all([hash(request.headers.get('authorization') || ''), hash(`Bearer ${env.ADMIN_TOKEN}`)]);
  return a.reduce((diff, v, i) => diff | (v ^ b[i]), 0) === 0;
}

function validSubscription(s) {
  try {
    const u = new URL(s.endpoint);
    return u.protocol === 'https:' && !u.port && PUSH_HOSTS.test(u.hostname) && s.endpoint.length <= 1500 &&
      /^[\w-]{87}=?$/.test(s.keys.p256dh) && /^[\w-]{22}={0,2}$/.test(s.keys.auth);
  } catch {
    return false;
  }
}

export default {
  async fetch(request, env) {
    const route = `${request.method} ${new URL(request.url).pathname}`;
    if (request.method === 'OPTIONS') return reply(200, {});
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS devices (endpoint TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL, added TEXT NOT NULL)').run();

    if (route === 'GET /devices') {
      if (!(await isAdmin(request, env))) return reply(401, { error: 'unauthorized' });
      const { results } = await env.DB.prepare('SELECT endpoint, p256dh, auth FROM devices ORDER BY added').all();
      return reply(200, results.map((r) => ({ endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth } })));
    }

    if (route !== 'POST /subscribe' && route !== 'POST /unsubscribe') return reply(404, { error: 'not found' });
    const text = await request.text();
    let body = null;
    try { if (text.length <= 4096) body = JSON.parse(text); } catch { /* 下面統一回 400 */ }

    if (route === 'POST /unsubscribe') {
      // 推播網址本身是無法猜到的長字串，知道它就等於持有那台裝置
      if (typeof body?.endpoint !== 'string') return reply(400, { error: 'bad request' });
      await env.DB.prepare('DELETE FROM devices WHERE endpoint = ?').bind(body.endpoint).run();
      return reply(200, { ok: true });
    }

    if (!validSubscription(body)) return reply(400, { error: 'bad subscription' });
    const r = await env.DB.prepare(
      `INSERT INTO devices (endpoint, p256dh, auth, added)
       SELECT ?1, ?2, ?3, datetime('now')
       WHERE (SELECT COUNT(*) FROM devices) < ?4 OR EXISTS (SELECT 1 FROM devices WHERE endpoint = ?1)
       ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth`,
    ).bind(body.endpoint, body.keys.p256dh, body.keys.auth, MAX_DEVICES).run();
    return r.meta.changes ? reply(200, { ok: true }) : reply(507, { error: 'full' });
  },
};
