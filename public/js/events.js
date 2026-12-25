/*
 * Акції: підготовка даних, часові вікна періодів, відбір і статус.
 * Модуль не звертається до сторінки, тому його перевіряють юніт-тести (tests/).
 */
(() => {
  'use strict';

  const U = window.DP.util;
  const HOUR = 36e5;
  const FAR_FUTURE = new Date(9999, 0, 1);
  const LONG_AGO = new Date(2000, 0, 1);
  const isOver = (e, now) => Boolean(e.closed) || e.end < now;
  const PERIOD_MONTHS = { month: 1, quarter: 3, half: 6 };
  const SINCE = 45;
  const HORIZON = 60; // стільки днів показуємо збір без дати завершення (далі його прибирає сервер)

  // Записи із сервера → акції з об’єктами Date і рядком для пошуку, за датою початку
  function prepare(records, categories) {
    const cats = Object.fromEntries(categories.map((c) => [c.id, c]));
    return records
      .map((raw) => {
        const start = raw.permanent ? LONG_AGO : U.parseWall(raw.start); // постійна акція не має дня початку
        const cat = cats[raw.category];
        if (!start || !cat) return null;
        let end = raw.end ? U.parseWall(raw.end) : null;
        const endKnown = Boolean(end);
        if (raw.closed) end = start;                                // уже завершилася, коли саме — може бути невідомо
        else if (raw.openEnded) end = FAR_FUTURE;                   // збір триває до закриття
        else if (raw.since && !end) end = U.endOfDay(U.addDays(start, SINCE)); // відомо лише, коли почалася
        else if (raw.undated) end = U.endOfDay(U.addDays(start, HORIZON));
        else if (raw.timeTBA && !end) end = U.endOfDay(start);      // відома лише дата
        else if (!end) end = new Date(start.getTime() + 3 * HOUR);  // відомий лише початок, тривалість орієнтовна
        if (end < start) return null;
        const hay = [raw.title, raw.summary, raw.venue, raw.organizer, cat.label, cat.one, (raw.tags || []).join(' ')].join(' ');
        return { ...raw, start, end, endKnown, cat, hay: U.norm(hay) };
      })
      .filter(Boolean)
      .sort((a, b) => a.start - b.start || a.end - b.end);
  }

  // Часове вікно періоду: { start, end }. «Усі» — разом із завершеними, решта — від поточного моменту
  function windowFor(period, now, from, to) {
    const today = U.startOfDay(now);
    const months = PERIOD_MONTHS[period];
    if (period === 'custom') {
      return { start: U.startOfDay(from), end: U.endOfDay(to) };
    }
    let last = FAR_FUTURE; // період «Усі»
    if (period === 'now') last = today;
    if (period === 'week') last = U.addDays(today, 6);
    if (months) {
      last = U.addDays(U.addMonths(today, months), -1);
    }
    return { start: period === 'all' ? LONG_AGO : now, end: U.endOfDay(last) };
  }

  // Акція потрапляє в період, якщо перетинається з ним
  const overlaps = (e, w) =>
    e.start <= w.end && e.end >= w.start;

  // Кожне слово запиту має бути в тексті акції
  const matches = (e, toks) =>
    toks.every((t) => e.hay.includes(t));

  // Відбір: період (або збережені) → пошук → категорії
  function select(events, filter) {
    const { win, toks = [], cats = new Set(), ids } = filter;
    const found = events
      .filter((e) => (ids ? ids.has(e.id) : overlaps(e, win)))
      .filter((e) => matches(e, toks));
    const counts = {}; // лічильники на кнопках категорій
    found.forEach((e) => {
      counts[e.category] = (counts[e.category] || 0) + 1;
    });
    const list = cats.size
      ? found.filter((e) => cats.has(e.category))
      : found;
    return { found, counts, list };
  }

  // «місяця», «3 тижнів»: приблизний строк, коли сайт сам його округлює
  function roughly(days) {
    if (days >= 45) return `${Math.round(days / 30.4)} місяців`;
    if (days >= 26) return 'місяця';
    const weeks = Math.round(days / 7);
    return weeks > 1 ? `${weeks} тижнів` : 'тижня';
  }

  const isAllDayStart = (d) => d.getHours() === 0 && d.getMinutes() === 0;

  // Статус відносно поточного моменту: триває / скоро / завершено
  function status(e, now) {
    if (isOver(e, now)) return { cls: 'done', text: 'Завершено' };
    if (e.undated) return { cls: '', text: `Оголошено ${U.dayMonth(e.start, now)}` };
    if (e.timeTBA && U.sameDay(e.start, now)) return { cls: 'soon', text: 'Сьогодні' };
    if (e.start <= now) {
      if (e.permanent) return { cls: 'live', text: 'Триває постійно' };
      if (e.openEnded) return { cls: 'live', text: 'Збір триває' };
      if (e.since) return { cls: 'live', text: `Триває з ${U.dayMonth(e.start, now)}` };
      if (!e.endKnown) return { cls: 'live', text: `Розпочалося ${U.at(e.start)}` };
      if (U.sameDay(e.start, e.end)) return { cls: 'live', text: `Триває до ${U.time(e.end)}` };
      const left = U.dayDiff(now, e.end);
      if (e.approx && left > 0) return { cls: 'live', text: `Триває, ще близько ${roughly(left)}` };
      if (left === 0) return { cls: 'live', text: 'Триває, завершується сьогодні' };
      if (left === 1) return { cls: 'live', text: 'Триває, завершується завтра' };
      return { cls: 'live', text: `Триває, ще ${left} ${U.plural(left, 'день', 'дні', 'днів')}` };
    }
    const days = U.dayDiff(now, e.start);
    if (days === 0) return { cls: 'soon', text: isAllDayStart(e.start) ? 'Стартує сьогодні' : `Сьогодні ${U.at(e.start)}` };
    if (days === 1) {
      if (e.timeTBA) return { cls: 'soon', text: 'Завтра' };
      return { cls: 'soon', text: isAllDayStart(e.start) ? 'Стартує завтра' : `Завтра ${U.at(e.start)}` };
    }
    if (days < 14) return { cls: 'soon', text: `Через ${days} ${U.plural(days, 'день', 'дні', 'днів')}` };
    if (days < 60) {
      const w = Math.round(days / 7);
      return { cls: '', text: `Через ${w} ${U.plural(w, 'тиждень', 'тижні', 'тижнів')}` };
    }
    const m = Math.round(days / 30.4);
    return { cls: '', text: `Через ${m} ${U.plural(m, 'місяць', 'місяці', 'місяців')}` };
  }

  window.DP.events = { prepare, windowFor, overlaps, matches, select, status, isOver, isAllDayStart };
})();
