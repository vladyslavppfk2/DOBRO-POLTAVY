/*
 * 0532.ua — сайт міста Полтави. Новини читаємо з його телеграм-каналу: допис містить заголовок, вступ і посилання на сайт.
 */
const { WORDS, channel } = require('../telegram');

module.exports = {
  id: 'misto',
  name: '0532.ua',
  url: 'https://t.me/s/polltava0532ua',
  what: 'сайт міста: новини з телеграм-каналу',
  feed: true,
  // «Допомогти Данилу з придбанням протеза: …» — у таких дописах слова «збір» може й не бути
  collect: (ctx) => channel(ctx, 'polltava0532ua', { words: [...WORDS, 'допомогти'], site: /^https?:\/\/(?:www\.)?0532\.ua\/news\/\d+\/[^/]+/ })
};
