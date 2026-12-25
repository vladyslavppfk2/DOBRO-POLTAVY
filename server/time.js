/*
 * Київський час у вигляді рядків: день — «2026-12-27», мить — «2026-12-27T18:00».
 * Такі рядки можна порівнювати знаками < і >, а результат не залежить від часового поясу сервера.
 */
const DAY = 864e5;
const pad = (n) => String(n).padStart(2, '0');

const FORMAT = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Kyiv', hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
});

// Мить (Date або мітка часу) → київські дата й час
function kyiv(date) {
  const p = Object.fromEntries(FORMAT.formatToParts(date).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

const dayNumber = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / DAY;
const fromDayNumber = (n) => new Date(n * DAY).toISOString().slice(0, 10);
const dayOf = (s) => s.slice(0, 10);
const addDays = (s, n) => fromDayNumber(dayNumber(s) + n);
const daysBetween = (a, b) => dayNumber(b) - dayNumber(a);
const weekdayOf = (s) => new Date(dayNumber(s) * DAY).getUTCDay(); // 0 — неділя

// Рік, місяць (1–12) і число → «2026-12-27»; null, якщо такого дня немає
function makeDay(year, month, day) {
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day
    ? `${year}-${pad(month)}-${pad(day)}` : null;
}

module.exports = { kyiv, dayOf, addDays, daysBetween, weekdayOf, makeDay, pad };
