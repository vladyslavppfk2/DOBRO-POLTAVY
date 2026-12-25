/*
 * Новини Полтавської міської ради: картка-посилання /ua/news/… із заголовком, вступом і датою «22.12.2026, 22:58».
 * Відбираємо за словами «благодійний», «збір» тощо в заголовку та вступі.
 */
const { cards } = require('../html');
const { unique, stampOf, leadOf } = require('./common');

const HOME = 'https://rada-poltava.gov.ua';
const PAGES = 8; // по 10 новин на сторінці: близько десяти днів

module.exports = {
  id: 'rada',
  name: 'Полтавська міська рада',
  url: `${HOME}/ua/news`,
  what: 'офіційні новини міста',
  city: true,
  feed: true,
  async collect({ page, today }) {
    const all = [];
    for (let p = 1; p <= PAGES; p++) {
      let html;
      try {
        html = await page(`${HOME}/ua/news${p > 1 ? `?page=${p}` : ''}`);
      } catch (err) {
        if (p === 1) throw err;
        break;
      }
      const known = new Set(all.map((x) => x.url));
      const fresh = cards(html, HOME, /^\/ua\/news\/[^/]+$/).filter((c) => !known.has(c.url));
      if (!fresh.length) break; // сторінки повторюються — архів переглянуто
      all.push(...fresh);
    }
    return unique(all.map((c) => ({ title: c.title, url: c.url, lead: leadOf(c), published: stampOf(c, today) })));
  }
};
