/*
 * Запуск: npm start (або start.bat у Windows), далі сторінка відкриється сама: http://localhost:3000
 * Для хостингу порт береться зі змінної середовища PORT.
 */
if (Number(process.versions.node.split('.')[0]) < 20) {
  console.error(`Потрібен Node.js 20 або новіший, а встановлено ${process.versions.node}. Завантажте свіжу версію: https://nodejs.org`);
  process.exit(1);
}

const path = require('node:path');
const { spawn } = require('node:child_process');
const sources = require('./sources');
const { createWeb } = require('./web');
const { createAggregator } = require('./aggregator');
const { createServer } = require('./app');

const HOSTED = Boolean(process.env.PORT); // на хостингу порт задають ззовні
const HOST = HOSTED ? '0.0.0.0' : '127.0.0.1'; // на своєму комп’ютері сервер видно лише з нього самого
let port = Number(process.env.PORT) || 3000;

const aggregator = createAggregator({
  sources,
  web: createWeb(),
  cacheFile: path.join(__dirname, '..', 'cache', 'events.json'),
  onError: (source, err) => console.error(`[${source.name}]`, err)
});
const server = createServer(aggregator);

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE' && !HOSTED && port < 3010) { // порт зайнятий іншою програмою — беремо наступний
    port += 1;
    server.listen(port, HOST);
    return;
  }
  console.error('Сервер не запустився:', err.message);
  process.exit(1);
});
server.on('listening', () => {
  const url = `http://localhost:${port}`;
  console.log(`Добро Полтави: ${url}\nЗбираю акції із ${sources.length} джерел. Щоб зупинити сервер, натисніть Ctrl+C.`);
  if (process.argv.includes('--open') && !HOSTED) openBrowser(url);
  report();
  setInterval(report, 5 * 60e3); // щойно даним виповниться пів години, збір почнеться сам
});
server.listen(port, HOST);

function report() {
  aggregator.refresh()?.then(() => {
    const s = aggregator.snapshot();
    const failed = s.sources.filter((x) => x.state === 'error');
    console.log(`${(s.updated || s.sources[0].checked).slice(11)} Акцій: ${s.events.length}, джерел відповіло: ${s.sources.length - failed.length} із ${s.sources.length}`);
    failed.forEach((x) => console.log(`      ${x.name}: ${x.error}`));
  });
}

function openBrowser(url) {
  const [cmd, args] = { win32: ['cmd', ['/c', 'start', '', url]], darwin: ['open', [url]] }[process.platform] || ['xdg-open', [url]];
  spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}
