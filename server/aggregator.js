/*
 * Збирач: обходить усі джерела водночас, зберігає результат кожного й віддає спільний список акцій.
 * Якщо якийсь сайт недоступний, решта працює далі, а від нього лишаються акції з попереднього збору.
 * Сторінки, які не відповіли з першого разу, наприкінці збору просимо ще раз.
 */
const fs = require('node:fs');
const path = require('node:path');
const T = require('./time');
const { article } = require('./html');
const { toEvent, mergeEvents, stillOn, expired, isDoubtful } = require('./pipeline');
const { WebError, isTemporary } = require('./web');

const FRESH = 30 * 60e3;          // дані вважаємо свіжими пів години
const PAUSE = 60e3;               // між зборами — щонайменше хвилина, навіть якщо натискати «Оновити»
const ARTICLE_TTL = 12 * 36e5;    // текст новини перечитуємо двічі на добу
const KEEP = 75 * 864e5;           // давніше прибираємо з файлу
const LIMIT = 120e3;              // найбільше часу на одне джерело
const FORMAT = 9;                 // версія формату файлу з кешем: змінюємо, коли змінилися правила відбору

function withLimit(promise, ms) {
  let timer;
  const bell = new Promise((_, fail) => { timer = setTimeout(() => fail(new WebError('збір тривав надто довго')), ms); });
  return Promise.race([promise, bell]).finally(() => clearTimeout(timer));
}

