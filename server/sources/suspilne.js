/*
 * Суспільне Полтава. Сайт закритий для програм (відповідь 403), тому читаємо відкритий телеграм-канал редакції:
 * у дописі є заголовок, кілька речень і посилання на новину.
 */
const { channel } = require('../telegram');

module.exports = {
  id: 'suspilne',
  name: 'Суспільне Полтава',
  url: 'https://t.me/s/suspilnepoltava',
  what: 'новини з телеграм-каналу',
  feed: true,
  collect: (ctx) => channel(ctx, 'suspilnepoltava', { site: /^https:\/\/suspilne\.media\/(?:poltava\/)?\d+-[^/]+/ })
};
