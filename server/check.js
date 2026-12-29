/*
 * Перевірка джерел з консолі: npm run check (або check.bat у Windows — результат відкриється у файлі check.txt).
 * Показує кожен запит, кілька записів з кожного сайту, акції, які з них вийшли, і чому відхилено решту.
 * Якщо на сторінці не знайдено жодного запису, друкує посилання з неї: за ними видно, що змінилося в адресах.
 */
const cheerio = require('cheerio');
const all = require('./sources');
const { createWeb } = require('./web');
const { createAggregator } = require('./aggregator');
const { charityScore, isInvite } = require('./facts');
const { posts } = require('./telegram');

const requests = [];
const items = {};   // джерело → записи до відбору
const rejected = []; // записи, які не стали акціями
const pages = {};   // джерело → завантажені сторінки
const readable = (url) => { try { return decodeURI(url); } catch { return url; } };

const sources = all.map((s) => ({
  ...s,
  async collect(ctx) {
    pages[s.id] = [];
    items[s.id] = await s.collect({
      ...ctx,
      page: async (url, options) => {
        const body = await ctx.page(url, options);
        pages[s.id].push({ url, body });
        return body;
      }
    });
    return items[s.id];
  }
}));

function linksOf(html) {
  const $ = cheerio.load(html);
  const found = $('a[href]').toArray().map((a) => `${$(a).attr('href')}  «${$(a).text().replace(/\s+/g, ' ').trim().slice(0, 60)}»`);
  return [...new Set(found)].slice(0, 40);
}
// Записи з усього списку, а не лише з початку: у ЗМІСТу спершу йдуть збори, а новини — далі
const sample = (list, n) => list.filter((_, i) => i % Math.ceil(list.length / n) === 0);
const reason = (why) => why.replace(/\s*\(.*$|:.*$/, '');
// Ці причини однозначні. Решту варто переглянути: чи не відкинуто справжню акцію
const CLEAR = /^(?:немає благодійних слів|давня публікація|давно минула|збір завершено|інша область)/;
const dateOf = (x) => (x.when ? `${x.when.start}${x.when.end ? `..${x.when.end}` : ''}${x.when.time ? ` ${x.when.time}` : ''}` : x.published || 'без дати');

const aggregator = createAggregator({
  sources,
  web: createWeb({ log: (r) => requests.push(r) }),
  onError: (source, err) => console.error(`[${source.name}]`, err),
  onReject: (source, item, why) => rejected.push({ source, item, why })
});

aggregator.refresh({ force: true }).then(() => {
  const s = aggregator.snapshot();
  console.log(`Перевірка ${s.sources[0].checked}, Node.js ${process.versions.node}\n\nДЖЕРЕЛА`);
  for (const x of s.sources) {
    console.log(`${x.state === 'ok' ? 'так' : 'НІ '}  ${x.name}: записів ${x.seen}, акцій ${x.found}${x.error ? `. ${x.error}` : ''}`);
    const why = {};
    rejected.filter((r) => r.source.id === x.id).forEach((r) => { why[reason(r.why)] = (why[reason(r.why)] || 0) + 1; });
    const text = Object.entries(why).sort((a, b) => b[1] - a[1]).map(([name, n]) => `${name} – ${n}`).join(', ');
    if (text) console.log(`       відхилено: ${text}`);
  }

  const now = s.sources[0].checked;
  const over = (e) => e.closed || (e.end || (e.undated || e.openEnded || e.since ? '9' : `${e.start.slice(0, 10)}T23:59`)) < now;
  const done = s.events.filter(over).length;
  const later = s.events.filter((e) => !over(e) && e.start > now).length;
  console.log(`\nАКЦІЇ (${s.events.length}): тривають ${s.events.length - done - later}, заплановано ${later}, завершено ${done}`);
  for (const e of s.events) {
    const when = e.undated ? `без дати, оголошено ${e.published}` : `${e.start}${e.timeTBA ? ' (час невідомий)' : ''}${e.end ? ` – ${e.approx ? 'приблизно ' : ''}${e.end}` : e.openEnded ? ' – строк не вказано' : ''}`;
    console.log(`\n${over(e) ? '[завершено] ' : ''}${e.title}\n  ${when}, ${e.category}\n  ${e.venue || 'місце не знайдено'}, ${e.price || 'умови не знайдено'}${e.raised === undefined ? '' : `, зібрано ${e.raised}${e.goal ? ` з ${e.goal}` : ''}`}\n  ${e.sources.map((x) => readable(x.url)).join('\n  ')}`);
  }

  // Лише ті, де є благодійні слова або сторінку читали повністю: за ними видно, чи не відкинуто зайвого
  const doubtful = rejected.filter(({ item, why }) => !CLEAR.test(why) && (item.must || item.aid || isInvite(item.title) || charityScore(item.title, item.lead) > 0));
  console.log(`\nСХОЖІ НА АКЦІЇ, АЛЕ ВІДХИЛЕНІ (${doubtful.length})`);
  for (const { source, item, why } of doubtful) console.log(`  ${source.name}: ${item.title.slice(0, 120)}\n      → ${why}`);

  console.log('\nЗАПИСИ З КОЖНОГО САЙТУ (вибірка, до відбору)');
  for (const x of s.sources) {
    console.log(`\n${x.name}`);
    const list = items[x.id] || [];
    sample(list, 10).forEach((r) => console.log(`  ${dateOf(r)}  ${r.title.slice(0, 110)}`));
    if (!list.length) (pages[x.id] || []).slice(0, 2).forEach((p) => console.log(`  посилання на ${readable(p.url)} (${p.body.length} символів):\n    ${linksOf(p.body).join('\n    ') || 'немає'}`));
  }

  // Для каналів ще й скільки дописів розпізнано: нуль на всіх запитах означає, що змінилася розмітка
  const channels = Object.values(pages).flat().filter((p) => p.url.startsWith('https://t.me/'));
  const read = new Map(channels.map((p) => [p.url, posts(p.body).length]));
  console.log('\nЗАПИТИ');
  for (const r of requests) {
    const note = !r.ok ? `  → ${r.error}` : read.has(r.url) ? `  → дописів: ${read.get(r.url)}` : '';
    console.log(`${r.ok ? 'так' : 'НІ '} ${String(r.ms).padStart(6)} мс  ${readable(r.url)}${note}`);
  }
  if (channels.length && ![...read.values()].some(Boolean)) {
    const { body } = channels[0];
    console.log(`\nСТОРІНКА КАНАЛУ, НА ЯКІЙ НЕ РОЗПІЗНАНО ЖОДНОГО ДОПИСУ\n${body.slice(Math.max(0, body.search(/<main|message/)), 3000)}`);
  }
  process.exit(0);
});
