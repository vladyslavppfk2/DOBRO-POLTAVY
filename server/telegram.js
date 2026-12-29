/*
 * Відкриті телеграм-канали. t.me/s/<канал> — звичайна веб-сторінка з дописами, для неї не потрібні ні вхід, ні ключ.
 * Параметр ?q= шукає по всьому каналу: один запит дає двадцять останніх дописів зі словом «збір» за кілька місяців.
 */
const { load, paragraphs } = require('./html');
const { clean, webUrl, isJar } = require('./text');
const { kyiv } = require('./time');
const F = require('./facts');

const WORDS = ['благодійний', 'збір', 'збирають', 'донат', 'розіграш']; // Телеграм шукає слово в усіх відмінках

/* ---------- Дописи зі сторінки ---------- */
const EMOJI = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\u200d\ufe0e\ufe0f\u20e3]/gu;
const tidy = (line) => clean(line.replace(EMOJI, ' ')).replace(/^[\s•▪|*–-]+/, '').replace(/\s+([,.!?:;])/g, '$1').trim();

// [{ url, published, lines, links }]
function posts(html) {
  const $ = load(html);
  return $('[data-post]').toArray().map((el) => {
    // Без цитати, на яку відповідають. dir=auto — запасна ознака, якщо класи зміняться
    const own = (selector) => $(el).find(selector).filter((_, x) => !$(x).closest('.tgme_widget_message_reply').length).last();
    const box = own('.tgme_widget_message_text').length ? own('.tgme_widget_message_text') : own('div[dir=auto]');
    const time = $(el).find('time[datetime]').last().attr('datetime');
    if (!box.length || !time) return null; // фото без підпису
    return {
      url: `https://t.me/${$(el).attr('data-post')}`,
      published: kyiv(new Date(time)),
      lines: paragraphs(box[0]).map(tidy).filter((l) => /[\p{L}\d]/u.test(l)),
      links: $(el).find('a[href]').toArray().map((a) => webUrl($(a).attr('href'))).filter(Boolean)
    };
  }).filter((p) => p && p.lines.length);
}

