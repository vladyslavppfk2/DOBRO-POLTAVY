/*
 * Сервер на зразках замість справжніх сайтів — для перевірки сторінки без інтернету.
 *   node tests/samples/server.js [затримка відповіді сайтів, мс] [які сайти «не відповідають», через кому]
 * Друкує адресу, за якою відкрити сторінку.
 */
const { sampleFetch, NOW } = require('./sites');
const sources = require('../../server/sources');
const { createWeb } = require('../../server/web');
const { createAggregator } = require('../../server/aggregator');
const { createServer } = require('../../server/app');

const delay = Number(process.argv[2]) || 0;
const down = (process.argv[3] || '').split(',').filter(Boolean);
const shift = Date.parse(NOW) - Date.now(); // годинник сервера переведено на «сьогодні» зі зразків
const clock = () => Date.now() + shift;
const fake = sampleFetch({ down: (url) => down.some((d) => url.includes(d)) });

const aggregator = createAggregator({
  sources,
  clock,
  web: createWeb({ clock, gap: delay, fetch: async (url) => { await new Promise((done) => { setTimeout(done, delay); }); return fake(url); } }),
  onError: (source, err) => console.error(source.name, err)
});
const server = createServer(aggregator).listen(0, '127.0.0.1', () => console.log(`http://127.0.0.1:${server.address().port}/`));
