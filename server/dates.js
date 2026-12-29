/*
 * Дати з українського тексту: «27 грудня о 12:00», «26 грудня, 2026 14:00», «20–25 грудня»,
 * «від 23 грудня, 14:00 до 10 січня, 11:00», «до 31 грудня», «27.12 о 12:00», «завтра», «у суботу».
 *
 * findDates() знаходить усі дати, pickDate() обирає серед них дату самої події:
 * у новині бувають ще день публікації, роковини й дати минулих заходів.
 */
const T = require('./time');
const { clean } = require('./text');

const MONTHS = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня',
  'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];
const WEEKDAYS = [['неділю', 'неділі'], ['понеділок', 'понеділка'], ['вівторок', 'вівторка'], ['середу', 'середи'],
  ['четвер', 'четверга'], ['п’ятницю', 'п’ятниці'], ['суботу', 'суботи']];

/* ---------- Шаблони ---------- */
const NOT_AFTER = '(?<![\\p{L}\\d.,:/№–-])';                         // число не є частиною іншого числа чи слова
const D = '(\\d{1,2})(?:-?го)?';
const M = `(${MONTHS.join('|')})`;
const Y = '(?:\\s*,?\\s*(20\\d\\d)(?!\\d))?(?:\\s*(?:року|р\\.))?';
const HM = '(?:,?\\s*(?:о|об)?\\s*(\\d{1,2}[:.]\\d{2}))?';            // час одразу після дати всередині проміжку
const SINCE = '(?:(?<!\\p{L})(?:з|із|зі|від|починаючи з)\\s+)';

const PATTERNS = [
  // від 23 грудня, 14:00 до 10 січня, 11:00
  ['months', `${SINCE}?${NOT_AFTER}${D}\\s+${M}${Y}${HM}\\s*(?:–|по|до)\\s*${D}\\s+${M}${Y}${HM}`],
  // 30 грудня та 4 січня
  ['pair', `${NOT_AFTER}${D}\\s+${M}${Y}\\s+(?:та|і|й|або|чи)\\s+${D}\\s+${M}${Y}`],
  // 20–25 грудня; з 6 по 31 грудня; 26 та 27 грудня; 25, 26 і 27 грудня
  ['days', `${SINCE}?${NOT_AFTER}${D}((?:\\s*,\\s*\\d{1,2})*)\\s*(–|-|по|до|та|і|й|або|чи)\\s*${D}\\s+${M}${Y}`],
  // до 31 грудня; до неділі, 20 грудня, 18:00; до кінця грудня (місяця, року)
  ['until', `(?<!\\p{L})до\\s+(?:(?:${WEEKDAYS.map((w) => w[1]).join('|')}),?\\s+)?${D}\\s+${M}${Y}`],
  ['monthEnd', `(?<!\\p{L})до\\s+кінця\\s+(${MONTHS.join('|')}|місяця|року)(?!\\p{L})`],
  ['since', `${SINCE}${D}\\s+${M}${Y}`],
  ['day', `${NOT_AFTER}${D}\\s+${M}${Y}`],
  // 27.12.2026 або 25.12.2026–27.12.2026
  ['numeric', `${NOT_AFTER}(\\d{1,2})\\.(\\d{1,2})\\.(20\\d\\d|\\d\\d)(?![\\d])(?:\\s*(?:–|-|по|до)\\s*(\\d{1,2})\\.(\\d{1,2})\\.(20\\d\\d|\\d\\d)(?!\\d))?`],
  // 27.12 о 12:00 (без року — лише разом із часом, щоб не сплутати з десятковим дробом)
  ['short', `${NOT_AFTER}(\\d{1,2})\\.(\\d{2})(?=\\s*,?\\s*(?:о|об)\\s+\\d)`],
  ['relative', '(?<!\\p{L})(сьогодні|завтра|післязавтра)(?!\\p{L})'],
  ['weekday', `(?<!\\p{L})(?:у|в|цієї|цього|найближчої|найближчу|найближчий)\\s+(${WEEKDAYS.flat().join('|')})(?!\\p{L})`]
].map(([kind, source]) => ({ kind, re: new RegExp(source, 'giu') }));

/* ---------- Час ---------- */
const HOUR = '([01]?\\d|2[0-3])';
const NOT_MONEY = '(?![\\d]|\\s*(?:грн|₴|%|км|кг|м\\b|тис|млн|гривен|бал))';
const TIME_AFTER = new RegExp(
  `(?<![\\p{L}\\d:.,–-])(?:(о|об|з|від|початок|старт|початок о|початок об)\\s*[:–]?\\s*)?${HOUR}([:.])([0-5]\\d)${NOT_MONEY}` +
  `(?:\\s*(?:–|-|до|по)\\s*${HOUR}[:.]([0-5]\\d)${NOT_MONEY})?`, 'iu');
