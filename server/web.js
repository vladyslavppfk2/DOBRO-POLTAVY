/*
 * Завантаження сторінок — чемно до чужих сайтів:
 * не більше двох запитів водночас до одного сайту, пауза між ними, robots.txt, кеш і зрозумілий User-Agent.
 */
const zlib = require('node:zlib');

const AGENT = 'Mozilla/5.0 (compatible; DobroPoltavyBot/1.0; student project)';
const BOT = 'dobropoltavybot';
const TIMEOUT = 20e3;
const PER_HOST = 2;
const GAP = 150;                 // мс між початками запитів до одного сайту
const MAX_SIZE = 4 * 1024 * 1024;
const DAY = 864e5;
const sleep = (ms) => new Promise((done) => { setTimeout(done, ms); });

/* ---------- Зрозумілі пояснення помилок ---------- */
class WebError extends Error {}
function explain(err) {
  if (err instanceof WebError) return err;
  const code = err.cause?.code || err.code || '';
  let text = 'не вдалося завантажити сторінку';
  if (err.name === 'TimeoutError' || err.name === 'AbortError' || /TIMEOUT|TIMEDOUT/.test(code)) text = `сайт не відповідає понад ${TIMEOUT / 1000} секунд`;
  else if (/ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH/.test(code)) text = 'немає зв’язку із сайтом';
  else if (/ECONNREFUSED|ECONNRESET|UND_ERR_SOCKET|EPIPE/.test(code)) text = 'сайт розірвав з’єднання';
  else if (/CERT|SELF_SIGNED|UNABLE_TO|ERR_TLS|ERR_SSL/.test(code)) text = 'проблема з сертифікатом сайту';
  return Object.assign(new WebError(text), { retry: !/CERT|SELF_SIGNED|UNABLE_TO/.test(code), code });
}
// Чи варто спробувати ще раз трохи згодом: сайт не відповів, а не відмовив
const isTemporary = (err) => Boolean(err.retry) || err.status === 429;
const HTTP_TEXT = { 401: 'сайт вимагає входу', 403: 'сайт відмовив у доступі', 404: 'сторінку не знайдено', 429: 'сайт просить зачекати' };

