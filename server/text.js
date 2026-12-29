/* Дрібні операції з текстом, спільні для всіх парсерів. */

// Однакові пробіли, тире й апострофи: далі шаблони простіші
const clean = (s) => String(s || '')
  .replace(/\u00ad|\u200b|\ufeff/g, '')
  .replace(/[\u00a0\u2000-\u200a\u202f]/g, ' ')
  .replace(/[‐‑‒–—―−]/g, '–')
  .replace(/[ʼ’'`´]/g, '’')
  .replace(/[ \t]+/g, ' ')
  .replace(/ *\n+ */g, '\n')
  .trim();

// Короткий уривок: цілі речення, поки вміщаються, інакше — обрізання по слову
function snippet(text, max = 220) {
  const s = clean(text).replace(/\n/g, ' ');
  if (s.length <= max) return s;
  const cut = s.slice(0, max + 1);
  const stop = Math.max(...['. ', '! ', '? ', '… '].map((x) => cut.lastIndexOf(x)));
  if (stop > max * 0.45) return cut.slice(0, stop + 1);
  return `${cut.slice(0, cut.lastIndexOf(' ')).replace(/[\s,;:–]+$/, '')}…`;
}

// "Листопад" і “Листопад” → «Листопад»
const quotes = (s) => s.replace(/"([^"\n]+)"/g, '«$1»').replace(/[“„]([^“”\n]+)[”“]/g, '«$1»');

const capital = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

// Лише http(s): посилання з чужих сайтів потрапляють на сторінку
function webUrl(href, base) {
  try {
    const u = new URL(href, base);
    u.hash = '';
    return /^https?:$/.test(u.protocol) ? u.href : null;
  } catch {
    return null;
  }
}

// Сторінка, де переказують гроші на збір
const isJar = (url) => /^https:\/\/send\.monobank\.ua\//.test(url);

module.exports = { clean, snippet, quotes, capital, webUrl, isJar };