const TIME_HOUR = new RegExp(`(?<!\\p{L})(?:о|об)\\s+${HOUR}(?:-?[йі]+)?\\s+год`, 'iu');
const TIME_BEFORE = new RegExp(`(?<!\\p{L})(?:о|об)\\s+${HOUR}(?:[:.]([0-5]\\d)|(?:-?[йі]+)?\\s+год\\p{L}*)[^\\d]{0,30}$`, 'iu');
const TIME_LABEL = new RegExp(`(?<!\\p{L})(?:початок|старт|відкриття|збір гостей|о|об)\\s*(?:заходу|події|концерту)?\\s*(?:о|об)?\\s*[:–]?\\s*${HOUR}[:.]([0-5]\\d)${NOT_MONEY}`, 'iu');
const TIME_RANGE = new RegExp(`(?<!\\p{L})(?:з|від)\\s+${HOUR}[:.]([0-5]\\d)\\s*(?:до|по|–)\\s*${HOUR}[:.]([0-5]\\d)${NOT_MONEY}`, 'iu');
const hm = (h, m) => `${T.pad(+h)}:${m}`;

function timeNear(text, from, to) {
  const after = text.slice(from, to);
  let m = TIME_AFTER.exec(after);
  // «18.00» без «о» вважаємо часом, лише якщо воно стоїть одразу після дати
  if (m && (m[1] || m[3] === ':' || m.index < 4)) {
    const res = { time: hm(m[2], m[4]) };
    if (m[5] && hm(m[5], m[6]) > res.time) res.timeEnd = hm(m[5], m[6]);
    return res;
  }
  m = TIME_HOUR.exec(after);
  return m ? { time: hm(m[1], '00') } : null;
}

/* ---------- Рік, якого не вказано ---------- */
// Анонс рідко випереджає подію більш ніж на п’ять місяців, тому «5 січня» в грудневій новині — це наступний рік,
// а «1 жовтня» в ній самій — уже минула дата. У січні навпаки: «30 грудня» — це торік.
function guessDay(day, month, year, ref) {
  if (year) return T.makeDay(year.length === 2 ? 2000 + +year : +year, month, +day);
  const y = +ref.slice(0, 4);
  const [before, same, next] = [y - 1, y, y + 1].map((v) => T.makeDay(v, month, +day));
  if (next && T.daysBetween(ref, next) <= 150) return next;
  if (same && T.daysBetween(ref, same) > 240) return before;
  return same;
}
const monthIndex = (name) => MONTHS.indexOf(name.toLowerCase()) + 1;

function toDates(kind, m, ref) {
  const at = (d, mon, y) => guessDay(d, typeof mon === 'number' ? mon : monthIndex(mon), y, ref);
  switch (kind) {
    case 'months': {
      const end = at(m[5], m[6], m[7]);
      const start = at(m[1], m[2], m[3] || (end && m[7] && monthIndex(m[2]) <= monthIndex(m[6]) ? m[7] : undefined));
      const time = m[4] && hm(...m[4].split(/[:.]/));
      return start && end && start <= end ? [{ kind: 'range', start, end, time }] : [];
    }
    case 'pair': {
      const days = [at(m[1], m[2], m[3]), at(m[4], m[5], m[6])].filter(Boolean);
      return days.map((day) => ({ kind: 'day', start: day, ...(days[0] < days[1] && { days }) }));
    }
    case 'days': {
      const between = m[2].match(/\d+/g) || [];
      const start = at(m[1], m[5], m[6]);
      const end = at(m[4], m[5], m[6]);
      if (!start || !end || start > end) return end ? [{ kind: 'day', start: end }] : [];
      // «5 та 26 грудня» — це окремі дні, а не проміжок
      if (/^(та|і|й|або|чи)$/i.test(m[3]) && T.daysBetween(start, end) >= between.length + 2) {
        const days = [start, ...between.map((d) => at(d, m[5], m[6])).filter(Boolean), end];
        return days.map((day) => ({ kind: 'day', start: day, days }));
      }
      return [{ kind: 'range', start, end }];
    }
    case 'numeric': {
      const start = at(m[1], +m[2], m[3]);
      const end = m[4] && at(m[4], +m[5], m[6]);
      if (!start) return [];
      return [end && end > start ? { kind: 'range', start, end } : { kind: 'day', start }];
    }
    case 'short': {
      const start = +m[2] >= 1 && +m[2] <= 12 ? at(m[1], +m[2]) : null;
      return start ? [{ kind: 'day', start }] : [];
    }
    case 'monthEnd': {
      const name = m[1].toLowerCase();
      const month = name === 'року' ? 12 : name === 'місяця' ? +ref.slice(5, 7) : monthIndex(name);
      const first = guessDay(1, month, undefined, ref);
      const next = month === 12 ? T.makeDay(+first.slice(0, 4) + 1, 1, 1) : T.makeDay(+first.slice(0, 4), month + 1, 1);
      return [{ kind: 'until', start: T.addDays(next, -1) }];
    }
    case 'relative':
      return [{ kind: 'day', start: T.addDays(ref, ['сьогодні', 'завтра', 'післязавтра'].indexOf(m[1].toLowerCase())), vague: 1 }];
    case 'weekday': {
      const wd = WEEKDAYS.findIndex((forms) => forms.includes(m[1].toLowerCase()));
      return [{ kind: 'day', start: T.addDays(ref, (wd - T.weekdayOf(ref) + 7) % 7), vague: 2 }];
    }
    default: {
      const start = at(m[1], m[2], m[3]);
      return start ? [{ kind, start }] : [];
    }
  }
}

