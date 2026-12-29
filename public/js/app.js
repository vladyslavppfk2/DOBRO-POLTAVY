/*
 * Добро Полтави — головний модуль застосунку.
 *
 * Що тут відбувається:
 *  1. Акції, які передає js/live.js (сама логіка дат і відбору — у js/events.js).
 *  2. Стан фільтрів: період, пошук, категорії, сортування, вигляд, «Збережені».
 *  3. Відмальовування: заголовок результатів, фільтри-категорії, картки або список.
 *  4. «Вишитий» календар-рушник на першому екрані (кожен день — стібок).
 *  5. Вікно з подробицями акції; адреса сторінки отримує #id акції,
 *     тож посиланням на акцію можна поділитися, а кнопка «Назад» закриває вікно.
 *  6. Обране (localStorage), копіювання інформації, перемикання теми.
 */
(() => {
  'use strict';

  const U = window.DP.util;
  const EV = window.DP.events;
  const IC = window.DP.icons;
  const CONFIG = window.DP_CONFIG;
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* =====================================================================
     1. Дані
     ===================================================================== */
  const HOUR = 36e5;
  // Акції приходять від сервера й можуть оновитися, поки сторінка відкрита
  let EVENTS = [];
  let CATS = [];                  // категорії, для яких є хоча б одна акція
  let BY_ID = new Map();
  let STARTS_BY_DAY = new Map();  // день → акції, що стартують (для календаря)
  let sourceCount = 0;            // скільки джерел відповіло
  let loaded = false;

  function indexEvents(records) {
    EVENTS = EV.prepare(records, CONFIG.categories);
    CATS = CONFIG.categories.filter((c) => EVENTS.some((e) => e.category === c.id));
    BY_ID = new Map(EVENTS.map((e) => [e.id, e]));
    STARTS_BY_DAY = new Map();
    EVENTS.filter((e) => !e.permanent).forEach((e) => {
      const key = U.ymd(e.start);
      if (!STARTS_BY_DAY.has(key)) STARTS_BY_DAY.set(key, []);
      STARTS_BY_DAY.get(key).push(e);
    });
  }

  /* =====================================================================
     2. Стан
     ===================================================================== */
  const oneOf = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);
  const savedIds = U.store.get('dp-saved', []);

  const state = {
    now: U.kyivNow(),
    period: 'now',          // now | week | month | quarter | half | all | custom
    from: null,             // для «Своїх дат»
    to: null,
    query: '',
    cats: new Set(),
    savedOnly: false,
    sort: oneOf(U.store.get('dp-sort', 'date'), ['date', 'ending', 'title'], 'date'),
    view: oneOf(U.store.get('dp-view', 'grid'), ['grid', 'list'], 'grid')
  };
  const saved = new Set(Array.isArray(savedIds) ? savedIds : []);
  const savedNow = () => [...saved].filter((id) => BY_ID.has(id)).length; // без тих, що вже зникли з сайтів

  const PERIOD_TITLES = {
    now: 'Зараз у Полтаві',
    week: 'Найближчий тиждень',
    month: 'Найближчий місяць',
    quarter: 'Найближчий квартал',
    half: 'Найближчі пів року',
    all: 'Усі акції',
    custom: 'Обраний період'
  };

  // Часове вікно періоду для поточного стану
  const windowFor = (period) => EV.windowFor(period, state.now, state.from, state.to);
  const { overlaps, isAllDayStart } = EV;

  const isOneDay = () => state.period === 'custom' && U.sameDay(state.from, state.to);

  // Головне обчислення: що показувати з урахуванням усіх фільтрів
  function compute() {
    const w = windowFor(state.period);
    const toks = U.tokens(state.query);
    // Про акцію з невідомою датою не можна сказати, що вона буде саме цього дня
    const pool = isOneDay() && !state.savedOnly ? EVENTS.filter((e) => !e.undated) : EVENTS;
    const picked = EV.select(pool, { win: w, toks, cats: state.cats, ids: state.savedOnly ? saved : null });
    // На вкладці «Зараз» під поточними акціями — ті, що почнуться найближчими днями, і кілька нещодавно завершених
    const around = state.period === 'now' && !state.savedOnly
      ? EV.select(EVENTS, { win: windowFor('all'), toks, cats: state.cats }).list
      : [];
    const soon = around.filter((e) => e.start > w.end && e.start <= U.addDays(w.end, SOON) && !over(e));
    return { w, toks, ...picked, soon, recent: around.filter(over) };
  }
  const over = (e) => EV.isOver(e, state.now);

  /* =====================================================================
     3. Тексти для карток
     ===================================================================== */
  const status = (e) => EV.status(e, state.now);

  // «Ср, 16 грудня, 18:30–20:30», «Сб, 19 грудня, початок о 14:00» або «12–27 грудня»
  function whenText(e) {
    const now = state.now;
    if (e.permanent) return 'Постійно';
    if (e.openEnded) return 'Відкритий збір, строк не вказано';
    if (e.closed && e.raised !== undefined) return `Збір від ${U.dayMonth(e.start, now)}`;
    if (e.undated) return `Дата невідома, ${e.closed ? 'новина від' : 'оголошено'} ${U.dayMonth(e.start, now)}`;
    if (e.closed) return `${U.cap(U.wdShort(e.start))}, ${U.dayMonth(e.start, now)}`;
    if (e.since) return `Від ${U.dayMonth(e.start, now)}, дату завершення не названо`;
    const day = `${U.cap(U.wdShort(e.start))}, ${U.dayMonth(e.start, now)}`;
    if (e.timeTBA) return e.end < now ? day : `${day}, час невідомий`;
    if (!e.endKnown) return `${day}, початок ${U.at(e.start)}`;
    if (U.sameDay(e.start, e.end)) return `${day}, ${U.time(e.start)}–${U.time(e.end)}`;
    if (e.approx) return `Від ${U.dayMonth(e.start, now)}, орієнтовно до ${U.dayMonth(e.end, now)}`;
    return U.range(e.start, e.end, now);
  }
  const fullDate = (d) => `${U.dayMonth(d)} ${d.getFullYear()}`;
  function hostOf(url) {
    try {
      const { hostname, pathname } = new URL(url);
      if (hostname === 't.me') return `t.me/${pathname.replace(/^\/(?:s\/)?/, '').split('/')[0]}`; // видно, з якого каналу
      return hostname.replace(/^www\./, '');
    } catch (err) { return url; }
  }
  const fullWhen = (e) => whenText(e) + (e.schedule ? `, ${e.schedule}` : '');
  // Місце для копіювання й календаря: додаємо «Полтава», якщо місто ще не згадано
  const placeText = (e) => (!e.venue ? 'Полтава' : e.online || /Полтав/.test(e.venue) ? e.venue : `${e.venue}, Полтава`);
  // Сервер бере відомості з тексту новини. Чого там не знайшлося, того не вигадуємо
  const UNKNOWN = 'Невідомо';
  const NO_PLACE = 'Місце невідоме';
  const webLink = (url) => (/^https?:\/\//.test(url) ? url : '#');

  // Скільки зібрано й яка мета. Відсоток беремо із сайту-джерела, а якщо його немає — рахуємо самі
  function progressHTML(e) {
    if (e.raised === undefined) return e.goal ? `<p class="goal">Мета збору: <b>${U.money(e.goal)}</b></p>` : '';
    const share = e.percent !== undefined ? e.percent : e.goal ? (e.raised / e.goal) * 100 : 0;
    const pct = Math.round(share);
    const bar = Math.min(pct, 100);
    const asOf = e.raisedAsOf ? `, на ${U.dayMonth(U.parseWall(e.raisedAsOf), state.now)}` : '';
    return `
      <div class="prog">
        <div class="bar" role="progressbar" aria-label="Зібрано коштів" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${bar}"><i style="width:${bar}%"></i></div>
        <p><span>Зібрано <b>${U.money(e.raised)}</b>${e.goal ? ` з ${U.money(e.goal)}` : ''}${asOf}</span><b>${pct}%${e.goal ? '' : ' мети'}</b></p>
        ${e.paused && !over(e) ? '<p class="paused">Донати на сторінці збору тимчасово недоступні</p>' : ''}
      </div>`;
  }

  const favLabel = (e) => (saved.has(e.id) ? 'Прибрати зі збережених: ' : 'Зберегти: ') + e.title;
  const favHTML = (e) =>
    `<button class="fav" type="button" data-fav="${U.esc(e.id)}" aria-pressed="${saved.has(e.id)}" aria-label="${U.esc(favLabel(e))}">${IC.icon('star')}</button>`;

  const urgentHTML = (e) => (e.urgent && e.end >= state.now ? '<span class="urg">Терміново</span>' : '');

  // «Джерело: kolo.news» або «Джерела: kolo.news, zmist.pl.ua», якщо акцію знайдено в кількох джерелах.
  // Кілька новин того самого сайту на картці — одне посилання, повний перелік є у вікні
  function sourceLine(e) {
    const sites = new Map();
    (e.sources || []).forEach((s) => { if (!sites.has(hostOf(s.url))) sites.set(hostOf(s.url), s.url); });
    if (!sites.size) return '';
    const links = [...sites].map(([host, url]) => `<a href="${U.esc(webLink(url))}" target="_blank" rel="noopener">${U.esc(host)}</a>`);
    return `<p class="src">${links.length > 1 ? 'Джерела' : 'Джерело'}: ${links.join(', ')}</p>`;
  }

  function cardHTML(e, toks) {
    const st = status(e);
    return `
      <article class="card${over(e) ? ' done' : ''}" style="--c: var(--c-${e.cat.id})">
        <div class="c-top">
          <span class="emb">${IC.stitch(e.cat.icon)}</span>
          <span class="c-lab"><span class="c-cat">${U.esc(e.cat.one)}</span><span class="st ${st.cls}">${U.esc(st.text)}</span></span>
          ${urgentHTML(e)}
        </div>
        <h3><a href="#${U.esc(e.id)}">${U.highlight(e.title, toks)}</a></h3>
        <ul class="meta">
          <li>${IC.icon('cal')}<span>${U.esc(whenText(e))}${e.schedule ? `<small>${U.esc(U.cap(e.schedule))}</small>` : ''}</span></li>
          <li${e.venue ? '' : ' class="none"'}>${IC.icon(e.online ? 'globe' : 'pin')}<span>${e.venue ? U.highlight(e.venue, toks) : NO_PLACE}</span></li>
        </ul>
        ${e.summary ? `<p class="sum">${U.highlight(e.summary, toks)}</p>` : ''}
        ${progressHTML(e)}
        ${e.organizer ? sourceLine(e) : ''}
        <div class="c-foot">
          <div class="org">${e.organizer ? U.highlight(e.organizer, toks) : sourceLine(e)}</div>
          ${favHTML(e)}
        </div>
      </article>`;
  }

  // Рядок для компактного вигляду «Список»
  function rowHTML(e, toks, ongoing) {
    const st = status(e);
    const done = over(e);
    let lead;
    if (done) lead = `<span class="r-t">${e.undated || e.raised !== undefined ? '<small>від</small>' : ''}${e.end.getDate()} ${U.monShort(e.end)}</span>`;
    else if (e.permanent) lead = '<span class="r-t">завжди</span>';
    else if (e.undated || (ongoing && e.openEnded)) lead = '<span class="r-t">збір</span>';
    else if (ongoing && e.since) lead = `<span class="r-t"><small>від</small>${e.start.getDate()} ${U.monShort(e.start)}</span>`;
    else if (ongoing) lead = `<span class="r-t"><small>${e.approx ? '≈ до' : 'до'}</small>${e.end.getDate()} ${U.monShort(e.end)}</span>`;
    else if (e.timeTBA) lead = '<span class="r-t">—</span>';
    else if (isAllDayStart(e.start)) lead = `<span class="r-t">${e.online ? 'онлайн' : 'з ранку'}</span>`;
    else lead = `<span class="r-t">${U.time(e.start)}</span>`;
    let tail = '';
    if (done) tail = e.undated ? 'дата невідома' : '';
    else if (e.permanent) tail = e.schedule || '';
    else if (e.openEnded) tail = 'строк не вказано';
    else if (e.undated) tail = 'дата невідома';
    else if (e.since) tail = '';
    else if (e.timeTBA) tail = 'час невідомий';
    else if (e.approx) tail = 'строк приблизний';
    else if (!U.sameDay(e.start, e.end)) tail = U.range(e.start, e.end, state.now);
    else if (e.endKnown) tail = `до ${U.time(e.end)}`;
    return `
      <li class="row" style="--c: var(--c-${e.cat.id})">
        ${lead}
        <div class="r-main">
          <a href="#${U.esc(e.id)}">${U.highlight(e.title, toks)}</a>
          <p>${[e.venue ? U.highlight(e.venue, toks) : U.esc(NO_PLACE), U.esc(tail)].filter(Boolean).join(', ')}</p>
        </div>
        <span class="r-cat"><span class="emb">${IC.stitch(e.cat.icon)}</span>${U.esc(e.cat.one)}</span>
        <span class="st ${st.cls}">${U.esc(st.text)}</span>
        ${favHTML(e)}
      </li>`;
  }

  /* =====================================================================
     4. Групування та відмальовування результатів
     ===================================================================== */
  function sortItems(items, natural) {
    const a = items.slice();
    if (state.sort === 'title') return a.sort((x, y) => x.title.localeCompare(y.title, 'uk'));
    if (state.sort === 'ending' || natural === 'end') return a.sort((x, y) => x.end - y.end || x.start - y.start);
    return a.sort((x, y) => x.start - y.start || x.end - y.end);
  }

  const RECENT = 6; // скільки нещодавно завершених акцій показувати на вкладці «Зараз»
  const SOON = 30;  // і на скільки днів наперед — заплановані
  const newest = (items) => (state.sort === 'title' ? sortItems(items) : items.slice().sort((a, b) => b.end - a.end || b.start - a.start));

  function groupsFor(r) {
    const now = state.now;
    const { w } = r;
    const alive = r.list.filter((e) => !over(e));
    const list = alive.filter((e) => !e.undated);
    const started = (e) => e.start <= now && !(e.timeTBA && U.sameDay(e.start, now));
    const running = { title: 'Тривають зараз', items: sortItems(list.filter(started), 'end'), ongoing: true };
    // Акції, дати яких у новині немає, не змішуємо з датованими
    const undated = { title: 'Дата невідома', items: newest(alive.filter((e) => e.undated)), ongoing: true };
    const ended = { title: 'Уже завершилися', id: 'ended', items: newest(r.list.filter(over)) };
    if (state.savedOnly || state.period === 'all') {
      return [running, { title: 'Заплановані', items: sortItems(list.filter((e) => !started(e)), 'start'), daily: true }, undated, ended];
    }
    if (state.period === 'now') {
      return [
        running,
        { title: 'Пізніше сьогодні', items: sortItems(list.filter((e) => !started(e)), 'start') },
        { title: 'Незабаром', items: sortItems(r.soon, 'start'), daily: true },
        undated,
        { title: 'Нещодавно завершилися', items: newest(r.recent).slice(0, RECENT), total: r.recent.length }
      ];
    }
    const custom = state.period === 'custom';
    const oneDay = isOneDay();
    return [
      {
        title: oneDay ? 'Стартують цього дня' : custom ? 'Стартують у ці дні' : 'Стартують у цей період',
        items: sortItems(list.filter((e) => e.start >= w.start), 'start'),
        daily: !oneDay
      },
      {
        title: oneDay ? 'Почалися раніше й ще тривають' : custom ? 'Почалися раніше' : 'Уже тривають',
        items: sortItems(list.filter((e) => e.start < w.start), 'end'),
        ongoing: true
      },
      undated,
      ended
    ];
  }

  const groupHead = (g) =>
    `<h3${g.id ? ` id="${g.id}" tabindex="-1"` : ''}><span class="x" aria-hidden="true"></span>${U.esc(g.title)} <span class="n">${g.total || g.items.length}</span></h3>`;
  // Показано не всі завершені — решта на вкладці «Усі»
  const groupMore = (g) =>
    (g.total > g.items.length ? `<button class="btn grp-more" type="button" data-act="ended">Показати всі завершені (${g.total})</button>` : '');

  function dayTitle(d) {
    const diff = U.dayDiff(state.now, d);
    const tag = diff === 0 ? 'сьогодні' : diff === 1 ? 'завтра' : '';
    return `${U.cap(U.weekday(d))}, ${U.dayMonth(d, state.now)}${tag ? ` <em>${tag}</em>` : ''}`;
  }

  function groupHTML(g, toks) {
    if (state.view === 'grid') {
      return `<section class="grp">${groupHead(g)}<div class="grid">${g.items.map((e) => cardHTML(e, toks)).join('')}</div>${groupMore(g)}</section>`;
    }
    let body;
    if (g.daily && state.sort === 'date') {
      const days = new Map();
      g.items.forEach((e) => {
        const key = U.ymd(e.start);
        if (!days.has(key)) days.set(key, []);
        days.get(key).push(e);
      });
      body = [...days.values()]
        .map((items) => `<h4 class="day">${dayTitle(items[0].start)}</h4><ul class="rows">${items.map((e) => rowHTML(e, toks, false)).join('')}</ul>`)
        .join('');
    } else {
      body = `<ul class="rows">${g.items.map((e) => rowHTML(e, toks, g.ongoing)).join('')}</ul>`;
    }
    return `<section class="grp">${groupHead(g)}${body}${groupMore(g)}</section>`;
  }

  function countEverywhere() {
    return EV.select(EVENTS, { win: windowFor('all'), toks: U.tokens(state.query), cats: state.cats }).list.length;
  }

  function emptyHTML() {
    const q = state.query.trim();
    const acts = [];
    let title = 'Нічого не знайдено';
    let text;
    if (!sourceCount && !EVENTS.length) {
      title = 'Акцій не зібрано';
      text = 'Жодне джерело не відповіло. Перевірте інтернет і натисніть «Оновити» вгорі сторінки.';
    } else if (state.savedOnly) {
      title = 'Збережених акцій поки немає';
      text = 'Позначте акцію зірочкою, і вона з’явиться тут. Список зберігається лише в цьому браузері.';
      acts.push(['show-all', 'Показати всі акції']);
    } else if (!q && !state.cats.size && state.period === 'now') {
      title = 'Зараз акцій немає';
      text = 'Подивіться, що заплановано на найближчі дні.';
      acts.push(['week', 'Показати найближчий тиждень']);
    } else {
      text = q ? `За запитом «${U.esc(q)}» у цьому періоді нічого немає.` : 'У цьому періоді немає акцій обраних категорій.';
      const elsewhere = state.period !== 'all' ? countEverywhere() : 0;
      if (elsewhere) acts.push(['all', `Шукати в усіх датах (${elsewhere})`]);
      acts.push(['reset', 'Скинути пошук і категорії']);
    }
    return `
      <div class="empty">
        ${IC.stitch('heartOutline')}
        <h3>${title}</h3>
        <p>${text}</p>
        <div class="acts">${acts.map(([a, t]) => `<button class="btn" type="button" data-act="${a}">${t}</button>`).join('')}</div>
      </div>`;
  }

  const listEl = $('#list');
  const rTitle = $('#rTitle');
  const rSub = $('#rSub');

  function renderHead(r) {
    const n = r.list.length;
    const count = `${n} ${U.plural(n, 'акція', 'акції', 'акцій')}`;
    let title = PERIOD_TITLES[state.period];
    let sub;
    if (state.savedOnly) {
      title = 'Збережені акції';
      sub = count;
    } else if (state.period === 'now') {
      sub = `${U.cap(U.weekday(state.now))}, ${U.dayMonth(state.now)}, ${count}`;
    } else if (state.period === 'custom' && U.sameDay(state.from, state.to)) {
      title = `${U.cap(U.weekday(state.from))}, ${U.dayMonth(state.from, state.now)}`;
      sub = count;
    } else if (state.period === 'all') {
      const done = r.list.filter(over).length;
      sub = done ? `${count}, із них завершилися ${done}` : count;
    } else {
      sub = `${U.range(U.startOfDay(r.w.start), r.w.end, state.now)}, ${count}`;
    }
    rTitle.textContent = title;
    rSub.textContent = loaded ? sub : 'Збираємо акції…';
  }

  function renderList(r) {
    if (!loaded) return; // поки сервер збирає перші акції, у списку «заготовки» карток
    listEl.innerHTML = (r.list.length ? '' : emptyHTML()) + groupsFor(r)
      .filter((g) => g.items.length)
      .map((g) => groupHTML(g, r.toks))
      .join('');
  }

  /* ---------- Фільтри ---------- */
  const chipsEl = $('#chips');
  const qEl = $('#q');
  const fromEl = $('#from');
  const toEl = $('#to');
  const datesEl = $('#dates');
  const sortEl = $('#sort');
  const savedBtn = $('#savedBtn');
  const savedCount = $('#savedCount');

  function buildChips() {
    chipsEl.innerHTML =
      '<button class="chip" type="button" data-cat="" aria-pressed="true">Усі <span class="n"></span></button>' +
      CATS.map((c) =>
        `<button class="chip" type="button" data-cat="${c.id}" aria-pressed="false" style="--c: var(--c-${c.id})"><span class="x" aria-hidden="true"></span>${U.esc(c.label)} <span class="n"></span></button>`
      ).join('');
  }

  function renderChips(r) {
    $$('.chip', chipsEl).forEach((b) => {
      const id = b.dataset.cat;
      const n = id ? r.counts[id] || 0 : r.found.length;
      const on = id ? state.cats.has(id) : state.cats.size === 0;
      $('.n', b).textContent = loaded ? n : '';
      b.setAttribute('aria-pressed', String(on));
      b.classList.toggle('zero', Boolean(id) && !n && !on);
    });
    updateChipsFade();
  }

  // Якщо категорії не вміщаються в рядок — показуємо плавне згасання праворуч
  function updateChipsFade() {
    const hidden = chipsEl.scrollWidth - chipsEl.clientWidth - chipsEl.scrollLeft;
    chipsEl.classList.toggle('fade-r', hidden > 4);
  }

  function syncControls() {
    $$('#periods button').forEach((b) => b.setAttribute('aria-pressed', String(!state.savedOnly && b.dataset.p === state.period)));
    datesEl.hidden = state.savedOnly || state.period !== 'custom';
    if (state.period === 'custom') {
      if (fromEl.value !== U.ymd(state.from)) fromEl.value = U.ymd(state.from);
      if (toEl.value !== U.ymd(state.to)) toEl.value = U.ymd(state.to);
    }
    sortEl.value = state.sort;
    $$('#viewsw button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === state.view)));
    savedBtn.setAttribute('aria-pressed', String(state.savedOnly));
    savedCount.textContent = savedNow();
  }

  function render() {
    const r = compute();
    renderHead(r);
    renderChips(r);
    renderList(r);
    markCalendar();
    syncControls();
  }

  // Висота закріплених панелей зверху (шапка + фільтри на широких екранах)
  function stickyOffset() {
    const header = $('.top').offsetHeight;
    const filters = matchMedia('(min-width: 900px)').matches ? $('#filters').offsetHeight : 0;
    return header + filters + 8;
  }
  function scrollToResults() {
    const y = $('#results').getBoundingClientRect().top + window.scrollY - stickyOffset();
    window.scrollTo({ top: Math.max(0, y), behavior: reduceMotion() ? 'auto' : 'smooth' });
  }
  // Після зміни фільтрів: якщо користувач уже прогорнув нижче початку списку — повертаємо до нього
  function update() {
    render();
    if ($('#results').getBoundingClientRect().top < stickyOffset() - 2) scrollToResults();
  }

  /* =====================================================================
     5. Календар-рушник
     ===================================================================== */
  const calEl = $('#cal');
  const calBox = $('.cal-box');
  const tipEl = $('#tip');
  let calWeeks = 0;
  let calIntroShown = false;

  function dayLabel(d, n) {
    const news = n ? `${n} ${U.plural(n, 'нова акція', 'нові акції', 'нових акцій')}` : 'нових акцій немає';
    return `${U.cap(U.weekday(d))}, ${U.dayMonth(d, state.now)}: ${news}`;
  }

  function buildCalendar(force) {
    const width = calBox.clientWidth;
    if (!width) return;
    const cell = width < 600 ? 34 : 36;
    const weeks = Math.max(5, Math.min(32, Math.floor((width - 33) / cell)));
    if (weeks === calWeeks && !force) return;
    calWeeks = weeks;

    const today = U.startOfDay(state.now);
    // Календар починається за три тижні до поточного, щоб було видно й нещодавні акції
    const monday = U.addDays(today, -((today.getDay() + 6) % 7) - 21);
    const html = [];

    // Підписи місяців над тижнями, де починається новий місяць
    for (let w = 0; w < weeks; w++) {
      const weekStart = U.addDays(monday, w * 7);
      let label = w === 0 ? U.monShort(weekStart) : '';
      for (let i = 0; i < 7; i++) {
        const d = U.addDays(weekStart, i);
        if (d.getDate() === 1) label = U.monShort(d);
      }
      if (label) html.push(`<span class="m" style="grid-column:${w + 2}" aria-hidden="true">${label}</span>`);
    }
    ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'].forEach((l, i) =>
      html.push(`<span class="wd" style="grid-row:${i + 2}" aria-hidden="true">${l}</span>`)
    );

    // Клітинки-дні: тижні — стовпці, дні тижня — рядки
    for (let w = 0; w < weeks; w++) {
      for (let i = 0; i < 7; i++) {
        const d = U.addDays(monday, w * 7 + i);
        const key = U.ymd(d);
        const n = (STARTS_BY_DAY.get(key) || []).length;
        const cls = ['d', `l${Math.min(n, 3)}`];
        if (d < today) cls.push('past');
        if (U.sameDay(d, today)) cls.push('today');
        html.push(
          `<button type="button" class="${cls.join(' ')}" data-day="${key}" tabindex="-1" ` +
          `style="grid-area:${i + 2}/${w + 2};--i:${w * 7 + i}" aria-label="${U.esc(dayLabel(d, n))}"></button>`
        );
      }
    }

    calEl.style.setProperty('--w', weeks);
    calEl.innerHTML = html.join('');
    const first = $('.d.today', calEl) || $('.d', calEl);
    if (first) first.tabIndex = 0;

    // Єдина «вишивальна» анімація — коли з’явилися перші акції
    if (loaded && !calIntroShown) {
      calIntroShown = true;
      if (!reduceMotion()) {
        calEl.classList.add('intro');
        setTimeout(() => calEl.classList.remove('intro'), 1800);
      }
    }
    markCalendar();
  }

  // Підсвічуємо дні, що входять в обраний період
  function markCalendar() {
    const w = windowFor(state.period);
    const from = U.startOfDay(w.start);
    $$('.d', calEl).forEach((b) => {
      const d = U.parseWall(b.dataset.day);
      b.classList.toggle('in', !state.savedOnly && d >= from && d <= w.end);
    });
  }

  function showTip(btn) {
    const key = btn.dataset.day;
    const day = U.parseWall(key);
    const starts = STARTS_BY_DAY.get(key) || [];
    const dayEnd = U.endOfDay(day);
    const active = EVENTS.filter((e) => !e.undated && e.start <= dayEnd && e.end >= day).length;
    const titles = starts.slice(0, 3).map((e) => `<span class="t-ev">${U.esc(e.title)}</span>`).join('');
    const more = starts.length > 3 ? `<span class="t-ev">і ще ${starts.length - 3}</span>` : '';
    tipEl.innerHTML =
      `<b>${U.cap(U.weekday(day))}, ${U.dayMonth(day, state.now)}</b>` +
      `<span>Нових акцій: ${starts.length}. Усього цього дня: ${active}.</span>${titles}${more}`;
    tipEl.hidden = false;

    const box = calBox.getBoundingClientRect();
    const r = btn.getBoundingClientRect();
    const tw = tipEl.offsetWidth;
    const th = tipEl.offsetHeight;
    const left = Math.max(0, Math.min(r.left - box.left + r.width / 2 - tw / 2, box.width - tw));
    const above = r.top - th - 10 > $('.top').offsetHeight;
    tipEl.style.left = `${left}px`;
    tipEl.style.top = `${above ? r.top - box.top - th - 8 : r.bottom - box.top + 8}px`;
  }
  const hideTip = () => { tipEl.hidden = true; };

  function selectDay(key) {
    const day = U.parseWall(key);
    state.period = 'custom';
    state.from = day;
    state.to = day;
    state.savedOnly = false;
    // Позначка на дні рахує акції всіх категорій, тож фільтри не мають їх ховати
    if (STARTS_BY_DAY.has(key)) {
      state.cats.clear();
      state.query = '';
      qEl.value = '';
    }
    render();
    scrollToResults();
  }

  calEl.addEventListener('pointerover', (e) => {
    const b = e.target.closest('.d');
    if (b && e.pointerType === 'mouse') showTip(b);
  });
  calEl.addEventListener('pointerleave', hideTip);
  calEl.addEventListener('focusin', (e) => {
    const b = e.target.closest('.d');
    if (b) showTip(b);
  });
  calEl.addEventListener('focusout', hideTip);
  calEl.addEventListener('click', (e) => {
    const b = e.target.closest('.d');
    if (b) { hideTip(); selectDay(b.dataset.day); }
  });
  // Стрілки: вліво/вправо — тиждень, вгору/вниз — день
  calEl.addEventListener('keydown', (e) => {
    const b = e.target.closest('.d');
    const step = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 }[e.key];
    if (!b || !step) return;
    e.preventDefault();
    const next = $(`.d[data-day="${U.ymd(U.addDays(U.parseWall(b.dataset.day), step))}"]`, calEl);
    if (!next) return;
    b.tabIndex = -1;
    next.tabIndex = 0;
    next.focus();
  });

  /* =====================================================================
     6. Вікно з подробицями
     ===================================================================== */
  const dlg = $('#dlg');
  const BASE_TITLE = document.title;
  let lastFocus = null;
  let clickedLink = false;    // перехід за #id стався від кліку по картці на цій сторінці
  let openedByLink = false;   // тоді вікно закриваємо через history.back(), і кнопка «Назад» працює природно
  let focusAfterClose = null;

  const gcalStamp = (d) => U.ymd(d).replace(/-/g, '') + 'T' + String(d.getHours()).padStart(2, '0') + String(d.getMinutes()).padStart(2, '0') + '00';
  // Посилання «Додати в Google Календар» (час подається як київський через параметр ctz)
  function gcalUrl(e) {
    if (e.openEnded || e.undated || e.since || e.approx) return ''; // без точної дати додавати до календаря нічого
    const day = (d) => U.ymd(d).replace(/-/g, '');
    let dates;
    if (e.timeTBA) dates = `${day(e.start)}/${day(U.addDays(U.startOfDay(e.start), 1))}`;
    else if (!U.sameDay(e.start, e.end)) dates = `${day(e.start)}/${day(U.addDays(U.startOfDay(e.end), 1))}`;
    else dates = `${gcalStamp(e.start)}/${gcalStamp(e.endKnown ? e.end : new Date(e.start.getTime() + 2 * HOUR))}`;
    const details = [
      e.summary,
      e.schedule ? `Розклад: ${e.schedule}` : '',
      e.timeTBA ? 'Час дивіться в джерелі.' : !e.endKnown ? 'Тривалість орієнтовна.' : '',
      e.organizer ? `Організатор: ${e.organizer}` : '',
      (e.sources || []).length ? `Джерело: ${e.sources[0].url}` : ''
    ].filter(Boolean).join('\n');
    const params = new URLSearchParams({ action: 'TEMPLATE', text: e.title, dates, details, location: placeText(e), ctz: 'Europe/Kyiv' });
    return `https://calendar.google.com/calendar/render?${params}`;
  }
  const mapUrl = (e) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(e.mapQuery || `${e.venue}, Полтава`)}`;

  function dialogHTML(e) {
    const st = status(e);
    const isSaved = saved.has(e.id);
    const facts = [
      ['cal', 'Коли', fullWhen(e)],
      [e.online ? 'globe' : 'pin', 'Де', e.venue && placeText(e), NO_PLACE],
      ['org', 'Організатор', e.organizer],
      ['ticket', 'Умови участі', e.price]
    ];
    const help = (e.help || []).length
      ? `<div><h3>Як долучитися</h3><ul class="help">${e.help.map((h) => `<li>${U.esc(h)}</li>`).join('')}</ul></div>`
      : '';
    const sources = (e.sources || []).length
      ? `<div class="d-src"><h3>Джерела</h3><ul>${e.sources.map((s) =>
        `<li><a href="${U.esc(webLink(s.url))}" target="_blank" rel="noopener">${U.esc(s.title)}</a>${s.date ? `<span>${U.esc(fullDate(U.parseWall(s.date)))}</span>` : ''}</li>`).join('')}</ul></div>`
      : '';
    const gcal = gcalUrl(e);
    const firstSource = (e.sources || [])[0];
    const tags = (e.tags || []).length
      ? `<div class="tags" role="group" aria-label="Схожі акції за темою">${e.tags.map((t) => `<button class="tag" type="button" data-tag="${U.esc(t)}">#${U.esc(t)}</button>`).join('')}</div>`
      : '';
    return `
      <div class="d-head">
        <button class="iconbtn d-x" type="button" data-close aria-label="Закрити" autofocus>${IC.icon('close')}</button>
        <div class="d-cat">
          <span class="emb lg">${IC.stitch(e.cat.icon)}</span>
          <span class="c-lab"><span class="c-cat">${U.esc(e.cat.one)}</span><span class="st ${st.cls}">${U.esc(st.text)}</span></span>
          ${urgentHTML(e)}
        </div>
        <h2 id="dTitle">${U.esc(e.title)}</h2>
        ${e.summary ? `<p class="d-sum">${U.esc(e.summary)}</p>` : ''}
      </div>
      <div class="d-body">
        <ul class="facts">
          ${facts.map(([ic, k, v, none]) => `<li class="fact">${IC.icon(ic)}<span><span class="k">${k}</span><span class="v${v ? '' : ' none'}">${U.esc(v || none || UNKNOWN)}</span></span></li>`).join('')}
        </ul>
        ${e.undated || e.timeTBA || facts.some(([, , v]) => !v) ? '<p class="d-note">«Невідомо» означає, що цього немає в новині. Перш ніж іти чи переказувати гроші, перевірте в джерелі.</p>' : ''}
        ${progressHTML(e)}
        ${(e.about || []).length ? `<div class="d-about">${e.about.map((p) => `<p>${U.esc(p)}</p>`).join('')}</div>` : ''}
        ${help}
        ${sources}
        ${tags}
        <div class="d-acts">
          ${gcal ? `<a class="btn pri" href="${U.esc(gcal)}" target="_blank" rel="noopener">${IC.icon('calPlus')}Додати в Google Календар</a>` : ''}
          ${firstSource ? `<a class="btn${gcal ? '' : ' pri'}" href="${U.esc(webLink(firstSource.url))}" target="_blank" rel="noopener">${IC.icon('link')}Відкрити джерело</a>` : ''}
          ${e.online || e.noMap || !e.venue ? '' : `<a class="btn" href="${U.esc(mapUrl(e))}" target="_blank" rel="noopener">${IC.icon('route')}Маршрут</a>`}
          <button class="btn" type="button" data-copy="${U.esc(e.id)}">${IC.icon('copy')}Скопіювати</button>
          <button class="btn" type="button" data-fav="${U.esc(e.id)}" aria-pressed="${isSaved}">${IC.icon('star')}<span class="fav-t">${isSaved ? 'Збережено' : 'Зберегти'}</span></button>
        </div>
      </div>`;
  }

  function openEvent(e) {
    if (!dlg.open) lastFocus = document.activeElement;
    dlg.style.setProperty('--c', `var(--c-${e.cat.id})`);
    dlg.innerHTML = dialogHTML(e);
    if (!dlg.open) {
      try { dlg.showModal(); } catch (err) { dlg.setAttribute('open', ''); }
    }
    dlg.scrollTop = 0;
    document.title = `${e.title} — Добро Полтави`;
  }

  const currentHashId = () => {
    try { return decodeURIComponent(location.hash.slice(1)); } catch (err) { return ''; }
  };
  function clearHash() {
    try { history.replaceState(null, '', location.pathname + location.search); } catch (err) { /* у пісочниці історія може бути недоступна */ }
  }

  // Відкриваємо/закриваємо вікно відповідно до #id в адресі
  function route(fromNavigation) {
    const ev = BY_ID.get(currentHashId());
    if (ev) {
      openedByLink = fromNavigation;
      openEvent(ev);
    } else if (dlg.open) {
      dlg.close();
    }
  }
  window.addEventListener('hashchange', () => {
    route(clickedLink);
    clickedLink = false;
  });

  dlg.addEventListener('click', (e) => {
    if (e.target === dlg || e.target.closest('[data-close]')) dlg.close();
  });
  dlg.addEventListener('close', () => {
    document.title = BASE_TITLE;
    if (BY_ID.has(currentHashId())) {
      let wentBack = false;
      if (openedByLink) {
        try { history.back(); wentBack = true; } catch (err) { wentBack = false; }
      }
      if (!wentBack) clearHash();
    }
    openedByLink = false;
    const target = focusAfterClose || lastFocus;
    focusAfterClose = null;
    if (target && document.contains(target)) target.focus({ preventScroll: true });
  });

  /* ---------- Копіювання ---------- */
  const toastEl = $('#toast');
  let toastTimer = 0;
  function toast(message) {
    toastEl.textContent = message;
    const popover = typeof toastEl.showPopover === 'function';
    if (popover) {
      try { toastEl.hidePopover(); } catch (err) { /* ще не показано */ }
      try { toastEl.showPopover(); } catch (err) { /* ігноруємо */ }
    } else {
      toastEl.classList.add('on');
    }
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (popover) { try { toastEl.hidePopover(); } catch (err) { /* ігноруємо */ } } else toastEl.classList.remove('on');
    }, 2400);
  }

  function legacyCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    (dlg.open ? dlg : document.body).appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
    ta.remove();
    return ok;
  }

  async function copyEvent(id) {
    const e = BY_ID.get(id);
    if (!e) return;
    const lines = [e.title, fullWhen(e), e.venue ? placeText(e) : NO_PLACE];
    if (e.organizer) lines.push(`Організатор: ${e.organizer}`);
    if (e.price) lines.push(`Умови участі: ${e.price}`);
    if ((e.sources || []).length) lines.push(`Джерело: ${e.sources[0].url}`);
    let canLink = false;
    try { canLink = window.top === window.self && /^https?:$/.test(location.protocol); } catch (err) { canLink = false; }
    if (canLink) lines.push(`${location.href.split('#')[0]}#${e.id}`);
    const text = lines.join('\n');
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch (err) {
      ok = legacyCopy(text);
    }
    if (ok) {
      toast('Інформацію про акцію скопійовано');
      return;
    }
    // Браузер заборонив доступ до буфера обміну — показуємо текст, щоб скопіювати вручну
    const acts = $('.d-acts', dlg);
    if (!dlg.open || !acts) {
      toast('Не вдалося скопіювати');
      return;
    }
    let box = $('.copy-fb', dlg);
    if (!box) {
      box = document.createElement('label');
      box.className = 'copy-fb';
      box.innerHTML = '<span>Скопіюйте текст вручну</span><textarea readonly rows="5"></textarea>';
      acts.after(box);
    }
    const ta = $('textarea', box);
    ta.value = text;
    ta.focus();
    ta.select();
  }

  /* ---------- Обране ---------- */
  function toggleFav(id) {
    const e = BY_ID.get(id);
    if (!e) return;
    if (saved.has(id)) saved.delete(id);
    else saved.add(id);
    U.store.set('dp-saved', [...saved]);
    const on = saved.has(id);
    $$(`[data-fav="${id}"]`).forEach((b) => {
      b.setAttribute('aria-pressed', String(on));
      if (b.classList.contains('fav')) b.setAttribute('aria-label', favLabel(e));
      const t = $('.fav-t', b);
      if (t) t.textContent = on ? 'Збережено' : 'Зберегти';
    });
    savedCount.textContent = savedNow();
    if (state.savedOnly) render();
    toast(on ? 'Додано до збережених' : 'Прибрано зі збережених');
  }

  /* =====================================================================
     7. Перемикання теми
     ===================================================================== */
  const root = document.documentElement;
  const themeBtn = $('#themeBtn');
  const darkMQ = matchMedia('(prefers-color-scheme: dark)');
  const isDark = () => {
    const t = root.getAttribute('data-theme');
    return t ? t === 'dark' : darkMQ.matches;
  };
  function syncThemeBtn() {
    themeBtn.setAttribute('aria-pressed', String(isDark()));
    const meta = $('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', isDark() ? '#4f0c1a' : '#b01530');
  }
  function setTheme(theme) {
    root.setAttribute('data-theme', theme);
    try { localStorage.setItem('dp-theme', theme); } catch (err) { /* ігноруємо */ }
    syncThemeBtn();
  }
  themeBtn.addEventListener('click', () => {
    const next = isDark() ? 'light' : 'dark';
    if (!document.startViewTransition || reduceMotion()) {
      setTheme(next);
      return;
    }
    // Нова тема «розливається» колом від кнопки
    const r = themeBtn.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    try {
      const vt = document.startViewTransition(() => setTheme(next));
      vt.ready
        .then(() => root.animate(
          { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
          { duration: 520, easing: 'cubic-bezier(.4, 0, .2, 1)', pseudoElement: '::view-transition-new(root)' }
        ))
        .catch(() => {});
    } catch (err) {
      setTheme(next);
    }
  });
  if (darkMQ.addEventListener) darkMQ.addEventListener('change', syncThemeBtn);
  new MutationObserver(syncThemeBtn).observe(root, { attributes: true, attributeFilter: ['data-theme'] });

  /* =====================================================================
     8. Обробники подій
     ===================================================================== */
  // Період
  $('#periods').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-p]');
    if (!b) return;
    state.savedOnly = false;
    if (b.dataset.p === 'custom') {
      if (state.period !== 'custom') {
        const today = U.startOfDay(state.now);
        state.from = today;
        state.to = U.addDays(today, 13);
      }
      state.period = 'custom';
      update();
      fromEl.focus();
      return;
    }
    state.period = b.dataset.p;
    update();
  });

  // Свої дати: якщо одна межа «перескочила» іншу — підтягуємо другу
  function onDatesChange(changed) {
    let a = U.parseWall(fromEl.value) || state.from;
    let b = U.parseWall(toEl.value) || state.to;
    if (!a && !b) return;
    if (!a) a = b;
    if (!b) b = a;
    if (a > b) {
      if (changed === 'from') b = a;
      else a = b;
    }
    state.period = 'custom';
    state.from = a;
    state.to = b;
    state.savedOnly = false;
    update();
  }
  fromEl.addEventListener('change', () => onDatesChange('from'));
  toEl.addEventListener('change', () => onDatesChange('to'));

  // Пошук
  const onSearch = U.debounce(() => {
    state.query = qEl.value;
    update();
  }, 140);
  qEl.addEventListener('input', onSearch);
  qEl.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && qEl.value) {
      e.preventDefault();
      qEl.value = '';
      state.query = '';
      update();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      state.query = qEl.value;
      render();
      scrollToResults();
    }
  });
  // «/» — швидкий перехід до пошуку
  document.addEventListener('keydown', (e) => {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || dlg.open) return;
    const t = document.activeElement;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    e.preventDefault();
    qEl.focus();
    qEl.select();
  });

  // Категорії
  chipsEl.addEventListener('scroll', updateChipsFade, { passive: true });
  window.addEventListener('resize', updateChipsFade);
  chipsEl.addEventListener('click', (e) => {
    const b = e.target.closest('.chip');
    if (!b) return;
    const id = b.dataset.cat;
    if (!id) state.cats.clear();
    else if (state.cats.has(id)) state.cats.delete(id);
    else state.cats.add(id);
    update();
  });

  // Сортування й вигляд
  sortEl.addEventListener('change', () => {
    state.sort = sortEl.value;
    U.store.set('dp-sort', state.sort);
    update();
  });
  $('#viewsw').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-v]');
    if (!b) return;
    state.view = b.dataset.v;
    U.store.set('dp-view', state.view);
    update();
  });

  // Збережені
  savedBtn.addEventListener('click', () => {
    state.savedOnly = !state.savedOnly;
    render();
    scrollToResults();
  });

  // Кнопки в порожньому стані й «Показати всі завершені»
  listEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'show-all') state.savedOnly = false;
    if (act === 'week') state.period = 'week';
    if (act === 'all' || act === 'ended') state.period = 'all';
    if (act === 'reset') {
      state.query = '';
      qEl.value = '';
      state.cats.clear();
    }
    update();
    const group = act === 'ended' && $('#ended');
    if (group) {
      group.focus({ preventScroll: true });
      window.scrollTo({ top: group.getBoundingClientRect().top + window.scrollY - stickyOffset() - 12, behavior: 'auto' });
    }
  });

  // Делеговані кліки: обране, копіювання, теги, повторне відкриття тієї самої акції
  document.addEventListener('click', (e) => {
    const fav = e.target.closest('[data-fav]');
    if (fav) {
      toggleFav(fav.dataset.fav);
      return;
    }
    const copy = e.target.closest('[data-copy]');
    if (copy) {
      copyEvent(copy.dataset.copy);
      return;
    }
    const tag = e.target.closest('[data-tag]');
    if (tag) {
      state.query = tag.dataset.tag;
      qEl.value = state.query;
      state.period = 'all';
      state.cats.clear();
      state.savedOnly = false;
      focusAfterClose = $('#results');
      dlg.close();
      render();
      scrollToResults();
      return;
    }
    const link = e.target.closest('a[href^="#"]');
    if (link && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
      const id = link.getAttribute('href').slice(1);
      if (BY_ID.has(id)) {
        // Якщо в адресі вже цей #id (історію не вдалося очистити) — просто відкриваємо вікно
        if (currentHashId() === id) {
          e.preventDefault();
          openedByLink = false;
          openEvent(BY_ID.get(id));
        } else {
          clickedLink = true;
        }
      }
    }
  });

  // Якщо вкладка довго була у фоні — оновлюємо «зараз»
  let lastRefresh = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || Date.now() - lastRefresh < 5 * 60 * 1000) return;
    lastRefresh = Date.now();
    state.now = U.kyivNow();
    renderFigures();
    buildCalendar(true);
    render();
  });

  /* =====================================================================
     9. Запуск
     ===================================================================== */
  function renderFigures() {
    const now = state.now;
    const weekEnd = windowFor('week').end;
    $('#fNow').textContent = EVENTS.filter((e) => !over(e) && e.start <= now).length;
    $('#fWeek').textContent = EVENTS.filter((e) => e.start > now && e.start <= weekEnd).length;
    $('#fSites').textContent = sourceCount;
    $('#fSitesLabel').textContent = `${U.plural(sourceCount, 'джерело', 'джерела', 'джерел')}, звідки зібрано акції`;
  }

  function setDateBounds() {
    const dated = EVENTS.filter((e) => !e.permanent); // за датою початку
    if (!dated.length) return;
    const finiteEnds = dated.filter((e) => !e.openEnded).map((e) => e.end.getTime());
    const last = new Date(Math.max(dated[0].start.getTime(), ...finiteEnds));
    [fromEl, toEl].forEach((el) => {
      el.min = U.ymd(dated[0].start);
      el.max = U.ymd(U.addMonths(last, 2));
    });
  }

  // Чи порожній календар попереду тому, що нічого не оголосили, а не тому, що збір ще триває
  let phase = '';
  function renderAhead() {
    const today = U.endOfDay(state.now);
    $('#calNone').hidden = phase !== 'ok' || !sourceCount || EVENTS.some((e) => e.start > today && !over(e));
  }

  // Нові акції від js/live.js: перший збір, наступні оновлення або збережена копія
  function setEvents(records, { sources }) {
    const first = !loaded;
    indexEvents(records);
    loaded = true;
    sourceCount = sources;
    state.now = U.kyivNow();
    state.cats.forEach((id) => { if (!CATS.some((c) => c.id === id)) state.cats.delete(id); });
    buildChips();
    setDateBounds();
    renderFigures();
    buildCalendar(true);
    renderAhead();
    render();
    // Адреса могла містити #id акції, якої ще не було серед зібраних
    if (first || !dlg.open) route(false);
  }

  try { history.scrollRestoration = 'manual'; } catch (err) { /* ігноруємо */ }
  buildChips();
  buildCalendar(true);
  render();
  syncThemeBtn();
  window.DP.live.start({ onEvents: setEvents, onState: (now) => { phase = now; renderAhead(); }, toast });

  if ('ResizeObserver' in window) {
    const calResize = new ResizeObserver(() => buildCalendar(false));
    calResize.observe(calBox);
  }
})();
