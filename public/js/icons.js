/*
 * Іконки.
 *  - icon(name)   — звичайні лінійні іконки інтерфейсу (календар, мітка на мапі тощо);
 *  - stitch(name) — «вишиті» емблеми категорій: кожна клітинка схеми стає хрестиком.
 *  - weather(name, label) — «вишиті» погодні значки (сонце, хмара, дощ, сніг…).
 */
(() => {
  'use strict';

  const LINE = {
    cal: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    calPlus: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4M12 12.8v5M9.5 15.3h5"/>',
    pin: '<path d="M12 21s-6.5-5.8-6.5-11a6.5 6.5 0 0 1 13 0c0 5.2-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
    globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.5 3.5 5.3 3.5 8.5s-1.1 6-3.5 8.5c-2.4-2.5-3.5-5.3-3.5-8.5s1.1-6 3.5-8.5z"/>',
    org: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 19.5c1.3-3.4 3.9-5.2 7-5.2s5.7 1.8 7 5.2"/>',
    ticket: '<path d="M4 7.5h16v3a1.5 1.5 0 0 0 0 3v3H4v-3a1.5 1.5 0 0 0 0-3z"/><path d="M14.5 8.5v1.5M14.5 11.2v1.6M14.5 14v1.5"/>',
    close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
    route: '<circle cx="6" cy="18" r="2"/><circle cx="18" cy="6" r="2"/><path d="M8 18h7.5a3 3 0 0 0 0-6h-7a3 3 0 0 1 0-6H16"/>',
    copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5"/>',
    star: '<path d="M12 3.8l2.5 5.1 5.6.8-4 3.9 1 5.6-5.1-2.7-5 2.7 1-5.6-4.1-3.9 5.6-.8z"/>',
    link: '<path d="M14 4.5h5.5V10M19.5 4.5L11 13"/><path d="M17 13.5v4.5A1.5 1.5 0 0 1 15.5 19.5h-9A1.5 1.5 0 0 1 5 18V9a1.5 1.5 0 0 1 1.5-1.5H11"/>'
  };

  const icon = (name) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${LINE[name] || ''}</svg>`;

  // Схеми вишивки: X — стібок, крапка — порожня клітинка
  const SCHEMES = {
    heart:   ['.XX.XX.', 'XXXXXXX', 'XXXXXXX', 'XXXXXXX', '.XXXXX.', '..XXX..', '...X...'],
    drop:    ['...X...', '..XXX..', '..XXX..', '.XXXXX.', '.XXXXX.', '.XXXXX.', '..XXX..'],
    stall:   ['XXXXXXX', 'XXXXXXX', 'X.X.X.X', '.X...X.', '.X...X.', '.XXXXX.', '.X...X.'],
    note:    ['.......', '..XXXXX', '..X...X', '..X...X', 'XXX.XXX', 'XXX.XXX', '.......'],
    medal:   ['X.....X', '.X...X.', '..X.X..', '..XXX..', '.XXXXX.', '.XXXXX.', '..XXX..'],
    paw:     ['..X.X..', '..X.X..', 'X.....X', 'X.XXX.X', '.XXXXX.', '.XXXXX.', '..XXX..'],
    balloon: ['..XXX..', '.XXXXX.', '.XXXXX.', '.XXXXX.', '..XXX..', '...X...', '....X..'],
    people:  ['.X...X.', '.......', 'XXX.XXX', 'XXX.XXX', 'XXX.XXX', '.X...X.', '.X...X.'],
    box:     ['XXXXXXX', 'X..X..X', 'XXXXXXX', 'X.....X', 'X.....X', 'X.....X', 'XXXXXXX'],
    heartOutline: [
      '.XXX...XXX.',
      'X...X.X...X',
      'X....X....X',
      'X.........X',
      '.X.......X.',
      '..X.....X..',
      '...X...X...',
      '....X.X....',
      '.....X.....'
    ]
  };

  const cache = {};
  const r2 = (v) => +v.toFixed(2);
  // Один хрестик у клітинці (x, y): два діагональні відрізки
  function cross(x, y) {
    const k = 0.2;
    const a = r2(x + k), b = r2(x + 1 - k), c = r2(y + k), e = r2(y + 1 - k);
    return `M${a} ${c}L${b} ${e}M${b} ${c}L${a} ${e}`;
  }

  // Перетворюємо схему на SVG-шлях: кожен X — хрестик
  function stitchPath(name) {
    if (cache[name]) return cache[name];
    let d = '';
    SCHEMES[name].forEach((row, y) => {
      [...row].forEach((ch, x) => { if (ch === 'X') d += cross(x, y); });
    });
    cache[name] = d;
    return d;
  }

  /* Погодні значки 9×9, вишиті кількома нитками:
   * S — сонце, M — місяць, C — хмара, R — дощ, N — сніг, L — блискавка, F — туман */
  const WEATHER = {
    sun: ['....S....', '.S..S..S.', '..S...S..', '...SSS...', 'SS.SSS.SS', '...SSS...', '..S...S..', '.S..S..S.', '....S....'],
    moon: ['...M.....', '..M....S.', '.MM......', 'MMM......', 'MMM......', 'MMMM.....', '.MMMM....', '..MMMMM..', '...MMM...'],
    cloud: ['.........', '.........', '...CCC...', '..CCCCCC.', '.CCCCCCCC', 'CCCCCCCCC', 'CCCCCCCCC', '.CCCCCCC.', '.........'],
    partly: ['S..S..S..', '.S.S.S...', '..SSS....', 'SSSSSCC..', '..SCCCCC.', '.SCCCCCCC', 'S.CCCCCCC', '..CCCCCCC', '...CCCCC.'],
    partlyNight: ['.MM......', 'MM.......', 'MM...CC..', 'MM.CCCCC.', '.MCCCCCCC', '..CCCCCCC', '..CCCCCCC', '...CCCCC.', '.........'],
    fog: ['.........', 'FFFFFFF..', '.........', '..FFFFFFF', '.........', 'FFFFFFF..', '.........', '..FFFFFFF', '.........'],
    drizzle: ['...CCC...', '..CCCCCC.', '.CCCCCCCC', 'CCCCCCCCC', '.CCCCCCC.', '.........', '..R...R..', '.........', '....R....'],
    rain: ['...CCC...', '..CCCCCC.', '.CCCCCCCC', 'CCCCCCCCC', '.CCCCCCC.', '.........', '.R..R..R.', '.........', 'R..R..R..'],
    sleet: ['...CCC...', '..CCCCCC.', '.CCCCCCCC', 'CCCCCCCCC', '.CCCCCCC.', '.........', '.R..N..R.', '.........', 'N..R..N..'],
    snow: ['...CCC...', '..CCCCCC.', '.CCCCCCCC', 'CCCCCCCCC', '.CCCCCCC.', '.........', '.N..N..N.', '.........', 'N..N..N..'],
    storm: ['...CCC...', '..CCCCCC.', '.CCCCCCCC', 'CCCCCCCCC', '.CCCLCCC.', '...LL....', '....LL...', '....L....', '...L.....']
  };

  function weather(name, label) {
    const rows = WEATHER[name] || WEATHER.cloud;
    const key = 'wx:' + name;
    if (!cache[key]) {
      const byThread = {};
      rows.forEach((row, y) => {
        [...row].forEach((ch, x) => {
          if (ch !== '.') byThread[ch] = (byThread[ch] || '') + cross(x, y);
        });
      });
      cache[key] = Object.keys(byThread).map((t) => `<path class="t-${t}" d="${byThread[t]}"/>`).join('');
    }
    const a11y = label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"';
    return `<svg class="wx-svg" viewBox="-0.3 -0.3 9.6 9.6" ${a11y}>${cache[key]}</svg>`;
  }

  function stitch(name) {
    const rows = SCHEMES[name];
    if (!rows) return '';
    const w = rows[0].length;
    const h = rows.length;
    return `<svg viewBox="-0.3 -0.3 ${w + 0.6} ${h + 0.6}" aria-hidden="true"><path d="${stitchPath(name)}"/></svg>`;
  }

  window.DP = window.DP || {};
  window.DP.icons = { icon, stitch, weather };
})();