// Усі дати в тексті за порядком появи; ref — день публікації, від нього рахуємо рік і «завтра»
function findDates(raw, ref) {
  const text = clean(raw);
  const hits = [];
  for (const { kind, re } of PATTERNS) {
    for (const m of text.matchAll(re)) {
      const from = m.index;
      const to = from + m[0].length;
      if (hits.some((h) => from < h.to && to > h.from)) continue; // точніший шаблон уже знайшов цю дату
      hits.push({ from, to, dates: toDates(kind, m, ref) });
    }
  }
  hits.sort((a, b) => a.from - b.from);
  return hits.flatMap((h, i) => {
    const next = i + 1 < hits.length ? hits[i + 1].from : text.length;
    const near = timeNear(text, h.to, Math.min(next, h.to + 140));
    const before = near ? null : TIME_BEFORE.exec(text.slice(Math.max(i ? hits[i - 1].to : 0, h.from - 45), h.from));
    const time = near || (before ? { time: hm(before[1], before[2] || '00') } : {});
    return h.dates.map((d) => ({ ...d, ...(d.time ? {} : time), index: h.from }));
  });
}

/* ---------- Котра з дат — дата події ---------- */
const EVENT_WORDS = /(?:працю|ді|прийма)\p{L}{0,2}тим|розігр|розіграш|перемож|визнач|відбуд(?:е|у)ться|запрош|провед|пройде|проход|розпоч|старту|чека|збира|трива|організ|влашт|плану|покаж|зіграють|виступ|зустріч|коли|дата|початок|з\p{L}*ди|долуч/iu;
const REPORT_WORDS = /повідом|розпові|зазнач|йдеться|опублік|оприлюдн|написа|поділил/iu;
const HISTORY_WORDS = /народи|загину|помер|роковин|років тому|рок[иу] тому|заснован|започатк|вперше|торік|минул/iu;

function pickDate({ title = '', text = '' }, ref) {
  const head = clean(title);
  const body = clean(text);
  const score = (c, source, inTitle) => {
    const around = source.slice(Math.max(0, c.index - 90), c.index + 90);
    const gap = T.daysBetween(ref, c.end || c.start);
    let s = inTitle ? 4 : 0;
    s += gap >= 0 ? 3 : gap >= -1 ? 1 : -3;
    if (EVENT_WORDS.test(around)) s += 2;
    if (REPORT_WORDS.test(around)) s -= 2;
    if (HISTORY_WORDS.test(around)) s -= 3;
    if (c.time) s += 1;
    if (c.kind === 'until') s -= 1;
    return s - (c.vague || 0) - Math.min(c.index / 1500, 1.5);
  };
  const all = [
    ...findDates(head, ref).map((c) => ({ ...c, score: score(c, head, true) })),
    ...findDates(body, ref).map((c) => ({ ...c, score: score(c, body, false) }))
  ].sort((a, b) => b.score - a.score);
  // «Сьогодні представляємо лот, розіграш – 20 грудня»: названа дата надійніша за «сьогодні» чи «в суботу»
  const named = all.find((c) => !c.vague && c.score >= 1 && (c.end || c.start) >= ref);
  const best = all[0] && all[0].vague && named ? named : all[0];
  if (!best || best.score < 1) return null;
  if (!best.time) {
    // Той самий день може бути згаданий ще раз уже з часом; або час названо окремо: «з 8:00 до 12:00», «Початок о 18:00»
    const twin = all.find((c) => c.time && c.start === best.start);
    const hours = TIME_RANGE.exec(body);
    const label = TIME_LABEL.exec(body);
    if (twin) Object.assign(best, { time: twin.time, timeEnd: twin.timeEnd });
    else if (hours) Object.assign(best, { time: hm(hours[1], hours[2]), timeEnd: hm(hours[3], hours[4]) });
    else if (label) best.time = hm(label[1], label[2]);
  }
  // «Відкриття 8 жовтня о 17:30», а далі «виставка триватиме 8–26 жовтня»: беремо весь проміжок
  const range = best.kind !== 'range' && all.find((c) => c.kind === 'range' && c.start === best.start && c.end > c.start);
  return range ? { ...range, time: best.time || range.time, timeEnd: range.timeEnd } : best;
}

module.exports = { findDates, pickDate, MONTHS };
