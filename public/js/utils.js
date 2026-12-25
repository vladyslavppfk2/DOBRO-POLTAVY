/*
 * Допоміжні функції: дати (київський час), форматування українською,
 * пошук, екранування HTML і безпечна робота з localStorage.
 */
(() => {
  'use strict';

  const MONTHS_GEN = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня',
    'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];
  const MONTHS_SHORT = ['січ', 'лют', 'бер', 'кві', 'тра', 'чер', 'лип', 'сер', 'вер', 'жов', 'лис', 'гру'];
  const WEEKDAYS = ['неділя', 'понеділок', 'вівторок', 'середа', 'четвер', 'п’ятниця', 'субота'];
  const WD_SHORT = ['нд', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
  const DAY_MS = 864e5;

  /* ---------- Дати ----------
   * Усі дати в застосунку — «настінний» час Полтави (Europe/Kyiv),
   * збережений у звичайних об’єктах Date. Тож порівняння «зараз»
   * з часом акцій працює правильно, навіть якщо відкрити сайт з-за кордону. */

  // "2026-12-12T10:00" або "2026-12-12" → Date (без перетворення через UTC)
  function parseWall(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(s || '');
    if (!m) return null;
    return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0));
  }

  // Поточний час у Полтаві. Для перевірки можна задати window.DP_NOW = "2026-12-15T12:00"
  function kyivNow() {
    if (window.DP_NOW) {
      const fake = parseWall(window.DP_NOW);
      if (fake) return fake;
    }
    const d = new Date();
    for (const zone of ['Europe/Kyiv', 'Europe/Kiev']) {
      try {
        const p = {};
        new Intl.DateTimeFormat('en-GB', {
          timeZone: zone, hourCycle: 'h23',
          year: 'numeric', month: '2-digit', day: '2-digit',
          hour: '2-digit', minute: '2-digit', second: '2-digit'
        }).formatToParts(d).forEach((part) => { p[part.type] = part.value; });
        return new Date(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
      } catch (e) {
        /* старі браузери знають лише назву Europe/Kiev — пробуємо її */
      }
    }
    return d;
  }

  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const endOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes());
  function addMonths(d, n) {
    const r = new Date(d.getFullYear(), d.getMonth() + n, 1, d.getHours(), d.getMinutes());
    const last = new Date(r.getFullYear(), r.getMonth() + 1, 0).getDate();
    r.setDate(Math.min(d.getDate(), last));
    return r;
  }
  const sameDay = (a, b) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  // Скільки календарних днів від a до b
  const dayDiff = (a, b) => Math.round((startOfDay(b) - startOfDay(a)) / DAY_MS);
  const pad = (n) => String(n).padStart(2, '0');
  // Date → "2026-12-15" (для полів дати; без toISOString, щоб не зсунути день через UTC)
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  /* ---------- Форматування українською ---------- */
  const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
  const time = (d) => `${d.getHours()}:${pad(d.getMinutes())}`;
  // «о 18:30», але «об 11:00» і «об 1:00» (перед голосним)
  const at = (d) => (d.getHours() === 1 || d.getHours() === 11 ? 'об ' : 'о ') + time(d);
  const weekday = (d) => WEEKDAYS[d.getDay()];
  const wdShort = (d) => WD_SHORT[d.getDay()];
  const monShort = (d) => MONTHS_SHORT[d.getMonth()];

  // «15 грудня» (рік додається, якщо він не поточний)
  function dayMonth(d, now) {
    const withYear = now && d.getFullYear() !== now.getFullYear();
    return `${d.getDate()} ${MONTHS_GEN[d.getMonth()]}${withYear ? ` ${d.getFullYear()}` : ''}`;
  }
  // Проміжок дат: «12–27 грудня», «25 листопада – 31 січня», «28 грудня 2026 – 5 січня 2027»
  function range(a, b, now) {
    if (sameDay(a, b)) return dayMonth(a, now);
    if (a.getFullYear() === b.getFullYear()) {
      if (a.getMonth() === b.getMonth()) return `${a.getDate()}–${dayMonth(b, now)}`;
      return `${a.getDate()} ${MONTHS_GEN[a.getMonth()]} – ${dayMonth(b, now)}`;
    }
    return `${a.getDate()} ${MONTHS_GEN[a.getMonth()]} ${a.getFullYear()} – ${b.getDate()} ${MONTHS_GEN[b.getMonth()]} ${b.getFullYear()}`;
  }

  // Українська множина: plural(5, 'акція', 'акції', 'акцій') → «акцій»
  function plural(n, one, few, many) {
    const a = Math.abs(n) % 100;
    const b = a % 10;
    if (a > 10 && a < 20) return many;
    if (b === 1) return one;
    if (b >= 2 && b <= 4) return few;
    return many;
  }

  let numFmt = null;
  try { numFmt = new Intl.NumberFormat('uk-UA'); } catch (e) { numFmt = null; }
  const num = (n) => (numFmt ? numFmt.format(n) : String(n));
  const NBSP = '\u00a0'; // нерозривний пробіл, щоб «942 тис.» і «₴» не розривалися між рядками
  const money = (n) => `${num(n)}${NBSP}₴`;
  // Скорочений запис: «942 тис.», «1,2 млн» (від 999 500 округлюється вже до мільйона)
  function compact(n) {
    if (n >= 999500) return `${String(Math.round(n / 1e5) / 10).replace('.', ',')}${NBSP}млн`;
    if (n >= 1e3) return `${Math.round(n / 1e3)}${NBSP}тис.`;
    return String(n);
  }

  /* ---------- Пошук ---------- */
  // Нормалізація: малі літери й однаковий апостроф. Довжина рядка не змінюється,
  // тому позиції збігів можна переносити на оригінальний текст (для підсвічування).
  const norm = (s) => String(s).toLowerCase().replace(/[’ʼ'`]/g, '\'');

  // Дуже простий «стемінг»: відкидаємо типові закінчення, щоб «ярмарки» знаходило «ярмарок»
  const ENDINGS = ['ями', 'ами', 'ові', 'еві', 'ого', 'ому', 'ими', 'ій', 'ий', 'ою', 'ею', 'ах', 'ях', 'ам', 'ям',
    'ів', 'ок', 'ки', 'ка', 'ку', 'ці', 'а', 'я', 'и', 'і', 'ї', 'у', 'ю', 'о', 'е', 'є', 'ь'];
  function stem(t) {
    if (t.length < 5) return t;
    const ending = ENDINGS.find((e) => t.length - e.length >= 4 && t.endsWith(e));
    return ending ? t.slice(0, -ending.length) : t;
  }
  const tokens = (q) => norm(q).split(/[\s,.;:!?«»"()#]+/).filter(Boolean).map(stem);

  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  // Екранує текст і обгортає збіги з пошуком у <mark>
  function highlight(text, toks) {
    const src = String(text == null ? '' : text);
    if (!toks || !toks.length) return esc(src);
    const low = norm(src);
    const marks = [];
    toks.forEach((t) => {
      for (let i = low.indexOf(t); t && i !== -1; i = low.indexOf(t, i + t.length)) marks.push([i, i + t.length]);
    });
    if (!marks.length) return esc(src);
    marks.sort((x, y) => x[0] - y[0]);
    const merged = [];
    marks.forEach(([s, e]) => {
      const last = merged[merged.length - 1];
      if (last && s <= last[1]) last[1] = Math.max(last[1], e);
      else merged.push([s, e]);
    });
    let out = '';
    let pos = 0;
    merged.forEach(([s, e]) => {
      out += `${esc(src.slice(pos, s))}<mark>${esc(src.slice(s, e))}</mark>`;
      pos = e;
    });
    return out + esc(src.slice(pos));
  }

  /* ---------- Сховище (може бути недоступне — тоді просто нічого не запам’ятовуємо) ---------- */
  const store = {
    get(key, fallback) {
      try {
        const v = localStorage.getItem(key);
        return v === null ? fallback : JSON.parse(v);
      } catch (e) {
        return fallback;
      }
    },
    set(key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* ігноруємо */ }
    }
  };

  function debounce(fn, ms) {
    let timer = 0;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), ms);
    };
  }

  window.DP = window.DP || {};
  window.DP.util = {
    parseWall, kyivNow, startOfDay, endOfDay, addDays, addMonths, sameDay, dayDiff, ymd,
    cap, time, at, weekday, wdShort, monShort, dayMonth, range, plural, num, money, compact,
    norm, tokens, esc, highlight, store, debounce
  };
})();
