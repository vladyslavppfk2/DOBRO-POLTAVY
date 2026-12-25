/*
 * Погода в Полтаві: що зараз і прогноз на 7 днів.
 *
 * Звідки дані:
 *  1. Живий прогноз — Open-Meteo (https://open-meteo.com), безкоштовно й без ключа, дані CC BY 4.0.
 *     Відповідь зберігається в localStorage на 30 хвилин, щоб не питати сервер щоразу.
 *  2. Якщо Open-Meteo недоступний (немає інтернету, сторінка в пісочниці) — показуємо останній
 *     збережений прогноз або знімок із js/config.js (weather.snapshot) з позначкою «станом на…».
 *  Дні, що вже минули, не показуємо. Якщо актуальних днів не лишилося — пишемо, що прогноз недоступний.
 */
(function () {
  'use strict';

  const cfg = (window.DP_CONFIG || {}).weather;
  const box = document.getElementById('wx');
  if (!cfg || !box || !window.DP || !window.DP.util || !window.DP.icons) return;

  const U = window.DP.util;
  const I = window.DP.icons;
  const els = {
    icon: document.getElementById('wxIcon'),
    temp: document.getElementById('wxTemp'),
    desc: document.getElementById('wxDesc'),
    more: document.getElementById('wxMore'),
    meta: document.getElementById('wxMeta'),
    days: document.getElementById('wxDays')
  };

  const CACHE_KEY = 'dp-weather';
  const FRESH_MS = 30 * 60 * 1000;      // як часто оновлювати
  const NOW_MAX_AGE = 3 * 60 * 60 * 1000; // «зараз» старше 3 годин уже не показуємо
  const DAYS = 7;

  const API = 'https://api.open-meteo.com/v1/forecast?' + [
    'latitude=' + cfg.lat,
    'longitude=' + cfg.lon,
    'current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day',
    'daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    'timezone=auto',
    'forecast_days=' + DAYS,
    'wind_speed_unit=ms'
  ].join('&');

  /* ---------- Коди погоди WMO → опис і значок ---------- */
  const CODES = {
    0: ['Ясно', 'clear'],
    1: ['Переважно ясно', 'clear'],
    2: ['Мінлива хмарність', 'partly'],
    3: ['Хмарно', 'cloud'],
    45: ['Туман', 'fog'],
    48: ['Туман, паморозь', 'fog'],
    51: ['Слабка мряка', 'drizzle'],
    53: ['Мряка', 'drizzle'],
    55: ['Сильна мряка', 'drizzle'],
    56: ['Крижана мряка', 'sleet'],
    57: ['Сильна крижана мряка', 'sleet'],
    61: ['Невеликий дощ', 'rain'],
    63: ['Дощ', 'rain'],
    65: ['Сильний дощ', 'rain'],
    66: ['Крижаний дощ', 'sleet'],
    67: ['Сильний крижаний дощ', 'sleet'],
    71: ['Невеликий сніг', 'snow'],
    73: ['Сніг', 'snow'],
    75: ['Сильний сніг', 'snow'],
    77: ['Снігова крупа', 'snow'],
    80: ['Короткочасний дощ', 'rain'],
    81: ['Зливи', 'rain'],
    82: ['Сильні зливи', 'rain'],
    85: ['Короткочасний сніг', 'snow'],
    86: ['Сильний снігопад', 'snow'],
    95: ['Гроза', 'storm'],
    96: ['Гроза з градом', 'storm'],
    99: ['Сильна гроза з градом', 'storm']
  };
  const describe = (code) => (CODES[code] ? CODES[code][0] : 'Погода уточнюється');
  function iconName(code, isDay) {
    const kind = CODES[code] ? CODES[code][1] : 'cloud';
    if (kind === 'clear') return isDay ? 'sun' : 'moon';
    if (kind === 'partly') return isDay ? 'partly' : 'partlyNight';
    return kind;
  }

  /* ---------- Форматування ---------- */
  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = (d) => `${U.ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  // +3°, 0°, −5° (справжній мінус, а не дефіс)
  function deg(t) {
    const r = Math.round(t);
    if (!r) return '0°';
    return (r > 0 ? '+' : '−') + Math.abs(r) + '°';
  }
  function dayName(d, today) {
    const diff = U.dayDiff(today, d);
    if (diff === 0) return 'Сьогодні';
    if (diff === 1) return 'Завтра';
    return U.cap(U.wdShort(d));
  }
  const DROP = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 1.2C4.4 3.6 2.8 5.4 2.8 7.4a3.2 3.2 0 0 0 6.4 0C9.2 5.4 7.6 3.6 6 1.2z"/></svg>';

  /* ---------- Дані ---------- */
  // Відповідь Open-Meteo → наш спільний формат (такий самий, як у знімку в config.js)
  function fromApi(j) {
    const c = j && j.current;
    const d = (j && j.daily) || {};
    const times = Array.isArray(d.time) ? d.time : [];
    const pick = (arr, i) => (Array.isArray(arr) && isNum(arr[i]) ? arr[i] : null);
    return {
      fetched: stamp(U.kyivNow()),
      source: 'open-meteo',
      current: c && isNum(c.temperature_2m) ? {
        time: String(c.time || ''),
        temp: c.temperature_2m,
        feels: isNum(c.apparent_temperature) ? c.apparent_temperature : null,
        code: c.weather_code,
        wind: isNum(c.wind_speed_10m) ? c.wind_speed_10m : null,
        humidity: isNum(c.relative_humidity_2m) ? c.relative_humidity_2m : null,
        isDay: c.is_day === 1
      } : null,
      days: times.map((t, i) => ({
        date: String(t),
        code: pick(d.weather_code, i),
        max: pick(d.temperature_2m_max, i),
        min: pick(d.temperature_2m_min, i),
        pop: pick(d.precipitation_probability_max, i)
      })).filter((x) => isNum(x.max) && isNum(x.min))
    };
  }

  const fetchedAt = (data) => {
    const d = data && U.parseWall(data.fetched);
    return d ? d.getTime() : 0;
  };

  /* ---------- Відмальовування ---------- */
  function render(data) {
    const now = U.kyivNow();
    const today = U.startOfDay(now);
    const days = ((data && data.days) || [])
      .map((x) => ({ ...x, d: U.parseWall(x.date) }))
      .filter((x) => x.d && x.d >= today)
      .slice(0, DAYS);

    if (!days.length) {
      box.dataset.state = 'empty';
      els.icon.innerHTML = I.weather('cloud');
      els.temp.textContent = '—';
      els.desc.textContent = 'Прогноз зараз недоступний';
      els.more.textContent = '';
      els.meta.textContent = 'Спробуйте оновити сторінку трохи згодом.';
      els.days.innerHTML = '';
      return;
    }
    box.dataset.state = 'ready';

    // Велика частина: погода «зараз», а якщо вона застаріла — підсумок першого дня
    const cur = data.current;
    const curTime = cur && U.parseWall(cur.time);
    if (cur && curTime && Math.abs(now - curTime) <= NOW_MAX_AGE) {
      const text = describe(cur.code);
      els.icon.innerHTML = I.weather(iconName(cur.code, cur.isDay), U.esc(text));
      els.temp.textContent = deg(cur.temp);
      els.desc.textContent = text;
      const more = [];
      if (isNum(cur.feels) && Math.round(cur.feels) !== Math.round(cur.temp)) more.push(`відчувається як ${deg(cur.feels)}`);
      if (isNum(cur.wind)) more.push(`вітер ${Math.round(cur.wind)} м/с`);
      if (isNum(cur.humidity)) more.push(`вологість ${Math.round(cur.humidity)}%`);
      els.more.textContent = more.length ? U.cap(more.join(', ')) : '';
    } else {
      const first = days[0];
      const text = describe(first.code);
      els.icon.innerHTML = I.weather(iconName(first.code, true), U.esc(text));
      els.temp.textContent = deg(first.max);
      els.desc.textContent = text;
      els.more.textContent = `${dayName(first.d, today)}: від ${deg(first.min)} до ${deg(first.max)}`;
    }

    // Підпис: коли оновлено і звідки дані
    const when = U.parseWall(data.fetched);
    els.meta.textContent = '';
    if (data.source === 'open-meteo') {
      const sameDay = when && U.sameDay(when, now);
      els.meta.append(when ? `Оновлено ${sameDay ? '' : U.dayMonth(when, now) + ' '}${U.at(when)}. Дані ` : 'Дані ');
      const a = document.createElement('a');
      a.href = 'https://open-meteo.com/';
      a.target = '_blank';
      a.rel = 'noopener';
      a.textContent = 'Open-Meteo';
      els.meta.append(a);
    } else if (when) {
      els.meta.textContent = `Прогноз станом на ${U.dayMonth(when, now)}, ${U.time(when)}`;
    }

    // Прогноз по днях
    els.days.innerHTML = days.map((x) => {
      const text = describe(x.code);
      const pop = isNum(x.pop) && x.pop >= 30
        ? `<span class="wx-pop">${DROP}<span class="vh">Імовірність опадів </span>${Math.round(x.pop)}%</span>`
        : '<span class="wx-pop"></span>';
      return `<li class="wx-day${U.sameDay(x.d, today) ? ' is-today' : ''}">
        <span class="wx-d">${dayName(x.d, today)}</span>
        <span class="wx-date">${x.d.getDate()} ${U.monShort(x.d)}</span>
        ${I.weather(iconName(x.code, true), U.esc(text))}
        <b class="wx-max"><span class="vh">Максимум </span>${deg(x.max)}</b>
        <span class="wx-min"><span class="vh">мінімум </span>${deg(x.min)}</span>
        ${pop}
      </li>`;
    }).join('');
  }

  /* ---------- Завантаження ---------- */
  let shown = null;
  function show(data) {
    shown = data;
    render(data);
  }

  async function refresh() {
    if (typeof fetch !== 'function') return;
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = setTimeout(() => { if (ctrl) ctrl.abort(); }, 10000);
    try {
      const res = await fetch(API, ctrl ? { signal: ctrl.signal } : undefined);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = fromApi(await res.json());
      if (!data.days.length) throw new Error('Порожній прогноз');
      U.store.set(CACHE_KEY, data);
      show(data);
    } catch (err) {
      // Залишаємо те, що вже показано (збережений прогноз або знімок)
    } finally {
      clearTimeout(timer);
    }
  }

  const isStale = () => !shown || shown.source !== 'open-meteo' || U.kyivNow() - fetchedAt(shown) > FRESH_MS;

  // Спершу — найсвіжіше з того, що вже є (кеш або знімок), потім — живий запит
  const cached = U.store.get(CACHE_KEY, null);
  const snapshot = cfg.snapshot || null;
  const valid = (d) => d && Array.isArray(d.days) && d.days.length;
  const best = [cached, snapshot].filter(valid).sort((a, b) => fetchedAt(b) - fetchedAt(a))[0] || null;
  if (best) show(best);
  if (isStale()) {
    refresh().then(() => {
      if (!shown) render(null); // ні живих даних, ні збережених — чесно кажемо, що прогнозу немає
    });
  }

  // Поки сторінка відкрита — оновлюємо раз на пів години; і одразу, коли вкладку знову відкрили
  setInterval(() => { if (isStale()) refresh(); else render(shown); }, 5 * 60 * 1000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (isStale()) refresh();
      else render(shown);
    }
  });
})();
