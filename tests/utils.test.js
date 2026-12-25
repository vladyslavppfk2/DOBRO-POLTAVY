const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { load, memoryStorage, plain } = require('./load.js');

const U = load(['js/utils.js']).DP.util;
const d = (s) => U.parseWall(s);

describe('Дати', () => {
  test('parseWall читає дату без зсуву через UTC', () => {
    const x = d('2026-12-19T14:05');
    assert.deepEqual([x.getFullYear(), x.getMonth(), x.getDate(), x.getHours(), x.getMinutes()], [2026, 11, 19, 14, 5]);
    assert.equal(d('2026-12-19').getHours(), 0);
  });
  test('parseWall повертає null для неправильного рядка', () => {
    for (const bad of ['', null, undefined, '19.12.2026', 'завтра']) assert.equal(d(bad), null);
  });
  test('kyivNow показує київський час узимку (UTC+2) і влітку (UTC+3)', () => {
    const at = (utc) => {
      const Fixed = class extends Date { constructor(...a) { super(...(a.length ? a : [utc])); } };
      const u = load(['js/utils.js'], { Date: Fixed }).DP.util;
      const k = u.kyivNow();
      return `${u.ymd(k)} ${u.time(k)}`;
    };
    assert.equal(at('2026-12-15T22:30:00Z'), '2026-12-16 0:30');
    assert.equal(at('2026-07-01T10:00:00Z'), '2026-07-01 13:00');
  });
  test('addMonths не перескакує через короткий місяць', () => {
    assert.equal(U.ymd(U.addMonths(d('2027-01-31'), 1)), '2027-02-28');
    assert.equal(U.ymd(U.addMonths(d('2026-12-15'), 3)), '2027-03-15');
  });
  test('dayDiff рахує календарні дні, також через перехід на літній час', () => {
    assert.equal(U.dayDiff(d('2026-12-15T23:59'), d('2026-12-16T00:01')), 1);
    assert.equal(U.dayDiff(d('2027-03-27'), d('2027-03-29')), 2);
  });
});

describe('Форматування українською', () => {
  test('множина: 1 акція, 2 акції, 5 акцій, 11 акцій, 21 акція', () => {
    const f = (n) => U.plural(n, 'акція', 'акції', 'акцій');
    assert.deepEqual([0, 1, 2, 4, 5, 11, 12, 14, 21, 22, 25, 111].map(f),
      ['акцій', 'акція', 'акції', 'акції', 'акцій', 'акцій', 'акцій', 'акцій', 'акція', 'акції', 'акцій', 'акцій']);
  });
  test('прийменник «о» та «об» перед годиною', () => {
    assert.equal(U.at(d('2026-12-19T14:00')), 'о 14:00');
    assert.equal(U.at(d('2026-12-19T11:30')), 'об 11:30');
  });
  test('проміжок дат: один місяць, різні місяці, різні роки', () => {
    const now = d('2026-12-15');
    assert.equal(U.range(d('2026-12-12'), d('2026-12-27'), now), '12–27 грудня');
    assert.equal(U.range(d('2026-11-25'), d('2026-12-31'), now), '25 листопада – 31 грудня');
    assert.equal(U.range(d('2026-12-28'), d('2027-01-05'), now), '28 грудня 2026 – 5 січня 2027');
  });
  test('скорочені суми, зокрема на межі тисяч і мільйона', () => {
    const f = (n) => U.compact(n).replace('\u00a0', ' ');
    assert.deepEqual([950, 107000, 999499, 999500, 999999, 1000000, 1250000].map(f),
      ['950', '107 тис.', '999 тис.', '1 млн', '1 млн', '1 млн', '1,3 млн']);
  });
});

describe('Пошук', () => {
  const found = (q, text) => U.tokens(q).every((t) => U.norm(text).includes(t));
  test('різні форми слова знаходять одну акцію', () => {
    assert.ok(found('ярмарки', 'Крафтовий ярмарок'));
    assert.ok(found('ДОНОРИ', 'Донорство крові'));
    assert.ok(found("солом'яний", 'Різдвяний солом’яний павук'));
    assert.ok(!found('концерт', 'Крафтовий ярмарок'));
  });
  test('highlight позначає збіг і зберігає регістр', () => {
    assert.equal(U.highlight('Донорство крові', U.tokens('донор')), '<mark>Донор</mark>ство крові');
  });
  test('highlight та esc знешкоджують HTML', () => {
    assert.equal(U.highlight('<img src=x> збір', U.tokens('збір')), '&lt;img src=x&gt; <mark>збір</mark>');
    assert.equal(U.esc(`"a" & 'b'`), '&quot;a&quot; &amp; &#39;b&#39;');
  });
});

describe('Сховище', () => {
  test('store читає записане й повертає запасне значення для пошкоджених даних', () => {
    const s = load(['js/utils.js'], { storage: memoryStorage({ bad: '{oops' }) }).DP.util.store;
    s.set('ids', ['a', 'b']);
    assert.deepEqual(plain(s.get('ids', [])), ['a', 'b']);
    assert.equal(s.get('bad', 'запасне'), 'запасне');
  });
  test('store не падає, якщо localStorage заборонено', () => {
    const denied = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
    const s = load(['js/utils.js'], { storage: denied }).DP.util.store;
    assert.doesNotThrow(() => s.set('x', 1));
    assert.equal(s.get('x', 0), 0);
  });
});