// onReject — для перевірки джерел: які записи не стали акціями й чому
function createAggregator({ sources, web, clock = Date.now, limit = LIMIT, cacheFile = null, onError = () => {}, onReject = () => {} }) {
  const states = new Map(sources.map((s) => [s.id, { state: 'wait', seen: 0, error: '', checked: null, events: [] }]));
  let articles = new Map();   // адреса → { time, title, published, text } або { time, error }
  let memory = new Map();     // ключ → { time, value }: що джерела просили запам’ятати
  const kyivNow = () => T.kyiv(new Date(clock()));
  let finished = 0;           // коли востаннє вдалося зібрати дані хоча б з одного сайту
  let tried = 0;              // коли була остання спроба
  let running = null;
  let version = 0;

  load();

  // Текст новини: з кешу або з мережі
  async function read(url) {
    const known = articles.get(url);
    if (known && clock() - known.time < ARTICLE_TTL) {
      if (known.error) throw Object.assign(new WebError(known.error), { gone: true });
      return known;
    }
    try {
      const fresh = { ...article(await web.get(url), kyivNow()), time: clock() };
      articles.set(url, fresh);
      return fresh;
    } catch (err) {
      if (err.status === 404 || err.status === 410) { // сторінки немає — не просимо її щоразу й не вважаємо, що сайт не відповів
        articles.set(url, { time: clock(), error: err.message });
        err.gone = true;
      }
      throw err;
    }
  }
  // Результат, який довго не змінюється: перелік новин минулого дня тощо
  async function remember(key, ttl, make) {
    const known = memory.get(key);
    if (known && clock() - known.time < ttl) return known.value;
    const value = await make();
    memory.set(key, { time: clock(), value });
    return value;
  }
  remember.has = (key) => memory.has(key);

  // loaded — сторінки, які вже відкрилися під час цього збору: друга спроба просить лише решту
  async function runSource(source, loaded) {
    const st = states.get(source.id);
    Object.assign(st, { state: 'run', missed: 0 }); // missed — скільки сторінок не відповіли
    version++;
    try {
      const today = T.dayOf(kyivNow());
      const { events, items, unread, rejected } = await withLimit(collect(source, today, loaded, st), limit);
      const listed = new Set(items.map((x) => x.url).filter((url) => !unread.has(url)));
      // Частина сторінок не відкрилася — тоді й решта попередніх акцій лишається: сайт їх не прибирав
      const keep = (e) => (st.missed ? !expired(e, today) : source.feed && stillOn(e, today));
      const earlier = st.events.filter((e) => !listed.has(e.sources[0].url) && keep(e));
      Object.assign(st, { state: 'ok', error: '', seen: items.length, events: [...events, ...earlier], rejected, checked: clock() });
    } catch (err) {
      if (!(err instanceof WebError)) onError(source, err);
      Object.assign(st, { state: 'error', error: err instanceof WebError ? err.message : 'не вдалося розібрати сторінку', checked: clock() });
    }
    version++;
  }
  async function collect(source, today, loaded, st) {
    const started = clock();
    const page = async (url, options) => {
      if (loaded.has(url)) return loaded.get(url);
      try {
        const body = await web.get(url, options);
        loaded.set(url, body);
        return body;
      } catch (err) {
        if (isTemporary(err)) st.missed++;
        throw err;
      }
    };
    const items = await source.collect({ page, today, remember });
    // Сайт відповів, але записів немає — найімовірніше, змінилася розмітка. Мовчати про це не можна
    if (!items.length) throw new WebError('записів не знайдено: можливо, змінилася розмітка сайту');
    // Повільний сайт: що не встигли прочитати, дочитаємо наступного разу, а знайдене показуємо вже зараз
    const readInTime = (url) => withLimit(read(url), limit * 0.9 - (clock() - started));
    const events = [];
    const rejected = [];
    const unread = new Set();
    // Порядок — як у переліку сайту, а не як відкрилися сторінки: тоді й картка, складена з кількох новин, щоразу та сама
    const results = await Promise.all(items.map((item) => toEvent(source, item, { read: readInTime, today })));
    results.forEach((res, i) => {
      const item = items[i];
      if (res.event) { events.push(res.event); return; }
      if (res.unread) unread.add(item.url);
      if (isDoubtful(item, res.why)) rejected.push({ title: item.title, url: item.url, why: res.why });
      onReject(source, item, res.why);
    });
    st.missed += unread.size;
    return { items, events, unread, rejected };
  }

  // force — натиснули «Оновити»; інакше збираємо, лише якщо дані застаріли. Повертає проміс збору або null
  function refresh({ force = false } = {}) {
    if (running) return running;
    if (clock() - tried < PAUSE || (!force && clock() - finished < FRESH)) return null;
    states.forEach((st) => { st.state = 'wait'; });
    const loaded = new Map(sources.map((s) => [s.id, new Map()]));
    const pass = (list) => Promise.all(list.map((s) => runSource(s, loaded.get(s.id))));
    running = pass(sources).then(() => {
      // На безплатному хостингу перший збір після сну найважчий, і частина запитів не вкладається в час
      web.forgive?.();
      return pass(sources.filter((s) => states.get(s.id).missed));
    }).then(() => {
      tried = clock();
      if ([...states.values()].some((st) => st.state === 'ok')) finished = tried;
      running = null;
      version++;
      web.tidy?.();
      save();
    });
    return running;
  }

  // Повтори об’єднуємо лише після змін, а поки триває збір — не частіше ніж раз на три секунди
  let merged = { key: '', time: -Infinity, events: [] };
  function snapshot() {
    const list = sources.map((s) => {
      const st = states.get(s.id);
      return { id: s.id, name: s.name, url: s.url, what: s.what, state: st.state, seen: st.seen, found: st.events.length, missed: st.missed || 0, error: st.error, checked: st.checked && T.kyiv(new Date(st.checked)) };
    });
    const today = T.dayOf(kyivNow());
    const key = `${version} ${today}`;
    if (merged.key !== key && !(running && clock() - merged.time < 3e3)) {
      merged = { key, time: clock(), events: mergeEvents([...states.values()].flatMap((st) => st.events))
        .filter((e) => !expired(e, today)) // у кеші після довгої перерви могло лишитися давнє
        // Реквізити й розклад потрібні лише для порівняння; season — свято, після якого збір подарунків завершено
        .map(({ pay, slots, season, quoted, ...e }) => (season && season < today ? { ...e, closed: true } : e)) };
    }
    return {
      version,
      refreshing: Boolean(running),
      updated: finished ? T.kyiv(new Date(finished)) : null,
      progress: { done: list.filter((s) => s.state === 'ok' || s.state === 'error').length, total: list.length },
      sources: list,
      events: merged.events
    };
  }

  // Записи, які схожі на акції, але не пройшли відбір, з причиною: видно, чому новини немає на сторінці
  const rejected = () => sources.map((s) => ({ name: s.name, rejected: states.get(s.id).rejected || [] }));

  /* ---------- Файл із кешем: після перезапуску сервер одразу має що показати ---------- */
  function load() {
    if (!cacheFile) return;
    try {
      const data = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      if (data.format !== FORMAT) return;
      const saved = new Map(data.sources);
      articles = new Map(data.articles);
      memory = new Map(data.memory);
      sources.forEach(({ id }) => { if (saved.has(id)) states.set(id, saved.get(id)); });
      finished = sources.every(({ id }) => saved.has(id)) ? data.finished : 0; // додали новий сайт — збираємо одразу
    } catch { /* першого запуску файлу ще немає */ }
  }
  function save() {
    if (!cacheFile) return;
    for (const map of [articles, memory]) for (const [key, x] of map) if (clock() - x.time > KEEP) map.delete(key);
    try {
      fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
      fs.writeFileSync(`${cacheFile}.tmp`, JSON.stringify({ format: FORMAT, finished, sources: [...states], articles: [...articles], memory: [...memory] }));
      fs.renameSync(`${cacheFile}.tmp`, cacheFile);
    } catch (err) {
      onError({ id: 'cache', name: 'Кеш' }, err);
    }
  }

  return { refresh, snapshot, rejected };
}

module.exports = { createAggregator };
