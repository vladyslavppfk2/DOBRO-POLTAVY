/*
 * Розбір HTML і RSS.
 *
 * Парсер не прив’язаний до назв CSS-класів: вони змінюються з кожним оновленням дизайну.
 *  — у списках шукаємо посилання за шаблоном адреси (наприклад, /ua/news/…) і піднімаємося
 *    до найбільшого блоку, де немає посилань на інші записи: це і є картка;
 *  — у статтях обираємо блок, у якому зібрано найбільше тексту абзаців.
 */
const cheerio = require('cheerio');
const { clean, webUrl, isJar } = require('./text');
const { kyiv } = require('./time');
const { findDates } = require('./dates');

const SILENT = new Set(['script', 'style', 'noscript', 'svg', 'template', 'iframe', 'button', 'select']);
const BLOCK = new Set(['p', 'div', 'li', 'ul', 'ol', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'tr', 'table', 'section',
  'article', 'blockquote', 'figure', 'figcaption', 'header', 'footer', 'main', 'aside', 'dd', 'dt', 'dl', 'form', 'nav']);

/* ---------- Текст ---------- */
// Кожен текстовий вузол окремо: у картках дата, назва й ціна стоять у різних елементах
function pieces(node, out = []) {
  if (node.type === 'text') {
    const t = clean(node.data);
    if (t) out.push(t);
  } else if (node.children && !SILENT.has(node.name)) {
    node.children.forEach((c) => pieces(c, out));
  }
  return out;
}
// Абзаци: рядок обривається лише на блокових елементах і <br>
function paragraphs(node) {
  let out = '';
  (function walk(n) {
    if (n.type === 'text') out += n.data.replace(/\s+/g, ' ');
    else if (n.name === 'br') out += '\n';
    else if (n.children && !SILENT.has(n.name)) {
      const block = BLOCK.has(n.name);
      if (block) out += '\n';
      n.children.forEach(walk);
      if (block) out += '\n';
    }
  })(node);
  return clean(out).split('\n').map((l) => l.trim()).filter(Boolean);
}

/* ---------- Списки ---------- */
// Службові написи: «Купити квитки», «Вчора, 18:00», «0». Перша літера в «Cьогодні» на деяких сайтах латинська
const NOISE = /^(?:(?:купити|квитки|залишилось|детальніше|докладніше|читати|більше|далі|поділитися)(?:\s+\p{L}+){0,2}|(?:[сc]ьогодні|вчора|завтра)?[\d\s:.,/–-]*|\d{1,2}\s+\p{L}+(?:,?\s+\d{4})?(?:\s*року)?(?:,?\s*\d{1,2}:\d{2})?|топ|new)$/iu;
// Скрипти, стилі й векторні значки викидаємо ще до розбору: тексту там немає, а процесор вони займають.
// Коментарі пропускаємо цілими, щоб тег усередині коментаря не потягнув за собою решту сторінки
const HEAVY = /<!--[\s\S]*?-->|<(script|style|svg|noscript|iframe|template)(?=[\s>])[^>]*(?<!\/)>[\s\S]*?<\/\1\s*>/gi;
const load = (html) => cheerio.load(html.replace(HEAVY, (found, tag) => (tag ? '' : found)));
const HEADING = 'h1,h2,h3,h4,h5,h6';
const STOP = new Set(['body', 'main', 'html']);
const hostOf = (url) => new URL(url).host.replace(/^www\./, '');

// [{ url, title, pieces }] — по одному запису на кожну адресу, що відповідає шаблону
function cards(html, base, pattern) {
  const $ = load(html);
  const links = new Map();  // посилання → адреса запису
  const inside = new Map(); // блок → адреси записів, на які він посилається
  $('a[href]').each((_, a) => {
    const url = webUrl($(a).attr('href'), base);
    if (!url || hostOf(url) !== hostOf(base) || !pattern.test(new URL(url).pathname)) return;
    links.set(a, url);
    for (let up = a; up; up = up.parent) inside.set(up, (inside.get(up) || new Set()).add(url));
  });
  const within = (el, box) => { for (let up = el; up; up = up.parent) if (up === box) return true; return false; };

  const best = new Map();
  for (const [a, url] of links) {
    let box = a;
    for (let up = a.parent, i = 0; up && up.type === 'tag' && !STOP.has(up.name) && i < 8; up = up.parent, i++) {
      if (inside.get(up).size > 1 || $(up).text().length > 1500) break; // у блоці вже є інші записи
      box = up;
    }
    const same = [...links].filter(([x, u]) => u === url && x !== box && within(x, box)).map(([x]) => x);
    const title = titleOf($, same.length ? same : [a], box);
    const text = pieces(box);
    const known = best.get(url);
    if (title && (!known || text.length > known.pieces.length)) best.set(url, { url, title, pieces: text });
  }
  return [...best.values()];
}
// Деякі сайти обрізають назву в заголовку («Полтавці збирають кошти на…»), а повну дають в іншому посиланні,
// у підказці до нього (title) чи в підписі до фото
const CUT = /(?:\.{3}|…)$/;
function titleOf($, links, box) {
  const title = shortTitle($, links, box);
  if (!CUT.test(title)) return title;
  const start = title.replace(CUT, '').trim().slice(0, 15);
  const hints = links.flatMap((a) => [$(a).text(), $(a).attr('title'), $(a).attr('aria-label')])
    .concat($(box).find('img').toArray().map((img) => $(img).attr('alt'))).map(clean);
  return hints.find((x) => x.startsWith(start) && x.length > title.length - 3 && !CUT.test(x)) || title;
}
function shortTitle($, links, box) {
  for (const a of links) {
    const h = $(a).find(HEADING).first();
    if (h.length && clean(h.text())) return clean(h.text());
    const outer = $(a).closest(HEADING);
    if (outer.length && clean(outer.text())) return clean(outer.text());
  }
  // Без заголовка: текст, що повторює підпис до фото, інакше — перший досить довгий. «Полтава, Палац дозвілля» — це місце
  const texts = links.flatMap((a) => pieces(a)).filter((x) => x.length > 2 && !NOISE.test(x) && !/^Полтава,\s/.test(x));
  const alts = links.flatMap((a) => $(a).find('img').toArray().map((img) => clean($(img).attr('alt'))));
  if (texts.length) return texts.find((x) => alts.includes(x)) || texts.find((x) => x.length >= 12) || texts[0];
  const h = $(box).find(HEADING).first();
  return clean(h.text()) || clean($(links[0]).attr('title'));
}

