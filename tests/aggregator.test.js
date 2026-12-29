const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const sources = require('../server/sources');
const { createWeb } = require('../server/web');
const { createAggregator } = require('../server/aggregator');
const { createServer } = require('../server/app');
const { mergeEvents, idOf } = require('../server/pipeline');
const { sampleFetch, NOW } = require('./samples/sites');

// Увесь шлях на зразках сторінок: завантаження → розбір → відбір → об’єднання
function setup(options = {}) {
  const time = { now: Date.parse(NOW) };
  const seen = [];
  const down = { list: options.down || [] };
  const override = {}; // адреса → інша сторінка: сайт змінився після першого збору
  const flaky = {};    // адреса → скільки запитів поспіль лишаться без відповіді
  const samples = sampleFetch({ seen, down: (url) => down.list.some((d) => url.includes(d)) });
  const fetch = async (url) => {
    if (flaky[url]-- > 0) throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ETIMEDOUT' } });
    return override[url] ? new Response(override[url], { headers: { 'content-type': 'text/html' } }) : samples(url);
  };
  const a = createAggregator({
    sources: options.sources || sources, clock: () => time.now, cacheFile: options.cacheFile,
    web: createWeb({ fetch, gap: 0, clock: () => time.now }), onError: (s, err) => { throw err; }
  });
  return { a, time, seen, down, override, flaky };
}
const bySource = (s) => Object.fromEntries(s.sources.map((x) => [x.id, x]));

