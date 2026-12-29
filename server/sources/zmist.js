/*
 * ЗМІСТ:
 *  — «Збори» (/crowdfundings/): картка має статус «Триває Збір» або «Реалізовано», зібрану суму, відсоток і дату,
 *    а на сторінці відкритого збору є ще мета, скільки часу лишилося й чи приймають зараз донати;
 *  — рубрика «Допомога»: збори для постраждалих і хворих за останні два місяці;
 *  — «Афіша»: тренінги, лекції й концерти, про які пишуть приблизно за десять днів;
 *  — останні новини (/news/latest/): близько 75 заголовків за п’ять днів;
 *  — телеграм-канал редакції: пошук у ньому знаходить давніші новини про збори, посилання ведуть на сайт.
 */
const cheerio = require('cheerio');
const { CUT, cards, article, stripTags } = require('../html');
const { WORDS, channel } = require('../telegram');
const { clean, snippet } = require('../text');
const { findDates } = require('../dates');
const { summary } = require('../facts');
const T = require('../time');
const { allOf, unique, stampOf, leadOf } = require('./common');

const HOME = 'https://zmist.pl.ua';
const RAISED = /(\d[\d\s]*(?:[.,]\d+)?)\s*грн\s*зібрано/iu;
const PERCENT = /(\d+(?:[.,]\d+)?)\s*%/;
const number = (m) => (m ? Number(m[1].replace(/\s/g, '').replace(',', '.')) : 0);
// «Авто для військових» → «Збір: авто для військових»; назви латиницею й абревіатури не чіпаємо
const named = (title) => `Збір: ${title.replace(/^[А-ЯІЇЄҐ](?=[а-яіїєґ])/u, (c) => c.toLowerCase())}`;

// Мета й строк є лише на сторінці збору: «Ціль 135 000грн», «Залишилося 7 днів» або просто «місяць»
const GOAL = /ціль\s*:?\s*(\d[\d\s]*)\s*грн/iu;
const LEFT = /залишил(?:ося|ось|ася)\s*:?\s*(?:ще\s+)?(?:(\d+)\s*)?(хвилин|годин|день|дні|днів|тиж|місяц|рік|рок)/iu;
const PAUSED = /донати\s+тимчасово\s+недоступні/iu;
const DAYS = { хвилин: 0, годин: 0, день: 1, дні: 1, днів: 1, тиж: 7, місяц: 30, рік: 365, рок: 365 };

function panel(html, today) {
  const $ = cheerio.load(html);
  $('script,style,noscript').remove();
  const text = clean($('body').text());
  const left = LEFT.exec(text);
  const unit = left && left[2].toLowerCase();
  const days = left && DAYS[unit] * Number(left[1] || 1);
  const goal = number(GOAL.exec(text));
  return {
    ...(goal && { goal }),
    // Тижні й місяці сайт округлює, тому день завершення тоді лише приблизний
    ...(left && { end: `${T.addDays(today, days)}T23:59`, ...(DAYS[unit] > 1 && { approx: true }) }),
    ...(PAUSED.test(text) && { paused: true })
  };
}

async function fundraiser(card, { page, today, remember }) {
  const text = card.pieces.join(' ');
  const open = /триває\s+збір/iu.test(text);
  const cut = CUT.test(card.title); // довгу назву в списку обрізано
  const fund = { open, raised: Math.round(number(RAISED.exec(text))), percent: number(PERCENT.exec(text)) };
  let { title } = card;
  try {
    if (open) {
      const html = await page(card.url);
      const post = article(html);
      if (cut) title = post.title || title;
      Object.assign(fund, panel(html, today), { summary: summary(title, post.text) });
    } else if (cut) {
      title = await remember(`zmist ${card.url}`, 365 * 864e5, async () => article(await page(card.url)).title) || title;
    }
  } catch { /* сторінка не відкрилася — вистачить і того, що є в списку */ }
  fund.summary = fund.summary || snippet(leadOf(card).replace(/\s*\[?(?:…|\.{3})\]?$/, '…')) || 'Подробиці — на сторінці збору.';
  return { title: named(title), url: card.url, published: stampOf(card, today), fund };
}
async function fundraisers(ctx) {
  const list = cards(await ctx.page(`${HOME}/crowdfundings/`), HOME, /^\/crowdfundings\/[^/]+\/?$/);
  return Promise.all(list.map((card) => fundraiser(card, ctx)));
}

// Переліки в рубриці й афіші сайт довантажує скриптом, тому беремо їх із WordPress REST API: одразу з датою й повним текстом
const API = `${HOME}/wp-json/wp/v2`;
const entry = (post) => {
  const [title, lead, text] = [post.title, post.excerpt, post.content].map((x) => stripTags(x?.rendered));
  return { title, url: post.link, published: post.date.slice(0, 16), text: `${lead}\n${text}`.trim() };
};
async function aid({ page }) {
  return JSON.parse(await page(`${API}/posts?categories=77&per_page=30`)).map((post) => ({ ...entry(post), aid: true })); // 77 — номер рубрики «Допомога»
}
async function events({ page }) {
  return JSON.parse(await page(`${API}/events?per_page=15`)).map((post) => {
    const item = entry(post);
    const { event_date: day, event_time: time } = post.acf || {}; // «20 Грудня», «10:00»
    const [when] = findDates(`${day || ''} ${time || ''}`, T.dayOf(item.published));
    return { ...item, ...(when && { when }) };
  });
}

// Довгі заголовки в переліку новин обрізано: «Полтавець збирає 50 тисяч гривень...». Про збір чи захід тоді видно з адреси
const SLUG = /zbir(?!n)|zbyra|donat|donor|blagodij|dopomo|pidtrym|likuvan|rozigr|aukczion|yarmar|konczert|zabig|trening|majster|volonter|zaprosh|doluch|potrebu/;
async function news({ page }) {
  return cards(await page(`${HOME}/news/latest/`), HOME, /^\/news\/(?!latest\/?$)[^/]+\/?$/).map((c) => ({
    title: c.title, url: c.url, lead: leadOf(c), // дату публікації дасть сторінка новини
    ...(CUT.test(c.title) && { retitle: true, must: SLUG.test(c.url) })
  }));
}

module.exports = {
  id: 'zmist',
  name: 'ЗМІСТ',
  url: `${HOME}/crowdfundings/`,
  what: 'збори із сумами, рубрика «Допомога», афіша, новини сайту й телеграм-каналу',
  feed: true,
  collect: async (ctx) => unique(await allOf([
    fundraisers(ctx),
    aid(ctx),
    events(ctx),
    channel(ctx, 'pl_zmist', { words: [...WORDS, 'допомогти'], site: /^https:\/\/zmist\.pl\.ua\/news\/(?:events\/)?[^/]+\/?$/, read: true }),
    news(ctx)
  ]))
};
