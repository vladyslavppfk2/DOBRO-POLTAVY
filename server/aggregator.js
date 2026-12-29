/*
 * Збирач: обходить усі джерела водночас, зберігає результат кожного й віддає спільний список акцій.
 * Якщо якийсь сайт недоступний, решта працює далі, а від нього лишаються акції з попереднього збору.
 */
const fs = require('node:fs');
const path = require('node:path');
const T = require('./time');
const { article } = require('./html');
const { toEvent, mergeEvents, stillOn, expired } = require('./pipeline');
const { WebError } = require('./web');

const FRESH = 30 * 60e3;          // дані вважаємо свіжими пів години
const PAUSE = 60e3;               // між зборами — щонайменше хвилина, навіть якщо натискати «Оновити»
const ARTICLE_TTL = 12 * 36e5;    // текст новини перечитуємо двічі на добу
const KEEP = 75 * 864e5;           // давніше прибираємо з файлу
const LIMIT = 120e3;              // найбільше часу на одне джерело
const FORMAT = 5;                 // версія формату файлу з кешем: змінюємо, коли змінилися правила відбору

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
      if (known.error) throw new WebError(known.error);
      return known;
    }
    try {
      const fresh = { ...article(await web.get(url), kyivNow()), time: clock() };
      articles.set(url, fresh);
      return fresh;
    } catch (err) {
      if (err.status === 404 || err.status === 410) articles.set(url, { time: clock(), error: err.message }); // сторінки немає — не просимо її щоразу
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

  async function runSource(source) {
    const st = states.get(source.id);
    st.state = 'run';
    version++;
    try {
      const today = T.dayOf(kyivNow());
      const { events, items, unread } = await withLimit(collect(source, today), limit);
      const listed = new Set(items.map((x) => x.url).filter((url) => !unread.has(url)));
      const earlier = source.feed ? st.events.filter((e) => !listed.has(e.sources[0].url) && stillOn(e, today)) : [];
      Object.assign(st, { state: 'ok', error: '', seen: items.length, events: [...events, ...earlier], checked: clock() });
    } catch (err) {
      if (!(err instanceof WebError)) onError(source, err);
      Object.assign(st, { state: 'error', error: err instanceof WebError ? err.message : 'не вдалося розібрати сторінку', checked: clock() });
    }
    version++;
  }
  async function collect(source, today) {
    const started = clock();
    const items = await source.collect({ page: web.get, today, remember });
    // Сайт відповів, але записів немає — найімовірніше, змінилася розмітка. Мовчати про це не можна
    if (!items.length) throw new WebError('записів не знайдено: можливо, змінилася розмітка сайту');
    // Повільний сайт: що не встигли прочитати, дочитаємо наступного разу, а знайдене показуємо вже зараз
    const readInTime = (url) => withLimit(read(url), limit * 0.9 - (clock() - started));
    const events = [];
    const unread = new Set();
    await Promise.all(items.map(async (item) => {
      const res = await toEvent(source, item, { read: readInTime, today });
      if (res.event) { events.push(res.event); return; }
      if (res.unread) unread.add(item.url);
      onReject(source, item, res.why);
    }));
    return { items, events, unread };
  }

  // force — натиснули «Оновити»; інакше збираємо, лише якщо дані застаріли. Повертає проміс збору або null
  function refresh({ force = false } = {}) {
    if (running) return running;
    if (clock() - tried < PAUSE || (!force && clock() - finished < FRESH)) return null;
    states.forEach((st) => { st.state = 'wait'; });
    running = Promise.all(sources.map(runSource)).then(() => {
      tried = clock();
      if ([...states.values()].some((st) => st.state === 'ok')) finished = tried;
      running = null;
      version++;
      web.tidy?.();
      save();
    });
    return running;
  }

  let merged = { key: '', events: [] }; // повтори об’єднуємо лише після змін, а не на кожен запит сторінки
  function snapshot() {
    const list = sources.map((s) => {
      const st = states.get(s.id);
      return { id: s.id, name: s.name, url: s.url, what: s.what, state: st.state, seen: st.seen, found: st.events.length, error: st.error, checked: st.checked && T.kyiv(new Date(st.checked)) };
    });
    const today = T.dayOf(kyivNow());
    const key = `${version} ${today}`;
    if (merged.key !== key) {
      merged = { key, events: mergeEvents([...states.values()].flatMap((st) => st.events))
        .filter((e) => !expired(e, today)) }; // у кеші після довгої перерви могло лишитися давнє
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

  return { refresh, snapshot };
}

module.exports = { createAggregator };
