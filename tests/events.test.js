const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./load.js');

const { DP } = load(['js/utils.js', 'js/events.js']);
const { util: U, events: EV } = DP;
const at = (s) => U.parseWall(s);
const NOW = at('2026-12-15T13:00');

const data = {
  categories: [
    { id: 'fund', label: 'Збір коштів', one: 'Збір коштів' },
    { id: 'culture', label: 'Культура', one: 'Культура' }
  ],
  events: [
    { id: 'later', title: 'Концерт', category: 'culture', start: '2026-12-20T18:00', end: '2026-12-20T20:00' },
    { id: 'live', title: 'Збір на авто', category: 'fund', start: '2026-11-27T00:00', openEnded: true },
    { id: 'past', title: 'Вечорниці', category: 'culture', start: '2026-11-29T00:00', timeTBA: true },
    { id: 'evening', title: 'Ярмарок', category: 'culture', start: '2026-12-15T18:00', tags: ['подарунки'] },
    { id: 'bad-category', title: '?', category: 'nope', start: '2026-12-16T10:00' },
    { id: 'bad-dates', title: '?', category: 'fund', start: '2026-12-16T10:00', end: '2026-12-15T10:00' }
  ]
};
const events = EV.prepare(data.events, data.categories);
const byId = Object.fromEntries(events.map((e) => [e.id, e]));
const ids = (list) => Array.from(list, (e) => e.id);
const pick = (period, extra = {}, from, to) =>
  EV.select(events, { win: EV.windowFor(period, NOW, from, to), ...extra });

describe('Підготовка даних', () => {
  test('відкидає записи з невідомою категорією або датами навпаки та сортує за початком', () => {
    assert.deepEqual(ids(events), ['live', 'past', 'evening', 'later']);
  });
  test('визначає завершення, коли його не вказано', () => {
    assert.equal(byId.live.end.getFullYear(), 9999);
    assert.equal(U.time(byId.past.end), '23:59');
    assert.equal(U.time(byId.evening.end), '21:00');
    assert.equal(byId.evening.endKnown, false);
  });
});

describe('Періоди', () => {
  const win = (p, now = NOW) => {
    const w = EV.windowFor(p, now);
    return `${U.ymd(w.start)}..${U.ymd(w.end)}`;
  };
  test('тиждень — 7 днів разом із сьогоднішнім', () => assert.equal(win('week'), '2026-12-15..2026-12-21'));
  test('місяць, квартал і пів року', () => {
    assert.equal(win('month'), '2026-12-15..2027-01-14');
    assert.equal(win('quarter'), '2026-12-15..2027-03-14');
    assert.equal(win('half'), '2026-12-15..2027-06-14');
  });
  test('місяць від 31 січня не виходить за межі лютого', () =>
    assert.equal(win('month', at('2027-01-31T09:00')), '2027-01-31..2027-02-27'));
  test('свої дати охоплюють перший і останній день повністю', () => {
    const w = EV.windowFor('custom', NOW, at('2026-12-19'), at('2026-12-20'));
    assert.equal(`${U.time(w.start)}–${U.time(w.end)}`, '0:00–23:59');
  });
});

describe('Відбір акцій', () => {
  test('«Зараз» показує поточні й сьогоднішні акції, але не минулі', () =>
    assert.deepEqual(ids(pick('now').list), ['live', 'evening']));
  test('багатоденна акція потрапляє в кожен період, з яким перетинається', () => {
    assert.deepEqual(ids(pick('week').list), ['live', 'evening', 'later']);
    assert.deepEqual(ids(pick('custom', {}, at('2026-11-29'), at('2026-11-30')).list), ['live', 'past']);
  });
  test('пошук шукає і в тегах; усі слова запиту обов’язкові', () => {
    assert.deepEqual(ids(pick('week', { toks: U.tokens('подарунок') }).list), ['evening']);
    assert.deepEqual(ids(pick('week', { toks: U.tokens('ярмарок концерт') }).list), []);
  });
  test('категорії звужують список, а лічильники рахуються до цього', () => {
    const r = pick('week', { cats: new Set(['fund']) });
    assert.deepEqual(ids(r.list), ['live']);
    assert.equal(r.counts.culture, 2);
  });
  test('«Збережені» не залежать від періоду', () =>
    assert.deepEqual(ids(pick('now', { ids: new Set(['past', 'later']) }).list), ['past', 'later']));
});