describe('Збір із сайтів (на зразках сторінок)', () => {
  test('з усіх джерел виходять лише благодійні акції Полтави', async () => {
    const { a } = setup();
    await a.refresh();
    const s = a.snapshot();
    assert.deepEqual(s.sources.map((x) => [x.id, x.state, x.found]), [
      ['kultura', 'ok', 4], ['rada', 'ok', 2], ['kuda', 'ok', 1], ['kolo', 'ok', 4], ['internet-bilet', 'ok', 1],
      ['poltava-to', 'ok', 7], ['zmist', 'ok', 15], ['gotovi', 'ok', 6], ['misto', 'ok', 4], ['suspilne', 'ok', 1],
      ['khvylia', 'ok', 2], ['krov', 'ok', 1], ['nadiia', 'ok', 1]
    ]);
    assert.deepEqual(s.events.map((e) => e.id), [
      'zmist-generator', 'zmist-avto', 'zmist-likuvannya-kovalenko', 'poltava-to-89044', 'nadiia-petrenko-7',
      'krov-donorstvo', 'kultura-blagodiyna-vistavka', 'kultura-zerno-dlya-sinichok', 'zmist-rodyna-honcharenkiv', 'zmist-poranennya',
      'misto-istoriya-viskovogo', 'gotovi-43859',
      'misto-33800', 'gotovi-43913', 'poltava-to-22093', 'kultura-tvarini-parku', 'gotovi-44018', 'kolo-49900', 'kolo-49902',
      'rada-naperedodni', 'poltava-to-24702', 'poltava-to-11467', 'gotovi-44135', 'poltava-to-89400', 'zmist-znyshhena-kvartyra', 'zmist-nahrivachi', 'zmist-kvartyra-zgorila',
      'zmist-poltavecz-zbyraye-50-tysyach-gryven', 'kuda-rw2026', 'kultura-yarmarok-dobra',
      'gotovi-44130', 'kolo-49940', 'poltava-to-11440', 'rada-krov', 'zmist-shhedryj-vechir',
      'suspilne-1467000-pavuk', 'khvylia-u-poltavi-probizhat-blaghodiinii-zabigh', 'zmist-lekcziya', 'poltava-to-24710', 'internet-bilet-blagodiynyi-standup',
      'misto-u-poltavi-provedut-marafon'
    ]);
    assert.equal(s.updated, '2026-12-23T12:00');
  });
  test('відомості беруться з тексту новини', async () => {
    const { a } = setup();
    await a.refresh();
    const events = Object.fromEntries(a.snapshot().events.map((e) => [e.id, e]));
    const pick = (id, ...keys) => keys.map((k) => String(events[id][k]).replace(/\u00a0/g, ' '));
    assert.deepEqual(pick('kultura-yarmarok-dobra', 'start', 'end', 'category', 'venue', 'price'), ['2026-12-26T11:00', '2026-12-26T15:00', 'fair', 'Центр культури та дозвілля', 'Вхід вільний']);
    assert.deepEqual(pick('internet-bilet-blagodiynyi-standup', 'start', 'venue', 'price'), ['2027-01-09T18:00', 'Палац дозвілля «Листопад»', 'Від 350 ₴']);
    assert.deepEqual(pick('kuda-rw2026', 'start', 'end', 'schedule', 'organizer'), ['2026-12-26T11:00', '2026-12-27T18:00', 'з 11:00 до 18:00', 'ГО «Добрі сусіди»']);
    assert.deepEqual(pick('rada-krov', 'start', 'end', 'category'), ['2026-12-28T08:00', '2026-12-28T12:00', 'blood']);
    assert.deepEqual(pick('kolo-49900', 'start', 'end', 'category'), ['2026-12-18T00:00', '2026-12-25T23:59', 'kids']);
    assert.equal(events['kolo-49902'].undated, true);
    // Збір для сусіднього міста: допомогти можна звідки завгодно, а вулиця в тексті — адреса пошкодженого будинку
    assert.deepEqual(pick('zmist-kvartyra-zgorila', 'start', 'undated', 'venue', 'price'), ['2026-12-22T00:00', 'true', 'Онлайн', 'За донат']);
    // Анонси на наступний рік: запрошення з блогу й подія з афіші, де день і година записані окремо
    assert.deepEqual(pick('poltava-to-24710', 'start', 'venue', 'price'), ['2027-01-05T16:00', 'Ресторан «Гончарня»', 'Донат від 300 ₴']);
    assert.deepEqual(pick('zmist-lekcziya', 'start', 'price'), ['2027-01-04T17:00', 'За донат']);
    // Допис блогу без дати беремо, бо сказано, що й куди принести
    assert.deepEqual(pick('poltava-to-24702', 'undated', 'category', 'venue'), ['true', 'kids', 'Вул. Гоголя, 28']);
    // Слова «благодійний» немає, але це добра справа; слова «збір» немає, але під дописом номер картки
    assert.deepEqual(pick('kultura-zerno-dlya-sinichok', 'start', 'end', 'category', 'venue'), ['2026-12-07T00:00', '2027-01-31T23:59', 'animals', 'Адміністрація парку «Перемога»']);
    assert.match(events['misto-istoriya-viskovogo'].title, /^Потрібна допомога: «Мріємо/);
    // Заголовок у списку новин обрізано, повний беремо зі сторінки
    assert.match(events['zmist-poltavecz-zbyraye-50-tysyach-gryven'].title, /гривень на акумулятори для дронів$/);
  });
  test('збори із сумою: строк і мета зі сторінки збору, закриті — серед завершених', async () => {
    const { a } = setup();
    await a.refresh();
    const { events } = a.snapshot();
    const car = events.find((e) => e.id === 'zmist-avto');
    assert.deepEqual([car.title, car.start, car.raised, car.goal, car.percent, car.category], ['Збір: авто для військової частини', '2026-11-15T00:00', 120349, 135000, 89.14, 'fund']);
    // «Залишилося 7 днів» — це точний день, а «місяць» сайт округлив
    assert.deepEqual([car.end, car.approx, car.openEnded, car.paused], ['2026-12-30T23:59', undefined, undefined, true]);
    const heaters = events.find((e) => e.id === 'zmist-nahrivachi');
    assert.deepEqual([heaters.end, heaters.approx, heaters.raised, heaters.goal], ['2027-01-22T23:59', true, 0, 100000]);
    const done = events.find((e) => e.id === 'zmist-generator');
    assert.deepEqual([done.closed, done.openEnded, done.raised, done.percent], [true, undefined, 24838, 100]);
  });
  test('донорство: постійна акція з графіком із сайту станції', async () => {
    const { a } = setup();
    await a.refresh();
    const e = a.snapshot().events.find((x) => x.id === 'krov-donorstvo');
    assert.deepEqual([e.category, e.permanent, e.schedule], ['blood', true, 'пн–пт: 8:00–14:00; друга та четверта субота місяця: 9:00–13:00']);
    assert.match(e.summary, /рятують життя/);
  });
  test('сторінка тегу: новину з вступом читаємо повністю, загальну стрічку внизу — ні', async () => {
    const { a, seen } = setup();
    await a.refresh();
    assert.ok(seen.includes('https://poltava.to/news/88948/'));
    assert.ok(!seen.some((u) => /8943[01]/.test(u)));
  });
  test('без дати: розіграш за кілька днів вважаємо завершеним, збір — чинним два місяці', async () => {
    const source = { id: 'r', name: 'R', url: 'https://r.test/', what: '', feed: true, collect: async () => [
      { title: 'У Полтаві розігрують маску за донат', url: 'https://r.test/1', published: '2026-12-21T10:00', text: 'Благодійний розіграш для військових Полтави.' },
      { title: 'У Полтаві збирають кошти на авто', url: 'https://r.test/2', published: '2026-12-21T10:00', text: 'Триває збір коштів для військових Полтави.' },
      { title: 'У Полтаві збирають кошти на новорічні подарунки дітям', url: 'https://r.test/3', published: '2026-12-21T10:00', text: 'Триває збір коштів для дітей загиблих захисників Полтави.' }
    ] };
    const { a, time } = setup({ sources: [source] });
    const look = async () => { await a.refresh(); return a.snapshot().events.map((e) => `${e.id}${e.closed ? ' завершено' : ''}`).sort(); };
    assert.deepEqual(await look(), ['r-1', 'r-2', 'r-3']);
    time.now += 2 * 864e5;
    assert.deepEqual(await look(), ['r-1 завершено', 'r-2', 'r-3']);
    time.now += 8 * 864e5; // Новий рік минув
    assert.deepEqual(await look(), ['r-1 завершено', 'r-2', 'r-3 завершено']);
    time.now += 60 * 864e5;
    assert.deepEqual(await look(), []);
  });
  test('та сама акція з двох сайтів — один запис із двома джерелами', async () => {
    const { a } = setup();
    await a.refresh();
    const { events } = a.snapshot();
    const run = events.find((e) => e.id === 'kolo-49940');
    assert.deepEqual(run.sources.map((x) => x.title), ['Kolo.news', 'ЗМІСТ']);
    assert.equal(run.venue, 'Корпусний сад');
    // Один сайт не назвав дати завершення розіграшу, інший — назвав
    const mask = events.find((e) => e.id === 'gotovi-44018');
    assert.deepEqual([mask.end, mask.sources.map((x) => x.title)], ['2026-12-27T18:00', ['«Ми готові. Полтава»', 'ЗМІСТ', 'Kolo.news']]);
    // Заголовки зовсім різні, але в обох новинах та сама хвора: ім’я в одному заголовку й на початку другої новини
    const woman = events.find((e) => /Дарина Вербицька/.test(e.title));
    assert.deepEqual(woman.sources.map((x) => x.title), ['Полтавщина', 'ЗМІСТ']);
    // Три зовсім різні заголовки, але під новинами та сама картка й банка. На сторінку реквізити не потрапляють
    const home = events.find((e) => e.id === 'zmist-znyshhena-kvartyra');
    assert.deepEqual(home.sources.map((x) => x.title), ['ЗМІСТ', 'Полтавська хвиля', '«Ми готові. Полтава»']);
    assert.ok(!/4444|monobank|"pay"|"slots"/.test(JSON.stringify(a.snapshot())));
    // Допис каналу перелічує тренінги, а в афіші є один із них
    assert.deepEqual(events.find((e) => e.id === 'gotovi-44130').sources.map((x) => x.title), ['«Ми готові. Полтава»', 'ЗМІСТ']);
    // Авторку новин, ім’я якої стоїть біля дати, не приймаємо за людину, якій збирають кошти
    assert.ok(!events.some((e) => /Верховинська/.test(e.summary)));
  });
  test('новий анонс з’являється з наступним збором; зниклий зі стрічки лишається; закритий збір — серед завершених', async () => {
    const { a, time, override } = setup();
    await a.refresh();
    assert.ok(!a.snapshot().events.some((e) => e.id === 'kolo-49950'));
    override['https://kolo.news/news/2026/12/23'] = '<main><a href="https://kolo.news/category/afisha/49950">У Полтаві 14 січня відбудеться благодійний концерт</a></main>';
    override['https://kolo.news/category/afisha/49950'] = '<main><h1>У Полтаві 14 січня відбудеться благодійний концерт</h1><p>Початок о 18:00 у філармонії. Усі кошти передадуть на дрони.</p></main>';
    override['https://zmist.pl.ua/news/latest/'] = '<main><h2><a href="/news/insha/">Зовсім інша новина міста</a></h2></main>';
    override['https://zmist.pl.ua/crowdfundings/'] = '<main><div><span>Реалізовано</span><h2><a href="/crowdfundings/avto/">Авто для військової частини</a></h2></div></main>';
    time.now += 40 * 60e3;
    await a.refresh();
    const events = Object.fromEntries(a.snapshot().events.map((e) => [e.id, e]));
    assert.deepEqual([events['kolo-49950'].start, events['kolo-49950'].venue], ['2027-01-14T18:00', 'Полтавська обласна філармонія']);
    assert.ok(events['zmist-shhedryj-vechir']);
    assert.equal(events['zmist-avto'].closed, true);
    assert.equal(events['zmist-nahrivachi'], undefined);
  });
  test('недоступний сайт не заважає іншим, а його попередні акції лишаються', async () => {
    const { a, time, down } = setup();
    await a.refresh();
    down.list = ['kolo.news'];
    time.now += 40 * 60e3;
    await a.refresh();
    const s = a.snapshot();
    const { kolo, rada } = bySource(s);
    assert.deepEqual([kolo.state, kolo.found, rada.state], ['error', 4, 'ok']);
    assert.match(kolo.error, /немає зв’язку/);
    assert.ok(s.events.some((e) => e.id === 'kolo-49900'));
    // Одна сторінка не відповіла: просимо її ще раз наприкінці збору, а якщо марно — лишаємо попередні акції
    const cars = 'https://zmist.pl.ua/crowdfundings/';
    const again = setup();
    again.flaky[cars] = 2;
    await again.a.refresh();
    assert.deepEqual([bySource(again.a.snapshot()).zmist.found, bySource(again.a.snapshot()).zmist.missed], [15, 0]);
    again.flaky[cars] = 9;
    again.time.now += 40 * 60e3;
    await again.a.refresh();
    const after = again.a.snapshot();
    assert.deepEqual([bySource(after).zmist.state, bySource(after).zmist.missed], ['ok', 1]);
    assert.ok(after.events.some((e) => e.id === 'zmist-avto'));
  });
  test('повільний сайт: знайдене показуємо, а недочитану новину відкриваємо наступного разу', async () => {
    const pages = { '/1': '<h1>Благодійний ярмарок у Полтаві</h1><p>26 грудня о 12:00 у Корпусному саду, усі кошти передадуть на дрони.</p>', '/2': null };
    const fetch = (url, { signal }) => {
      const { pathname } = new URL(url);
      if (pathname === '/2' && !pages['/2']) return new Promise((_, fail) => { signal.addEventListener('abort', () => fail(signal.reason)); }); // сервер мовчить
      return Promise.resolve(new Response(pages[pathname] || '', { headers: { 'content-type': 'text/html' } }));
    };
    const time = { now: Date.parse(NOW) };
    const published = '2026-12-23T09:00';
    const slow = {
      id: 'slow', name: 'Повільний', url: 'https://slow.test/', what: '', feed: true,
      collect: async () => [
        { title: 'У Полтаві проведуть ярмарок', url: 'https://slow.test/1', published },
        { title: 'Запрошуємо полтавців на концерт', url: 'https://slow.test/2', published }
      ]
    };
    const a = createAggregator({ sources: [slow], limit: 300, clock: () => time.now, web: createWeb({ fetch, gap: 0, timeout: 200, clock: () => time.now }), onError: (s, err) => { throw err; } });
    await a.refresh();
    const [source] = a.snapshot().sources;
    assert.deepEqual([source.state, source.seen, source.found], ['ok', 2, 1]);
    pages['/2'] = '<h1>Концерт</h1><p>27 грудня о 17:00 у філармонії відбудеться благодійний концерт на підтримку захисників Полтави.</p>';
    time.now += 40 * 60e3;
    await a.refresh();
    assert.deepEqual(a.snapshot().events.map((e) => e.id), ['slow-1', 'slow-2']);
  });
  test('якщо записів не знайдено, кажемо про зміну розмітки, а не «0 акцій»', async () => {
    const { a } = setup({ sources: [{ id: 'x', name: 'X', url: 'https://x.test/', what: '', collect: async () => [] }] });
    await a.refresh();
    assert.match(a.snapshot().sources[0].error, /розмітка/);
  });
  test('час останнього збору не змінюється, коли жоден сайт не відповів', async () => {
    const { a, time, down } = setup();
    await a.refresh();
    down.list = ['https://'];
    time.now += 3 * 36e5;
    await a.refresh();
    assert.equal(a.snapshot().updated, '2026-12-23T12:00');
  });
});

