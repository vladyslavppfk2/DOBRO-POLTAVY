/*
 * Інтернет-видання «Полтавщина»: RSS афіші й новин, рубрики, теги, блоги та телеграм-канал.
 * У стрічці новин лише останні два дні, зате сторінка тегу «благодійність» показує такі новини за два місяці.
 */
const { cards } = require('../html');
const { channel } = require('../telegram');
const { isReport } = require('../facts');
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

// Блоги: запрошення на благодійні заходи й збір подарунків часто є лише там. Решта дописів — здебільшого звіти, їх не беремо.
// У стрічці всіх блогів лише останній день, тому гортаємо й старіші сторінки (вони майже не змінюються, вистачить кількох разів на добу)
const BLOGS = 'https://blog.poltava.to';
const OLDER = ['/?p=2', '/?p=3', '/?p=4', '/?p=5', '/?p=6', '/?p=7', '/?p=8', '/udar/?p=2', '/udar/?p=3'];
async function blogs({ page, today, remember }) {
  const older = (path) => remember(`blog ${path}`, 6 * 36e5, async () => cards(await page(BLOGS + path), BLOGS, /^\/[a-z0-9-]+\/\d+\/?$/)
    .map((c) => ({ title: c.title, url: c.url, lead: leadOf(c), published: stampOf(c, today) })));
  // Спершу свіжі дописи: якщо сайт недоступний, про це треба сказати, хоч старіші сторінки й є в кеші
  const fresh = await allOf([
    readFeed(page, `${BLOGS}/rss/udar.xml`), // волонтерський штаб, найактивніший блог: десять днів
    readFeed(page, `${BLOGS}/rss/blogs.xml`) // усі блоги: останній день
  ]);
  const posts = [...fresh, ...await allOf(OLDER.map(older)).catch(() => [])];
  return posts.map((x) => ({ ...x, dated: true, ...(isReport(x.title) && { skip: 'звіт про минуле' }) }));
}

module.exports = {
  id: 'poltava-to',
  name: 'Полтавщина',
  url: HOME + CHARITY,
  what: 'афіша, новини, тег «благодійність», блоги, телеграм-канал',
  feed: true,
  collect: async (ctx) => unique(await allOf([
    readFeed(ctx.page, `${HOME}/rss/project-afisha.xml`, true),
    readFeed(ctx.page, `${HOME}/rss/news.xml`),
    ...LISTS.map((path) => list(ctx, path)),
    blogs(ctx),
    channel(ctx, 'poltava_to', { site: /^https:\/\/poltava\.to\/(?:news|project)\/\d+\/?$/, read: true })
  ]))
};