/* ---------- Стаття ---------- */
const ASIDE = /^(?:(?:читайте|читати|фото|відео|автор|автори|джерело|теги|тег|коментарі|нагадаємо|раніше ми|більше новин)(?!\p{L})|поділитис|підпис(?:уйтес|атис)|слідкуйте|#)/iu;
// Короткий рядок із повною датою, як-от «21 грудня 2026, 16:00 0» чи «Анна Коваль21 грудня 2026, 16:00» (ім’я автора
// стоїть упритул), — це час публікації. На сторінці він може повторюватися, зокрема біля коментарів
const STAMP = /\d{1,2}(?:\.\d{2}\.|\s+\p{L}+,?\s+)\d{4}(?!\d)/u;

// now — «2026-12-23T12:00»: дата публікації не може бути в майбутньому
function article(html, now = '9999-12-31T00:00') {
  const $ = load(html);
  const meta = (name) => clean($(`meta[property="${name}"], meta[name="${name}"]`).first().attr('content'));
  const title = clean($('h1').first().text()) || meta('og:title') || clean($('title').text());
  const time = meta('article:published_time') || $('time[datetime]').first().attr('datetime');
  let published = time && !Number.isNaN(Date.parse(time)) ? kyiv(new Date(time)) : null;
  $('nav,header,footer,aside,form').remove();

  // Абзаци голосують за батьківський блок: у кого тексту найбільше, той і стаття
  const votes = new Map();
  const vote = (el, n) => { if (el && el.type === 'tag') votes.set(el, (votes.get(el) || 0) + n); };
  $('p,li,h2,h3,div,td').each((_, el) => {
    const own = el.name === 'p' ? $(el).text() : el.children.filter((c) => c.type === 'text').map((c) => c.data).join(' ');
    const n = clean(own).length;
    if (n < 25) return;
    if (el.name === 'div' || el.name === 'td') vote(el, n);
    vote(el.parent, n);
    if (el.parent) vote(el.parent.parent, n / 2);
  });
  const [box] = [...votes].sort((a, b) => b[1] - a[1])[0] || [$('body')[0]];
  let lines = box ? paragraphs(box).filter((l) => l !== title && !ASIDE.test(l)) : [];
  lines = lines.filter((line) => {
    const from = line.length < 60 ? line.search(STAMP) : -1;
    const day = from >= 0 && findDates(line.slice(from), now)[0];
    if (!day || day.kind !== 'day') return true;
    const stamp = `${day.start}T${day.time || '00:00'}`;
    if (stamp > now) return true; // майбутня дата окремим рядком — це вже дата події
    published = published || (day.time ? stamp : `${day.start}T12:00`);
    return false;
  });
  const text = lines.join('\n') || meta('og:description') || meta('description');
  const links = box ? $(box).find('a[href]').toArray().map((a) => webUrl($(a).attr('href'))).filter(Boolean) : [];
  return { title, published, text: clean(text).slice(0, 8000), jars: links.filter(isJar) };
}

/* ---------- RSS і Atom ---------- */
// WordPress дописує в кінець «The post … appeared first on …»
const APPENDED = /^(?:the post |запис .{3,200}(?:спершу|спочатку|вперше) )/iu;
const stripTags = (html) => paragraphs(cheerio.load(html || '', null, false).root()[0]).filter((l) => !ASIDE.test(l) && !APPENDED.test(l)).join('\n');

function feed(xml) {
  const $ = cheerio.load(xml, { xml: { decodeEntities: true } });
  return $('item, entry').toArray().map((el) => {
    const field = (name) => $(el).children(name.replace(':', '\\:')).first();
    const link = clean(field('link').text()) || field('link').attr('href') || clean(field('guid').text());
    const date = clean(field('pubDate').text() || field('published').text() || field('updated').text() || field('dc:date').text());
    const full = stripTags(field('content:encoded').text() || field('content').text());
    const lead = stripTags(field('description').text() || field('summary').text());
    return {
      title: clean(stripTags(field('title').text())),
      url: webUrl(link),
      published: date && !Number.isNaN(Date.parse(date)) ? kyiv(new Date(date)) : null,
      lead,
      text: full.length > lead.length ? full : lead,
      topics: $(el).children('category').toArray().map((c) => clean($(c).text()).toLowerCase())
    };
  }).filter((x) => x.title && x.url);
}

module.exports = { CUT, load, cards, article, feed, pieces, paragraphs, stripTags };
