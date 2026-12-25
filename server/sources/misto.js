/*
 * 0532.ua — сайт міста Полтави. Новини читаємо з його телеграм-каналу: допис містить заголовок, вступ і посилання на сайт.
 */
const { channel } = require('../telegram');

module.exports = {
  id: 'misto',
  name: '0532.ua',
  url: 'https://t.me/s/polltava0532ua',
  what: 'сайт міста: новини з телеграм-каналу',
  feed: true,
  collect: (ctx) => channel(ctx, 'polltava0532ua', { site: /^https?:\/\/(?:www\.)?0532\.ua\/news\/\d+\/[^/]+/ })
};
