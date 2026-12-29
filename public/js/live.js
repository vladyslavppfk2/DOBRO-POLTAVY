/*
 * Живі дані. Сторінка просить акції в сервера (GET api/events), а той збирає їх із сайтів і телеграм-каналів.
 *  — Поки збір триває, запитуємо сервер щосекунди й одразу показуємо те, що вже знайдено.
 *  — Далі оновлюємо раз на дві хвилини; кнопка «Оновити» запускає новий збір.
 *  — Без сервера (сторінку відкрито як файл) показуємо збережену копію js/saved.js і прямо про це пишемо.
 */
(() => {
  'use strict';

  const U = window.DP.util;
  const $ = (id) => document.getElementById(id);
  const WHILE_RUNNING = 1000;
  const WHILE_IDLE = 2 * 60e3;

  let phase = 'wait';       // wait — з’єднуємося, run — триває збір, ok — дані зібрано, lost — сервер зник, saved — збережена копія
  let snap = null;          // остання відповідь сервера
  let shown = null;         // які акції вже на сторінці (рядком, щоб не перемальовувати однакове)
  let timer = 0;
  let handlers = null;

  const clock = (stamp) => {
    const d = U.parseWall(stamp);
    const days = U.dayDiff(d, U.kyivNow());
    return `${days === 0 ? '' : days === 1 ? 'вчора ' : `${U.dayMonth(d)} `}${U.at(d)}`;
  };
  const nEvents = (n) => `${n} ${U.plural(n, 'акція', 'акції', 'акцій')}`;
  const nRecords = (n) => `${n} ${U.plural(n, 'запису', 'записів', 'записів')}`;

  /* ---------- Рядок стану на першому екрані ---------- */
  function barHTML() {
    if (phase === 'saved') {
      return `Сервер не запущено, тому це збережена копія від ${U.dayMonth(U.parseWall(window.DP_SAVED.updated))}. ` +
        'Щоб побачити живі дані, запустіть <b>start.bat</b> або команду <b>npm start</b>.';
    }
    if (!snap) return 'З’єднуємося із сервером…';
    const { done, total } = snap.progress;
    if (phase === 'lost') return `Немає зв’язку із сервером${snap.updated ? `, показано дані, зібрані ${clock(snap.updated)}` : ''}`;
    // Лічильник для читача з екрана приховано: він змінюється щосекунди
    if (phase === 'run') return `Збираємо акції<span aria-hidden="true">: перевірено ${done} із ${total} джерел</span>`;
    const ok = snap.sources.filter((s) => s.state === 'ok').length;
    if (!ok) return `Жодне джерело не відповіло. Перевірте інтернет${snap.updated ? `; показано дані, зібрані ${clock(snap.updated)}` : ''}`;
    return `Живі дані: зібрано ${clock(snap.updated)}${ok === total ? ` із ${total} джерел` : `, ${U.plural(ok, 'відповіло', 'відповіли', 'відповіли')} ${ok} із ${total} джерел`}`;
  }

  /* ---------- Перелік джерел ---------- */
  function sourceHTML(s) {
    let text;
    if (s.state === 'wait') text = 'чекає на перевірку';
    else if (s.state === 'run') text = 'перевіряємо…';
    else if (s.state === 'error') text = U.esc(s.error) + (s.found ? `; показано попередні: ${s.found}` : '');
    else text = `<b>${nEvents(s.found)}</b> з ${nRecords(s.seen)}${s.missed ? `<br>не відкрилося сторінок: ${s.missed}` : ''}`;
    return `
      <li class="so so-${s.state}">
        <span class="x" aria-hidden="true"></span>
        <span class="so-name"><a href="${U.esc(s.url)}" target="_blank" rel="noopener">${U.esc(s.name)}</a><small>${U.esc(s.what)}</small></span>
        <span class="so-res">${text}</span>
      </li>`;
  }

  function draw() {
    const bar = $('live');
    const text = barHTML();
    bar.dataset.state = phase;
    handlers.onState(phase);
    if ($('liveText').innerHTML !== text) $('liveText').innerHTML = text;
    const btn = $('liveBtn');
    btn.hidden = phase === 'saved' || phase === 'wait';
    btn.disabled = phase === 'run';
    $('sources').hidden = !snap;
    if (snap) {
      const list = snap.sources.map(sourceHTML).join('');
      if ($('srcList').dataset.html !== list) {
        $('srcList').innerHTML = list;
        $('srcList').dataset.html = list;
      }
    }
  }

  /* ---------- Обмін із сервером ---------- */
  async function request(url, options) {
    const res = await fetch(url, { cache: 'no-store', ...options });
    if (!res.ok || !/json/.test(res.headers.get('content-type') || '')) throw new Error(`Відповідь ${res.status}`);
    return res.json();
  }

  function accept(data) {
    snap = data;
    phase = data.refreshing ? 'run' : 'ok';
    const now = JSON.stringify(data.events);
    // Поки збір триває і ще нічого не знайдено, лишаємо «заготовки» карток, а не напис «акцій немає»
    if (now !== shown && (data.events.length || !data.refreshing)) {
      shown = now;
      handlers.onEvents(data.events, { sources: data.sources.filter((s) => s.state === 'ok').length });
    }
    draw();
    schedule(data.refreshing ? WHILE_RUNNING : WHILE_IDLE);
  }

  async function poll() {
    try {
      accept(await request('api/events'));
    } catch (err) {
      if (!snap) { await useSaved(); return; }
      phase = 'lost';
      draw();
      schedule(WHILE_IDLE / 8);
    }
  }
  function schedule(ms) {
    clearTimeout(timer);
    timer = setTimeout(poll, ms);
  }

  async function refresh() {
    phase = 'run';
    draw();
    try {
      const data = await request('api/refresh', { method: 'POST' });
      if (!data.started) handlers.toast('Дані щойно зібрано. Наступне оновлення — за хвилину');
      accept(data);
    } catch (err) {
      phase = 'lost';
      draw();
      schedule(WHILE_IDLE / 8);
    }
  }

  /* ---------- Без сервера ---------- */
  function loadScript(src) {
    return new Promise((done, fail) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = done;
      s.onerror = fail;
      document.head.append(s);
    });
  }
  async function useSaved() {
    try {
      if (!window.DP_SAVED) await loadScript('js/saved.js');
      phase = 'saved';
      const hosts = new Set(window.DP_SAVED.events.flatMap((e) => e.sources.map((s) => new URL(s.url).hostname)));
      handlers.onEvents(window.DP_SAVED.events, { sources: hosts.size });
      draw();
    } catch (err) {
      handlers.onEvents([], { sources: 0 });
      $('liveText').textContent = 'Не вдалося завантажити акції. Оновіть сторінку';
    }
  }

  function start(h) {
    handlers = h;
    $('liveBtn').addEventListener('click', refresh);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && phase !== 'saved' && phase !== 'wait') poll();
    });
    draw();
    if (location.protocol === 'file:') useSaved();
    else poll();
  }

  window.DP.live = { start };
})();