/* ---------- robots.txt ---------- */
function parseRobots(text) {
  const groups = [];
  let group = null;
  let open = false; // чи продовжується перелік User-agent
  for (const raw of text.split(/\r?\n/)) {
    const m = /^\s*([a-z-]+)\s*:\s*(.*?)\s*(?:#.*)?$/i.exec(raw);
    if (!m) continue;
    const [key, value] = [m[1].toLowerCase(), m[2]];
    if (key === 'user-agent') {
      if (!open) { group = { agents: [], rules: [], delay: 0 }; groups.push(group); }
      group.agents.push(value.toLowerCase());
      open = true;
      continue;
    }
    open = false;
    if (!group) continue;
    if ((key === 'allow' || key === 'disallow') && value) group.rules.push({ allow: key === 'allow', path: value });
    if (key === 'crawl-delay') group.delay = Math.min(Number(value) || 0, 5) * 1000;
  }
  const mine = groups.filter((g) => g.agents.some((a) => a !== '*' && BOT.includes(a)));
  const chosen = mine.length ? mine : groups.filter((g) => g.agents.includes('*'));
  const rules = chosen.flatMap((g) => g.rules).map((r) => ({
    ...r,
    re: new RegExp(`^${r.path.replace(/[.+?^{}()|[\]\\]/g, '\\$&').replace(/\*+/g, '.*').replace(/\\?\$$/, '$')}`)
  }));
  return {
    delay: Math.max(0, ...chosen.map((g) => g.delay)),
    // Перемагає найдовше правило, а за однакової довжини — дозвіл
    allows(path) {
      const hit = rules.filter((r) => r.re.test(path)).sort((a, b) => b.path.length - a.path.length || b.allow - a.allow)[0];
      return !hit || hit.allow;
    }
  };
}

/* ---------- Кодування ---------- */
function decode(buf, type) {
  const data = buf[0] === 0x1f && buf[1] === 0x8b ? zlib.gunzipSync(buf) : buf; // стиснений файл без позначки в заголовках
  const head = data.subarray(0, 2048).toString('latin1');
  const charset = (/charset=["']?([\w-]+)/i.exec(type || '') || /<meta[^>]+charset=["']?([\w-]+)/i.exec(head) || /encoding=["']([\w-]+)/i.exec(head) || [])[1];
  try {
    return new TextDecoder(charset || 'utf-8').decode(data);
  } catch {
    return data.toString('utf8');
  }
}

/* ---------- Клієнт ---------- */
function createWeb({ fetch: doFetch = globalThis.fetch, clock = Date.now, gap = GAP, timeout = TIMEOUT, log = () => {} } = {}) {
  const pages = new Map();   // адреса → { time, body }
  const robots = new Map();  // сайт → { time, rules }
  const hosts = new Map();   // сайт → { active, last, queue }

  async function request(url) {
    const res = await doFetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(timeout),
      headers: { 'user-agent': AGENT, accept: 'text/html,application/rss+xml,application/xml;q=0.9,*/*;q=0.5', 'accept-language': 'uk,en;q=0.3' }
    });
    if (!res.ok) {
      const note = HTTP_TEXT[res.status] || (res.status >= 500 ? 'помилка на боці сайту' : 'сайт відповів помилкою');
      throw Object.assign(new WebError(`${note} (${res.status})`), { status: res.status, retry: res.status >= 500 });
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_SIZE) throw new WebError('сторінка завелика');
    return decode(buf, res.headers.get('content-type'));
  }

  // Черга для кожного сайту: щонайбільше PER_HOST запитів водночас і пауза між ними
  async function polite(host, delay, job) {
    if (!hosts.has(host)) hosts.set(host, { active: 0, next: 0, queue: [], fails: 0, failed: 0 });
    const h = hosts.get(host);
    if (h.active >= PER_HOST) await new Promise((go) => { h.queue.push(go); });
    h.active++;
    try {
      // Сайт тричі поспіль не відповів — хвилину його не чекаємо, щоб не затримувати збір
      if (h.fails >= 3 && clock() - h.failed < 60e3) throw h.error;
      const wait = h.next - clock();
      h.next = Math.max(clock(), h.next) + Math.max(gap, delay);
      if (wait > 0) await sleep(wait);
      const body = await job();
      h.fails = 0;
      return body;
    } catch (err) {
      if (err.status) h.fails = 0; // відповідь із помилкою — теж відповідь
      else if (err !== h.error) Object.assign(h, { fails: h.fails + 1, failed: clock(), error: err });
      throw err;
    } finally {
      h.active--;
      h.queue.shift()?.();
    }
  }

  async function robotsFor(origin) {
    const known = robots.get(origin);
    if (known && clock() - known.time < DAY) return known.rules;
    const rules = request(`${origin}/robots.txt`)
      .then(parseRobots)
      .catch(() => parseRobots('')); // файлу немає — обмежень немає; якщо сайт недоступний, про це скаже сам запит сторінки
    robots.set(origin, { time: clock(), rules });
    return rules;
  }

  // ttl — скільки мілісекунд можна брати сторінку з кешу
  async function get(url, { ttl = 0 } = {}) {
    const known = pages.get(url);
    if (known && clock() - known.time < ttl) return known.body;
    const u = new URL(url);
    const rules = await robotsFor(u.origin);
    if (!rules.allows(u.pathname + u.search)) throw new WebError('robots.txt сайту забороняє автоматичний перегляд');
    const started = clock();
    for (let attempt = 1; ; attempt++) {
      try {
        const body = await polite(u.host, rules.delay, () => request(url));
        if (ttl) pages.set(url, { time: clock(), body }); // решту сторінок у пам’яті не тримаємо: на безплатному хостингу її мало
        log({ url, ok: true, ms: clock() - started });
        return body;
      } catch (raw) {
        const err = explain(raw);
        if (err.retry && attempt < 2) { await sleep(gap * 4); continue; }
        log({ url, ok: false, ms: clock() - started, error: err.message });
        throw err;
      }
    }
  }

  // Щоб кеш не ріс нескінченно, поки сервер працює тижнями
  function tidy(maxAge = 7 * DAY) {
    for (const [url, p] of pages) if (clock() - p.time > maxAge) pages.delete(url);
  }
  // Друга спроба: сайтам, які щойно не відповіли, знову даємо шанс
  function forgive() {
    for (const h of hosts.values()) h.fails = 0;
  }
  return { get, tidy, forgive };
}

module.exports = { createWeb, parseRobots, isTemporary, WebError };
