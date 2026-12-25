/*
 * «Куди Полтава» — WordPress: стрічка RSS сайту, стрічка рубрики «Благодійність» і стрічка пошуку за словом.
 * Номер рубрики беремо зі списку категорій на головній: <option value="118">благодійність (25)</option>
 */
const cheerio = require('cheerio');
const { clean } = require('../text');
const { allOf, unique, readFeed } = require('./common');

const HOME = 'https://kuda.poltava.ua/';
const words = encodeURIComponent('благодійн');

async function charity(page) {
  const $ = cheerio.load(await page(HOME, { ttl: 864e5 }));
  const option = $('option').toArray().find((o) => /^благодійн/i.test(clean($(o).text())));
  const id = option && $(option).attr('value');
  return readFeed(page, `${HOME}?${/^\d+$/.test(id) ? `cat=${id}` : `category_name=${encodeURIComponent('благодійність')}`}&feed=rss2`, true);
}

module.exports = {
  id: 'kuda',
  name: 'Куди Полтава',
  url: HOME,
  what: 'афіша й рубрика «Благодійність»',
  feed: true,
  collect: async ({ page }) => unique(await allOf([
    readFeed(page, `${HOME}feed/`),
    charity(page),
    readFeed(page, `${HOME}?s=${words}&feed=rss2&orderby=date&order=desc`, true)
  ]))
};