/* ---------- Заголовок допису ---------- */
// Крапка в «вул.», «тис.» чи всередині «Полтава в дєлє. 3.0» — не кінець речення
const SENTENCE = /(?<=[.!?…])(?<!(?<!\p{L})(?:вул|просп|пров|бул|пл|буд|кв|ім|м|с|смт|обл|р|рр|тис|млн|млрд|грн|гр|св|о|т|д|п)\.)\s+(?=[\p{Lu}«"“\d])(?![^«]*»)/u;
const sentences = (lines) => lines.flatMap((l) => l.split(SENTENCE)).map((s) => s.trim()).filter(Boolean);

const TERMS = /^(?:вхід|вартість|участь|ціна|внесок|донат\s+від|\d)/iu; // умови участі — не назва
const HOST = /^(?:тож |тому )?(?:запрошуємо|чекаємо|приходьте|влаштовуємо|проводимо)(?!\p{L})/iu; // «Запрошуємо на тренінг…» після довгого вступу
const SHARED = /(?<!\p{L})ділимо(?:ся|сь)\s+(?:\p{L}+\s+){0,2}збором/iu;
const GOAL = /^(?:\d{2,3} ?\d{3}|\d+(?:[.,]\d+)?\s*(?:тис\p{L}*\.?|млн))\s*(?:грн|гривень|₴)\s+(?:на|для)\s+\p{L}/iu;
// Зазвичай це перше речення. Якщо воно ні про що («Друзі, маємо новину!»), беремо друге чи третє, де сказано про збір.
// Далі в дописі трапляються вже інші заклики, тому там шукаємо лише запрошення
function headline(lines) {
  const list = sentences(lines).slice(0, 8).filter((s, i) => i < 3 || HOST.test(s));
  const value = (s, i) => F.charityScore(s) + (F.isInvite(s) || F.isAppeal(s) || F.isEvent(s) ? 1.5 : 0) + (HOST.test(s) ? 2.5 : 0) - i * 0.7 - (s.length < 25 ? 3 : 0) - (s.length > 170 ? 1.5 : 0) - (TERMS.test(s) ? 4 : 0);
  // «Ділимося збором друзів» ні про що не каже, а поруч є рядок «250 000 грн на автівку для взводу»
  const goal = lines.some((l) => SHARED.test(l)) && sentences(lines).slice(0, 6).find((s) => GOAL.test(s));
  if (goal) return `Збір: ${trimEnd(goal)}`;
  const [first = ''] = list;
  if (first.length >= 25 && value(first, 0) >= 1.5) return trimEnd(first);
  const best = list.map((s, i) => [value(s, i), s]).sort((a, b) => b[0] - a[0])[0];
  return trimEnd(best && best[0] >= 1.5 ? best[1] : first);
}
const trimEnd = (s) => s.replace(/[\s.:;,!–]+$/, '');

// Підсумок дня: перелік багатьох новин, а не одна акція
const DIGEST = /^(?:головн\p{L}+\s+(?:події|новини|за)|дайджест|підсумки|топ|афіша|куди\s+(?:піти|сходити)|анонси)/iu;

/* ---------- Розіграш під номером ---------- */
// «Лот №390 благодійного розіграшу «Полтава в дєлє. 3.0» Набір для різдвяної зірки…» → { lot: 390, title: 'Розіграш за донат: набір…' }
const LOT = /лот\s*№\s*(\d+)[^«\n]*(?:«[^»\n]*»)?[\s.:,!–-]*/iu;
const OVER = /заверш|перемож|вітаємо|знайш\p{L}+\s+(?:сво|влас)/iu;
function lotOf(lines) {
  const text = lines.join('\n');
  const m = LOT.exec(text);
  if (!m || m.index > 160 || !F.isRaffle(text) || OVER.test(sentences(lines)[0])) return null;
  const rest = text.slice(m.index + m[0].length).split('\n').map((l) => l.trim()).filter((l) => /\p{L}{3}/u.test(l));
  const [first = '', ...more] = sentences(rest);
  // «Guinness до чаю?» — лише зачин, сам приз названо в наступному реченні
  const teaser = /[?…]$/.test(first) || first.length < 20;
  const prize = teaser && more[0] && more[0].length < 130 ? `${first} ${more.shift()}` : first;
  const name = trimEnd(prize).replace(/^розігруємо\s+/iu, '').replace(/^[А-ЯІЇЄҐ](?=[а-яіїєґ])/u, (c) => c.toLowerCase());
  return { lot: Number(m[1]), title: `Розіграш за донат: ${name || `лот №${m[1]}`}`, about: more.join(' ') };
}

/* ---------- Канал ---------- */
// site — адреси новин на сайті видання: тоді посилання ведуть туди, а не на допис.
// read — чи відкривати ту новину: там більше подробиць, ніж у дописі
async function channel({ page }, name, { words = WORDS, site = null, read = false } = {}) {
  const pages = await Promise.allSettled(words.map((w) => page(`https://t.me/s/${name}?q=${encodeURIComponent(w)}`)));
  const good = pages.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  if (!good.length) throw pages[0].reason;
  const byUrl = new Map(good.flatMap(posts).map((p) => [p.url, p]));
  return [...byUrl.values()].flatMap((post) => {
    const links = site ? [...new Set(post.links.map((url) => url.split('?')[0]).filter((url) => site.test(url)))] : [];
    if (links.length > 2 || DIGEST.test(post.lines[0])) return [];
    const [link] = links;
    const text = post.lines.join('\n');
    const jars = post.links.filter(isJar);
    const lot = lotOf(post.lines);
    if (lot) return [{ ...lot, published: post.published, url: post.url, text, online: true }];
    // Допис із посиланням на новину видання починається з її заголовка
    const [first] = sentences(post.lines);
    const item = { title: link && first.length >= 25 ? trimEnd(first) : headline(post.lines), published: post.published, jars };
    return [link && read ? { ...item, url: link, lead: text, retitle: true } : { ...item, url: link || post.url, text }];
  });
}

module.exports = { WORDS, channel, posts, headline, lotOf };
