const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { cards, article, feed } = require('../server/html');

const BASE = 'https://site.test/';
const ITEM = /^\/news\/[^/]+$/;
const brief = (list) => list.map((c) => [c.title, new URL(c.url).pathname]);

describe('Картки списку: розмітка різна, результат однаковий', () => {
  const want = [['Благодійний ярмарок у парку', '/news/a'], ['Вистава', '/news/b']];
  test('увесь запис — одне посилання', () => {
    const html = `<main><a href="/news/a"><h3>Благодійний ярмарок у парку</h3><p>Опис запису</p><span>22.12.2026, 16:20</span></a>
      <a href="/news/b"><h3>Вистава</h3><span>21.12.2026, 10:00</span></a><a href="/news">Усі новини</a></main>`;
    assert.deepEqual(brief(cards(html, BASE, ITEM)), want);
  });
  test('фото, назва й кнопка — окремі посилання, назва без заголовкового тега', () => {
    const row = (id, title) => `<div class="r"><a href="/news/${id}"><img src="1.jpg"></a><div>Полтава</div><a href="/news/${id}">Купити квитки</a><a href="https://www.site.test/news/${id}">${title}</a><div>23 грудня, 18:00</div></div>`;
    const html = `<section><h2>Афіша</h2><div>${row('a', 'Благодійний ярмарок у парку')}${row('b', 'Вистава')}</div></section>`;
    const list = cards(html.replace(/www\./g, ''), BASE, ITEM);
    assert.deepEqual(brief(list), want);
    assert.ok(list[0].pieces.includes('23 грудня, 18:00') && !list[0].pieces.includes('Вистава'));
  });
  test('коротка назва поруч із місцем: беремо назву, а не «Полтава, Палац дозвілля»', () => {
    const slide = (id, title, alt) => `<div><a href="/news/${id}"><img src="1.jpg" alt="${alt}"><span>Полтава, Палац дозвілля "Листопад"</span><b>${title}</b><span>від 490 грн і ще якийсь підпис</span></a></div>`;
    assert.deepEqual(brief(cards(`${slide('a', 'DREVO', 'DREVO')}${slide('b', 'Концерт гурту DIBROVA', '')}`, BASE, ITEM)), [['DREVO', '/news/a'], ['Концерт гурту DIBROVA', '/news/b']]);
  });
  test('час і лічильник перед назвою в посиланні пропускаємо', () => {
    const html = '<div><a href="/news/a"><span>Cьогодні</span><b>Благодійний ярмарок у парку</b><i>0</i></a><a href="/news/b"><span>18:00</span><b>Вистава</b></a></div>';
    assert.deepEqual(brief(cards(html, BASE, ITEM)), want);
  });
  test('обрізаний заголовок замінюється повною назвою, а дата не вважається назвою', () => {
    const html = `<div class="n"><h2><a href="/news/a">Благодійний ярмарок...</a></h2><a href="/news/a">Благодійний ярмарок у парку</a></div>
      <div class="n"><a href="/news/b"><time>22 грудня, 19:57</time></a><a href="/news/b">Вистава</a></div>`;
    assert.deepEqual(brief(cards(html, BASE, ITEM)), want);
    // Повна назва буває і в підказці до посилання чи в підписі до фото
    const hint = '<div><h2><a href="/news/a" title="Благодійний ярмарок у парку">Благодійний яр...</a></h2></div><div><img src="1.jpg" alt="Вистава"><h2><a href="/news/b">Вистава</a></h2></div>';
    assert.deepEqual(brief(cards(hint, BASE, ITEM)), want);
  });
  test('чужі сайти, небезпечні адреси й розділи меню не потрапляють', () => {
    const html = '<a href="https://other.test/news/a">Чужа новина сайту</a><a href="javascript:alert(1)">Натисни мене</a><a href="/about">Про нас</a>';
    assert.deepEqual(cards(html, BASE, ITEM), []);
  });
});