describe('Коли збирати', () => {
  test('свіжі дані не збираємо знову; «Оновити» — не частіше ніж раз на хвилину', async () => {
    const { a, time } = setup();
    await a.refresh();
    assert.equal(a.refresh(), null);
    assert.equal(a.refresh({ force: true }), null);
    time.now += 2 * 60e3;
    assert.equal(a.refresh(), null);
    const run = a.refresh({ force: true });
    assert.ok(run);
    assert.equal(a.refresh({ force: true }), run); // другий натиск під час збору не запускає ще один
    await run;
  });
  test('прочитані новини й архів минулих днів заново не завантажуються', async () => {
    const { a, time, seen } = setup();
    const days = () => seen.filter((u) => u.startsWith('https://kolo.news/news/'));
    await a.refresh();
    const first = days();
    assert.equal(first.length, 10);
    seen.length = 0;
    time.now += 40 * 60e3;
    await a.refresh();
    assert.ok(!seen.some((u) => u.includes('/category/')), 'статті Kolo.news');
    // Повторно — лише сьогодні й учора, решта — глибший архів: щоразу ще вісім днів
    assert.deepEqual(days().filter((u) => first.includes(u)), first.slice(0, 2));
    assert.equal(days().length, 10);
  });
  test('після перезапуску сервер одразу має попередні акції', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dp-'));
    const cacheFile = path.join(dir, 'cache', 'events.json');
    const first = setup({ cacheFile });
    await first.a.refresh();
    const again = setup({ cacheFile });
    assert.deepEqual(again.a.snapshot().events, first.a.snapshot().events);
    assert.equal(again.a.refresh(), null);
    again.time.now += 40 * 60e3;
    await again.a.refresh();
    const twice = again.seen.filter((u) => u.startsWith('https://kolo.news/news/') && first.seen.includes(u));
    assert.equal(twice.length, 2, 'архів минулих днів узято з файлу');
    const more = setup({ cacheFile, sources: [...sources, { id: 'new', name: 'Новий сайт', url: 'https://new.test/', what: '', collect: async () => [{ title: 'Новина', url: 'https://new.test/1' }] }] });
    assert.ok(more.a.refresh(), 'додали сайт — збираємо одразу, не чекаючи пів години');
    fs.writeFileSync(cacheFile, '{пошкоджений файл');
    assert.deepEqual(setup({ cacheFile }).a.snapshot().events, []);
    fs.rmSync(dir, { recursive: true });
  });
});

