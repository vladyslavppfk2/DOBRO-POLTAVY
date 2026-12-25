const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./load.js');

const { DP, DP_CONFIG: CONFIG, DP_SAVED: SAVED } = load(['js/config.js', 'js/utils.js', 'js/events.js', 'js/saved.js']);
const cats = new Set(CONFIG.categories.map((c) => c.id));

describe('Збережена копія (js/saved.js)', () => {
  test('сторінка приймає всі акції', () =>
    assert.equal(DP.events.prepare(SAVED.events, CONFIG.categories).length, SAVED.events.length));
  test('id унікальні й придатні для адреси сторінки', () => {
    const ids = SAVED.events.map((e) => e.id);
    assert.equal(new Set(ids).size, ids.length);
    ids.forEach((id) => assert.match(id, /^[a-z0-9-]+$/));
  });
  test('у кожної акції є назва, місце, відома категорія та джерело з https-адресою', () => {
    SAVED.events.forEach((e) => {
      ['title', 'venue', 'organizer', 'price', 'summary'].forEach((k) => assert.ok(e[k], `${e.id}: ${k}`));
      assert.ok(cats.has(e.category), e.id);
      assert.ok(e.sources.length, e.id);
      e.sources.forEach((s) => assert.equal(new URL(s.url).protocol, 'https:', e.id));
    });
  });
});
