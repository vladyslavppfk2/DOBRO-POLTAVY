/*
 * «Полтавська хвиля»: головна сторінка й рубрики «Соціум», «Культура», «ШоДе?» (куди піти).
 * Картка — заголовок, вступ і дата «23 грудня 2026, 15:21», адреса новини — одразу після домену.
 */
const { cards } = require('../html');
const { allOf, unique, stampOf, leadOf } = require('./common');

const HOME = 'https://poltavawave.com.ua';
const LISTS = ['/', '/tag/sotsium/', '/tag/kultura/', '/tag/shode/'];

module.exports = {
  id: 'khvylia',
  name: 'Полтавська хвиля',
  url: `${HOME}/`,
  what: 'новини, культура, «ШоДе?»',
  feed: true,
  collect: async ({ page, today }) => unique(await allOf(LISTS.map(async (list) => (
    cards(await page(`${HOME}${list}`), HOME, /^\/[a-z0-9-]{12,}\/?$/)
      .map((c) => ({ title: c.title, url: c.url, lead: leadOf(c), published: stampOf(c, today) }))
  ))))
};