describe('Об’єднання й адреси', () => {
  const e = (id, title, start, extra = {}) => ({ id, title, start, summary: '', venue: '', price: '', organizer: '', sources: [{ title: id, url: `https://${id}.test/` }], ...extra });
  test('схожі назви в різні дні — різні акції', () =>
    assert.equal(mergeEvents([e('a', 'Благодійний концерт гурту «Весна»', '2026-12-26T18:00'), e('b', 'Благодійний концерт гурту «Весна»', '2027-01-26T18:00')]).length, 2));
  test('різні акції одного дня не зливаються', () => {
    const count = (...list) => mergeEvents(list).length;
    assert.equal(count(e('a', 'Благодійний ярмарок у парку', '2026-12-26T10:00'), e('b', 'Благодійний концерт у філармонії', '2026-12-26T10:00')), 2);
    assert.equal(count(e('a', 'Благодійний ярмарок у парку', '2026-12-26T10:00', { venue: 'Корпусний сад' }), e('b', 'Різдвяний ярмарок у парку «Перемога»', '2026-12-26T10:00', { venue: 'Парк «Перемога»' })), 2);
    assert.equal(count(e('a', 'Благодійний концерт хору «Весна»', '2026-12-26T17:00'), e('b', 'Благодійний концерт гурту «Зорі»', '2026-12-26T19:00')), 2);
  });
  test('порожні відомості доповнюються з іншого сайту', () => {
    const [x] = mergeEvents([e('a', 'Майстер-клас із виготовлення дідухів', '2026-12-26T18:00', { price: '100 ₴' }), e('b', 'Майстер-клас із виготовлення різдвяних дідухів', '2026-12-26T18:00', { venue: 'Хартія-Хаб' })]);
    assert.deepEqual([x.venue, x.price, x.sources.length], ['Хартія-Хаб', '100 ₴', 2]);
    // Той самий вечір у каналі й в афіші: година та сама, а в описах названо ту саму школу
    const evening = (id, title, summary) => e(id, title, '2026-12-14T18:00', { summary });
    assert.equal(mergeEvents([evening('a', 'Теплий вечір у Полтаві', 'Грають учні школи «Струна».'), evening('b', 'Теплий квартирник', 'Акустика від школи "Струна".')]).length, 1);
    assert.equal(mergeEvents([evening('a', 'Теплий вечір у Полтаві', 'Грають учні школи «Струна».'), evening('b', 'Теплий квартирник', 'Співає гурт «Зорі».')]).length, 2);
    // Та сама година й те саме місце — одна акція, хоч би як її назвали
    const carol = (id, title, venue) => e(id, title, '2027-01-06T17:00', { venue });
    assert.equal(mergeEvents([carol('a', 'У Полтаві заспівають щедрівки', 'Соборний майдан'), carol('b', 'Полтавців кличуть на коляду просто неба', 'Соборний майдан, 1')]).length, 1);
    // Місце назвали по-різному, але заклад у новинах той самий; якщо заклади різні — і акції різні
    const place = (id, title, venue, quoted) => e(id, title, '2026-11-29T00:00', { end: '2026-12-13T23:59', venue, quoted: [quoted] });
    const open = place('a', 'Резиденція Казкаря у Полтаві відкриється 29 листопада', 'Соборний майдан', 'затишок');
    const works = (name) => place('b', 'У Полтаві відкрили резиденцію Казкаря: графік роботи', 'У кав’ярні', name);
    assert.deepEqual([mergeEvents([open, works('затишок')]).length, mergeEvents([open, works('оселя')]).length], [1, 2]);
    // Чотири сайти написали про один забіг: на картці найточніший час і місце, а посилань — чотири
    const run = mergeEvents([
      e('rada', '26 грудня у Полтаві відбудеться забіг Звіздарів', '2026-12-26T00:00', { timeTBA: true }),
      e('kolo', 'Сьогодні у Полтаві відбудеться забіг Звіздарів', '2026-12-26T00:00', { end: '2026-12-27T23:59' }),
      e('misto', 'Полтава вперше долучилася до всеукраїнського «Забігу Звіздарів»', '2026-12-27T00:00', { undated: true, closed: true }),
      e('zmist', 'У Полтаві вперше проведуть благодійний різдвяний забіг Звіздарів', '2026-12-26T10:00', { venue: 'Соборний майдан' })
    ]);
    assert.deepEqual(run.map((r) => [r.id, r.start, r.venue, r.sources.length]), [['zmist', '2026-12-26T10:00', 'Соборний майдан', 4]]);
  });
  test('id стабільний і придатний для адреси', () => {
    const s = { id: 'kuda' };
    assert.equal(idOf(s, 'https://kuda.poltava.ua/afisha/%d0%9a%d0%be%d0%bd%d1%86%d0%b5%d1%80%d1%82-2026/'), 'kuda-kontsert-2026');
    assert.match(idOf(s, `https://kuda.poltava.ua/${'дуже-довга-назва-'.repeat(12)}/`), /^kuda-[a-z0-9-]{1,70}$/);
  });
});

