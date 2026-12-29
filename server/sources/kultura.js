/*
 * Портал Департаменту культури та молоді Полтавської міської ради.
 * Афіша: картки з назвою, датою («26 грудня, 2026» і «14:00») і посиланням /events/…, від найпізніших до минулих.
 * Чи захід благодійний, зазвичай видно лише з опису, тому відкриваємо сторінку кожної майбутньої події.
 */
const { cards } = require('../html');
const { allOf, unique, datesOf, stampOf, leadOf } = require('./common');

const HOME = 'https://kultura-poltava.gov.ua';
const MAX_PAGES = 4;

async function events({ page, today }) {
  const out = [];
  for (let p = 1; p <= MAX_PAGES; p++) {
    let html;
    try {
      html = await page(`${HOME}/events${p > 1 ? `?page=${p}` : ''}`);
    } catch (err) {
      if (p === 1) throw err;
      break; // першу сторінку вже маємо
    }
    const list = cards(html, HOME, /^\/events\/[^/]+$/)
      .map((c) => ({ ...c, when: datesOf(c, today)[0] }))
      .filter((c) => c.when);
    out.push(...list.map((c) => ({ title: c.title, url: c.url, lead: leadOf(c), when: c.when, must: true })));
    if (!list.length || list.every((c) => (c.when.end || c.when.start) < today)) break; // далі лише минулі події
  }
  return out;
}

async function news({ page, today }) {
  const list = cards(await page(`${HOME}/news`), HOME, /^\/(?:news|novyny)\/[^/]+$/);
  return list.map((c) => ({ title: c.title, url: c.url, lead: leadOf(c), published: stampOf(c, today) }));
}

module.exports = {
  id: 'kultura',
  name: 'Департамент культури та молоді',
  url: `${HOME}/events`,
  what: 'афіша міських заходів і новини',
  city: true, // сайт лише про Полтаву
  collect: async (ctx) => unique(await allOf([events(ctx), news(ctx)]))
};