describe('Стаття', () => {
  const html = `<html><head><meta property="article:published_time" content="2026-12-20T09:00:00+02:00"></head><body><header><p>Довгий рядок у шапці сайту про благодійний збір редакції</p></header>
    <main><h1>Назва</h1><div>20 грудня 2026, 09:00</div><div><p>Перший абзац статті з потрібним текстом.</p><p>Фотовиставка відкриється 27 грудня.</p><p>Читайте також: інша новина</p><p>Фото: редакція</p><script>var x = 1;</script></div></main>
    <aside><p>Останні новини, які не стосуються цієї статті зовсім</p></aside></body></html>`;
  test('беремо основний текст без шапки, реклами й підписів', () => {
    const a = article(html, '2026-12-23T12:00');
    assert.deepEqual([a.title, a.published], ['Назва', '2026-12-20T09:00']);
    assert.equal(a.text, 'Перший абзац статті з потрібним текстом.\nФотовиставка відкриється 27 грудня.');
  });
  test('текст без абзаців, розділений <br>, і дата публікації рядком', () => {
    const a = article('<main><h1>Т</h1><div class="t">21 грудня 2026, 16:00<br>Перший рядок новини досить довгий.<br>Другий рядок новини.</div></main>', '2026-12-23T12:00');
    assert.equal(a.published, '2026-12-21T16:00');
    assert.equal(a.text, 'Перший рядок новини досить довгий.\nДругий рядок новини.');
  });
  test('час публікації прибираємо всюди, а дату майбутньої події окремим рядком — ні', () => {
    const a = article('<main><h1>Т</h1><div class="t">Анна Коваль 19 грудня 2026, 12:00 0<br>Триває благодійний розіграш для військових.<br>26 грудня 2026, 18:00<br>Допомога 19 грудня 2026, 12:00</div></main>', '2026-12-23T12:00');
    assert.equal(a.published, '2026-12-19T12:00');
    assert.equal(a.text, 'Триває благодійний розіграш для військових.\n26 грудня 2026, 18:00');
    // Незакритий значок, тег у коментарі й власний елемент не тягнуть за собою текст
    const odd = article('<main><h1>Т</h1><svg class="i"/><!-- <script> --><svg-icon></svg-icon><p>Перший абзац новини про благодійний ярмарок.</p><script>var a = "<!--";</script><p>Другий абзац новини, уже після скрипта.</p><svg><path/></svg></main>');
    assert.equal(odd.text, 'Перший абзац новини про благодійний ярмарок.\nДругий абзац новини, уже після скрипта.');
    // Ім’я автора впритул до дати й назва в самому тексті; посилання на банку збору запам’ятовуємо окремо
    const b = article('<main><h1>Назва новини</h1><div><b>Олена Верховинська</b><time>19 грудня 2026, 12:00</time></div><p>Рідні відкрили збір, допомогти можна <a href="https://send.monobank.ua/jar/5prYkladKH">за посиланням</a>.</p></main>', '2026-12-23T12:00');
    assert.deepEqual([b.published, b.text, b.jars], ['2026-12-19T12:00', 'Рідні відкрили збір, допомогти можна за посиланням.', ['https://send.monobank.ua/jar/5prYkladKH']]);
  });
});

describe('RSS і Atom', () => {
  test('RSS: сутності, CDATA, час за Києвом', () => {
    const [x] = feed('<?xml version="1.0"?><rss xmlns:content="c"><channel><item><title>Ярмарок &amp;#8211; збір</title><link>https://site.test/a</link><pubDate>Fri, 18 Dec 2026 23:21:00 +0000</pubDate><description><![CDATA[<p>Коротко</p>]]></description><content:encoded><![CDATA[<p>Повний текст.</p><p>Далі</p>]]></content:encoded></item></channel></rss>');
    assert.deepEqual([x.title, x.published, x.lead, x.text], ['Ярмарок – збір', '2026-12-19T01:21', 'Коротко', 'Повний текст.\nДалі']);
  });
  test('Atom і запис без адреси', () => {
    const list = feed('<feed><entry><title>А</title><link href="https://site.test/b"/><updated>2026-12-18T10:00:00Z</updated></entry><entry><title>Без адреси</title></entry></feed>');
    assert.deepEqual(list.map((x) => [x.url, x.published]), [['https://site.test/b', '2026-12-18T12:00']]);
  });
  test('замість стрічки прийшла звичайна сторінка — записів немає', () => assert.deepEqual(feed('<html><body>Помилка</body></html>'), []));
});
