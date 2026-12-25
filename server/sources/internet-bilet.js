/*
 * Internet-Bilet: усі події Полтави на одній сторінці. У картці — місто, зал, ціна, назва та дата
 * («23 грудня, 18:00» або «від 23 грудня, 14:00 до 10 січня, 11:00»). Благодійні впізнаємо за назвою.
 */
const { cards } = require('../html');
const { findDates } = require('../dates');

const HOME = 'https://poltava.internet-bilet.ua/';
const PRICE = /(від\s+)?(\d[\d\s]*)\s*грн/i;

module.exports = {
  id: 'internet-bilet',
  name: 'Internet-Bilet',
  url: HOME,
  what: 'квиткова афіша Полтави',
  city: true,
  titleOnly: true,
  async collect({ page, today }) {
    return cards(await page(HOME), HOME, /^\/uk\/(?:events\/\d+\/[^/]+|[^/]+)$/)
      .map((c) => {
        const city = c.pieces.indexOf('Полтава');
        const money = PRICE.exec(c.pieces.join(' '));
        return {
          title: c.title,
          url: c.url,
          when: c.pieces.filter((p) => p !== c.title).flatMap((p) => findDates(p, today))[0],
          venue: city >= 0 ? c.pieces[city + 1] : '',
          price: money ? `${money[1] ? 'Від ' : ''}${money[2].trim()}\u00a0₴` : ''
        };
      })
      .filter((x) => x.when); // службові сторінки (доставка, оферта) дати не мають
  }
};
