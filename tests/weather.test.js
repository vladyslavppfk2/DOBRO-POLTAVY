const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { load, memoryStorage } = require('./load.js');

// Власний збережений прогноз, щоб тести не залежали від того, який зараз записано в js/config.js
const SNAPSHOT = {
  fetched: '2026-12-16T23:34', source: null,
  current: { time: '2026-12-16T23:34', temp: -5.6, code: 3, isDay: false },
  days: [16, 17, 18, 19, 20, 21, 22, 23].map((d) => ({ date: `2026-12-${d}`, code: 3, max: d - 19, min: d - 23, pop: 15 }))
};
const FILES = ['js/config.js', (window) => { window.DP_CONFIG.weather.snapshot = SNAPSHOT; }, 'js/utils.js', 'js/icons.js', 'js/weather.js'];

// Мінімальна імітація сторінки: рівно ті елементи й методи, які використовує js/weather.js
function fakePage() {
  const make = () => ({
    dataset: {}, textContent: '', innerHTML: '',
    append(...parts) { this.textContent += parts.map((p) => (typeof p === 'string' ? p : p.textContent)).join(''); }
  });
  const els = Object.fromEntries(['wx', 'wxIcon', 'wxTemp', 'wxDesc', 'wxMore', 'wxMeta', 'wxDays'].map((id) => [id, make()]));
  return { els, document: { getElementById: (id) => els[id] || null, createElement: make, addEventListener() {}, visibilityState: 'visible' } };
}

// Відповідь у форматі Open-Meteo
const API_RESPONSE = {
  current: { time: '2026-12-17T13:00', temperature_2m: -3.4, apparent_temperature: -8.1, relative_humidity_2m: 86, weather_code: 73, wind_speed_10m: 4.6, is_day: 1 },
  daily: {
    time: ['2026-12-17', '2026-12-18', '2026-12-19'],
    weather_code: [73, 3, 0],
    temperature_2m_max: [-2.6, 0.2, 4.6],
    temperature_2m_min: [-7, -5.2, 1.4],
    precipitation_probability_max: [80, 20, null]
  }
};

async function run({ now, fetch, storage = memoryStorage() }) {
  const { els, document } = fakePage();
  const calls = [];
  load(FILES, {
    now, storage, document, AbortController,
    setInterval() {},
    fetch: (url) => { calls.push(url); return fetch(); }
  });
  await new Promise((done) => { setTimeout(done, 20); });
  const days = [...els.wxDays.innerHTML.matchAll(/class="wx-d">([^<]+)</g)].map((m) => m[1]);
  return { els, days, calls, storage };
}
const online = async () => ({ ok: true, json: async () => API_RESPONSE });
const offline = async () => { throw new TypeError('Failed to fetch'); };

describe('Погода', () => {
  test('живий прогноз: температура, опис, вітер і підпис джерела', async () => {
    const { els, days, calls } = await run({ now: '2026-12-17T13:05', fetch: online });
    assert.equal(calls.length, 1);
    assert.match(calls[0], /latitude=49\.5892&longitude=34\.5537/);
    assert.equal(els.wxTemp.textContent, '−3°');
    assert.equal(els.wxDesc.textContent, 'Сніг');
    assert.equal(els.wxMore.textContent, 'Відчувається як −8°, вітер 5 м/с, вологість 86%');
    assert.match(els.wxMeta.textContent, /^Оновлено о 13:05\. Дані Open-Meteo$/);
    assert.deepEqual(days, ['Сьогодні', 'Завтра', 'Сб']);
    assert.match(els.wxDays.innerHTML, /80%/);
    assert.doesNotMatch(els.wxDays.innerHTML, /20%/);
  });
  test('свіжий прогноз береться зі сховища без нового запиту', async () => {
    const first = await run({ now: '2026-12-17T13:05', fetch: online });
    const second = await run({ now: '2026-12-17T13:20', fetch: online, storage: first.storage });
    const third = await run({ now: '2026-12-17T13:50', fetch: online, storage: first.storage });
    assert.deepEqual([second.calls.length, third.calls.length], [0, 1]);
  });
  test('без зв’язку показується збережений прогноз із датою, минулі дні приховано', async () => {
    const { els, days } = await run({ now: '2026-12-17T10:00', fetch: offline });
    assert.equal(els.wx.dataset.state, 'ready');
    assert.equal(els.wxMeta.textContent, 'Прогноз станом на 16 грудня, 23:34');
    assert.equal(days.length, 7);
    assert.equal(days[0], 'Сьогодні');
  });
  test('застарілий прогноз не показується', async () => {
    const { els, days } = await run({ now: '2026-12-27T12:00', fetch: offline });
    assert.equal(els.wx.dataset.state, 'empty');
    assert.equal(els.wxDesc.textContent, 'Прогноз зараз недоступний');
    assert.equal(days.length, 0);
  });
  test('помилка сервера не ламає сторінку', async () => {
    const { els } = await run({ now: '2026-12-17T13:05', fetch: async () => ({ ok: false, status: 503 }) });
    assert.equal(els.wx.dataset.state, 'ready');
  });
});
