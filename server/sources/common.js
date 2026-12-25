/* Спільне для джерел: кілька сторінок одного сайту й дата публікації з картки. */
const { feed } = require('../html');
const { findDates } = require('../dates');

// Збирає результати кількох завдань. Сайт вважаємо недоступним, лише якщо не спрацювало жодне
async function allOf(jobs) {
  const results = await Promise.allSettled(jobs);
  const good = results.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  if (!good.length) throw results[0].reason;
  return good.flat();
}

// Записи без повторів: той самий анонс може бути і в стрічці, і в рубриці. Чого немає в одному записі, беремо з іншого
function unique(items) {
  const byUrl = new Map();
  for (const x of items) {
    const key = x.url.replace(/\/+$/, '');
    const known = byUrl.get(key);
    if (!known) { byUrl.set(key, { ...x }); continue; }
    for (const [key, value] of Object.entries(x)) known[key] = known[key] || value;
  }
  return [...byUrl.values()];
}

// Дати картки, крім заголовка. Число й час можуть стояти в різних елементах, тому дивимося і на сусідні
function datesOf(card, today) {
  return card.pieces.flatMap((piece, i) => {
    if (piece === card.title || !findDates(piece, today).length) return [];
    const next = card.pieces.slice(i + 1, i + 3).filter((x) => x !== card.title && x.length < 20);
    return findDates([piece, ...next].join(' '), today).slice(0, 1);
  });
}
// Дата публікації («22.12.2026, 22:58») → «2026-12-22T22:58»: остання в картці й не пізніша за сьогодні
function stampOf(card, today) {
  const d = datesOf(card, today).filter((x) => x.kind === 'day' && !x.vague && x.start <= today).pop();
  return d ? `${d.start}T${d.time || '12:00'}` : null;
}

// Найдовший текст картки, крім заголовка: короткий опис
const leadOf = (card) => card.pieces.filter((p) => p !== card.title && p.length > 40).join(' ');

// Стрічка RSS. Якщо в ній повний текст, сторінку новини можна не відкривати
const FULL = 600;
const readFeed = async (page, url, must = false) => feed(await page(url)).map((x) => ({
  title: x.title, url: x.url, published: x.published, lead: x.lead, must,
  text: x.text.length >= FULL ? x.text : undefined
}));

module.exports = { allOf, unique, datesOf, stampOf, leadOf, readFeed };