describe('Статус', () => {
  const st = (id, now) => EV.status(byId[id], at(now)).text;
  test('майбутня акція', () => {
    assert.equal(st('later', '2026-12-15T13:00'), 'Через 5 днів');
    assert.equal(st('later', '2026-12-19T13:00'), 'Завтра о 18:00');
    assert.equal(st('later', '2026-12-20T09:00'), 'Сьогодні о 18:00');
    assert.equal(st('later', '2026-11-29T09:00'), 'Через 3 тижні');
  });
  test('акція триває', () => {
    assert.equal(st('later', '2026-12-20T19:00'), 'Триває до 20:00');
    assert.equal(st('live', '2026-12-15T13:00'), 'Збір триває');
    assert.equal(st('evening', '2026-12-15T19:00'), 'Розпочалося о 18:00');
  });
  test('багатоденна акція: скільки днів лишилося', () => {
    const [e] = EV.prepare([{ id: 'drive', title: 'Донорство', category: 'fund', start: '2026-12-06T08:00', end: '2026-12-31T14:00' }], data.categories);
    const left = (now) => EV.status(e, at(now)).text;
    assert.equal(left('2026-12-15T13:00'), 'Триває, ще 16 днів');
    assert.equal(left('2026-12-30T13:00'), 'Триває, завершується завтра');
    assert.equal(left('2026-12-31T13:00'), 'Триває, завершується сьогодні');
    assert.equal(left('2026-09-01T13:00'), 'Через 3 місяці');
  });
  test('завершена акція і невідомий час', () => {
    assert.equal(st('later', '2026-12-20T20:01'), 'Завершено');
    assert.equal(st('past', '2026-11-28T12:00'), 'Завтра');
    assert.equal(st('past', '2026-11-29T12:00'), 'Сьогодні');
  });
  test('закрита акція завершена, навіть якщо коли саме — невідомо; у «Усіх» вона є, у «Зараз» — ні', () => {
    const [e] = EV.prepare([{ id: 'done', title: 'Ярмарок', category: 'fund', start: '2026-12-13T00:00', undated: true, closed: true }], data.categories);
    const now = at('2026-12-15T13:00');
    assert.equal(EV.status(e, now).text, 'Завершено');
    assert.ok(EV.isOver(e, now) && EV.overlaps(e, EV.windowFor('all', now)) && !EV.overlaps(e, EV.windowFor('now', now)));
  });
  test('постійна акція триває в будь-якому періоді, хоч би коли її додали', () => {
    const [e] = EV.prepare([{ id: 'blood', title: 'Донорство', category: 'fund', start: '2026-12-01T00:00', openEnded: true, permanent: true }], data.categories);
    assert.equal(EV.status(e, at('2026-12-15T13:00')).text, 'Триває постійно');
    assert.ok(EV.overlaps(e, EV.windowFor('custom', at('2026-12-15T13:00'), at('2026-11-02T00:00'), at('2026-11-03T00:00'))));
  });
  test('акція без точної дати або без дати завершення показується два місяці', () => {
    const [appeal, fair] = EV.prepare([
      { id: 'appeal', title: 'Збір на пікап', category: 'fund', start: '2026-12-10T00:00', undated: true },
      { id: 'fair', title: 'Ярмарок', category: 'fund', start: '2026-12-12T10:00', since: true }
    ], data.categories);
    const text = (e, now) => EV.status(e, at(now)).text;
    assert.equal(text(appeal, '2026-12-15T13:00'), 'Оголошено 10 грудня');
    assert.equal(text(fair, '2026-12-15T13:00'), 'Триває з 12 грудня');
    assert.equal(U.ymd(appeal.end), '2027-02-08');
    assert.equal(text(appeal, '2027-02-09T00:01'), 'Завершено');
  });
});
