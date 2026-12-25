/*
 * Завантажує модулі сайту в ізольоване середовище (node:vm) — без браузера.
 * Скрипти сайту звичайні (не ES-модулі) і працюють через window, тому даємо їм «порожнє» window.
 * У списку файлів може бути функція: вона отримує window і підмінює дані між завантаженнями.
 */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');

const ROOT = path.join(__dirname, '..', 'public');

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => { data.set(k, String(v)); },
    dump: () => Object.fromEntries(data)
  };
}

function load(files, { now, storage = memoryStorage(), ...globals } = {}) {
  const sandbox = { console, URL, setTimeout, clearTimeout, localStorage: storage, ...globals };
  sandbox.window = sandbox;
  if (now) sandbox.DP_NOW = now;
  vm.createContext(sandbox);
  for (const file of files) {
    if (typeof file === 'function') { file(sandbox); continue; }
    const full = path.join(ROOT, file);
    vm.runInContext(fs.readFileSync(full, 'utf8'), sandbox, { filename: pathToFileURL(full).href });
  }
  return sandbox;
}

// Об’єкти з іншого контексту мають інші прототипи — для порівняння приводимо до звичайних
const plain = (v) => JSON.parse(JSON.stringify(v));

module.exports = { load, memoryStorage, plain };
