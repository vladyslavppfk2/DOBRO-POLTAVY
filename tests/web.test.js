const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const { createWeb, parseRobots } = require('../server/web');

const html = (body, headers = {}) => new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8', ...headers } });
// Сайт, який відповідає через handler; robots.txt за замовчуванням немає
function web(handler, options = {}) {
  const seen = [];
  const fetch = async (url, init) => {
    if (!url.endsWith('/robots.txt')) seen.push(url);
    else if (!options.robots) return new Response('', { status: 404 });
    else return new Response(options.robots);
    return handler(url, init, seen.length);
  };
  return { seen, ...createWeb({ fetch, gap: 0, ...options }) };
}

describe('robots.txt', () => {
  const r = parseRobots('User-agent: *\nDisallow: /admin/\nDisallow: /*?s=\nAllow: /admin/open$\nCrawl-delay: 2\n\nUser-agent: OtherBot\nDisallow: /');
  test('найдовше правило перемагає, чужі правила не діють', () => {
    assert.deepEqual(['/news', '/admin/x', '/admin/open', '/admin/open/x', '/?s=збір'].map((p) => r.allows(p)), [true, false, true, false, false]);
    assert.equal(r.delay, 2000);
  });
  test('правила саме для нашого бота важливіші за загальні', () =>
    assert.equal(parseRobots('User-agent: *\nDisallow: /\n\nUser-agent: DobroPoltavyBot\nDisallow: /private').allows('/news'), true));
  test('заборонену сторінку не завантажуємо', async () => {
    const w = web(() => html('ні'), { robots: 'User-agent: *\nDisallow: /secret' });
    await assert.rejects(w.get('https://a.test/secret/1'), /robots\.txt/);
    assert.deepEqual(w.seen, []);
  });
});

describe('Завантаження сторінок', () => {
  test('не більше двох запитів водночас до одного сайту', async () => {
    let now = 0;
    let peak = 0;
    const w = web(async () => { peak = Math.max(peak, ++now); await new Promise((d) => { setTimeout(d, 5); }); now--; return html('так'); });
    await Promise.all(Array.from({ length: 8 }, (_, i) => w.get(`https://a.test/${i}`)));
    assert.equal(peak, 2);
    assert.equal(w.seen.length, 8);
  });
  test('кеш діє, поки не мине ttl', async () => {
    let time = 0;
    const w = web(() => html('так'), { clock: () => time });
    await w.get('https://a.test/x', { ttl: 100 });
    time = 50;
    await w.get('https://a.test/x', { ttl: 100 });
    time = 200;
    await w.get('https://a.test/x', { ttl: 100 });
    assert.equal(w.seen.length, 2);
  });
  test('кодування windows-1251 і стиснений файл без позначки', async () => {
    const cp1251 = Buffer.from([0xcf, 0xee, 0xeb, 0xf2, 0xe0, 0xe2, 0xe0]); // «Полтава»
    const w = web((url) => (url.endsWith('1') ? html(cp1251, { 'content-type': 'text/html; charset=windows-1251' }) : html(zlib.gzipSync('<rss>Полтава</rss>'))));
    assert.equal(await w.get('https://a.test/1'), 'Полтава');
    assert.equal(await w.get('https://a.test/2'), '<rss>Полтава</rss>');
  });
  test('зрозумілі пояснення помилок; після збою — одна повторна спроба', async () => {
    const w = web((url, _, n) => {
      if (url.endsWith('403')) return new Response('', { status: 403 });
      if (url.endsWith('once') && n === 2) return new Response('', { status: 502 });
      if (url.endsWith('off')) throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } });
      return html('так');
    });
    await assert.rejects(w.get('https://a.test/403'), /відмовив у доступі \(403\)/);
    assert.equal(await w.get('https://a.test/once'), 'так');
    await assert.rejects(w.get('https://b.test/off'), /немає зв’язку/);
  });
  test('сайт, що тричі поспіль не відповів, хвилину не чекаємо', async () => {
    const w = web(() => { throw Object.assign(new Error('t'), { name: 'TimeoutError' }); });
    for (let i = 0; i < 6; i++) await assert.rejects(w.get(`https://a.test/${i}`), /не відповідає/);
    assert.equal(w.seen.length, 3);
    w.forgive(); // друга спроба наприкінці збору: просимо сайт ще раз
    await assert.rejects(w.get('https://a.test/7'), /не відповідає/);
    assert.equal(w.seen.length, 5);
  });
});