describe('HTTP-сервер', () => {
  async function withServer(run) {
    const { a } = setup();
    const server = createServer(a);
    await new Promise((done) => { server.listen(0, '127.0.0.1', done); });
    const base = `http://127.0.0.1:${server.address().port}`;
    try { await run(base, a); } finally { server.close(); server.closeAllConnections(); }
  }
  test('GET /api/events запускає збір і віддає проміжний стан, потім — акції', () => withServer(async (base, a) => {
    const first = await (await fetch(`${base}/api/events`)).json();
    assert.equal(first.refreshing, true);
    await a.refresh();
    const s = await (await fetch(`${base}/api/events`)).json();
    assert.deepEqual([s.refreshing, s.progress.done, s.events.length], [false, 13, 41]);
    // Чому новини немає на сторінці: перелік відхилених записів із причиною
    const check = await (await fetch(`${base}/api/check`)).json();
    const why = Object.fromEntries(check.flatMap((x) => x.rejected.map((r) => [r.title, r.why])));
    assert.deepEqual([check.length, why['У Кременчуці проведуть благодійний концерт']], [13, 'інше місто']);
    assert.equal(why['Антидронова сітка на авто: чим вона відрізняється від звичайної маскувальної сітки'], 'стаття чи порада, а не акція');
    const again = await fetch(`${base}/api/refresh`, { method: 'POST' });
    assert.equal((await again.json()).started, false);
  }));
  test('сторінка віддається із захисними заголовками, а файли поза public — ні', () => withServer(async (base) => {
    const page = await fetch(`${base}/`);
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-security-policy'), /script-src 'self'/);
    assert.match(await page.text(), /Добро Полтави/);
    for (const p of ['/..%2fpackage.json', '/%2e%2e/server/app.js', '/server/app.js', '/api/nope', '/%zz']) {
      assert.ok([400, 404].includes((await fetch(base + p)).status), p);
    }
    assert.equal((await fetch(`${base}/`, { method: 'DELETE' })).status, 405);
  }));
});
