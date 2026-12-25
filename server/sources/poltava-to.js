/*
 * Інтернет-видання «Полтавщина»: RSS афіші й новин, рубрики, теги та телеграм-канал.
 * У стрічці новин лише останні два дні, зате сторінка тегу «благодійність» показує такі новини за два місяці.
 */
const { cards } = require('../html');
const { channel } = require('../telegram');
const { allOf, unique, stampOf, leadOf, readFeed } = require('./common');

const HOME = 'https://poltava.to';
const CHARITY = '/tag/246/';            // «благодійність»: кожну новину читаємо повністю
const LISTS = [
  CHARITY,
  '/tag/229/',                          // «тварини»
  '/tag/1278/',                         // «Допомога армії»
  '/news/society/',
  '/news/culture-and-education/'
];

async function list({ page, today }, path) {
  return cards(await page(HOME + path), HOME, /^\/(?:news|project)\/\d+\/?$/).map((c) => {
    const lead = leadOf(c);
    // Внизу кожної сторінки є ще загальна стрічка новин: там лише час і заголовок, без вступу
    return { title: c.title, url: c.url, lead, published: stampOf(c, today), must: path === CHARITY && Boolean(lead) };
  });
}

module.exports = {
  id: 'poltava-to',
  name: 'Полтавщина',
  url: HOME + CHARITY,
  what: 'афіша, новини, тег «благодійність», телеграм-канал',
  feed: true,
  collect: async (ctx) => unique(await allOf([
    readFeed(ctx.page, `${HOME}/rss/project-afisha.xml`, true),
    readFeed(ctx.page, `${HOME}/rss/news.xml`),
    ...LISTS.map((path) => list(ctx, path)),
    channel(ctx, 'poltava_to', { site: /^https:\/\/poltava\.to\/(?:news|project)\/\d+\/?$/, read: true })
  ]))
};
