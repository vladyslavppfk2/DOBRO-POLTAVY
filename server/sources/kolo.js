/*
 * Kolo.news: новини за кожен день — kolo.news/news/РРРР/ММ/ДД, адреса новини — /category/рубрика/номер.
 * Рубрики «Афіша» й «Допомога» читаємо повністю, в інших шукаємо благодійні слова в заголовку, «Бізнес» (реклама) пропускаємо.
 *
 * Сайт відповідає повільно, а архів минулих днів уже не змінюється, тому пам’ятаємо його й між запусками.
 * За один збір завантажуємо не більше десяти нових днів: з кожним оновленням архів стає глибшим.
 */
const { cards } = require('../html');
const T = require('../time');
const { allOf, unique } = require('./common');

const HOME = 'https://kolo.news';
const ITEM = /^\/category\/(?!biznes\/)([a-z0-9-]+)\/\d+$/;
const READ_ALL = new Set(['afisha', 'dopomoga']);
const DEPTH = 45;  // днів углиб
const BATCH = 10;  // нових днів за один збір

module.exports = {
  id: 'kolo',
  name: 'Kolo.news',
  url: `${HOME}/category/afisha`,
  what: 'афіша, рубрика «Допомога» та інші новини',
  feed: true,
  async collect({ page, today, remember }) {
    const load = async (day) => cards(await page(`${HOME}/news/${day.replace(/-/g, '/')}`), HOME, ITEM).map((c) => {
      const [, topic] = ITEM.exec(new URL(c.url).pathname);
      return { title: c.title, url: c.url, published: `${day}T12:00`, must: READ_ALL.has(topic), aid: topic === 'dopomoga' };
    });
    const key = (day) => `kolo ${day}`;
    // Спершу сьогоднішня сторінка: якщо сайт недоступний, про це треба сказати, хоч архів і є в кеші
    const latest = await load(today);
    const days = Array.from({ length: DEPTH }, (_, i) => T.addDays(today, -i - 2));
    const fresh = days.filter((day) => !remember.has(key(day))).slice(0, BATCH - 2);
    const archive = days.filter((day) => remember.has(key(day)) || fresh.includes(day));
    const earlier = await allOf([
      load(T.addDays(today, -1)), // учорашній день ще міг доповнитися
      ...archive.map((day) => remember(key(day), 60 * 864e5, () => load(day)))
    ]);
    return unique([...latest, ...earlier]);
  }
};
