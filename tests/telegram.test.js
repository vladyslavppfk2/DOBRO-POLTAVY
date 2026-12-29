const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { posts, headline, lotOf, channel } = require('../server/telegram');
const { toEvent, mergeEvents } = require('../server/pipeline');

const message = (id, text, extra = '') => `<div class="tgme_widget_message_wrap"><div class="tgme_widget_message" data-post="kanal/${id}">${extra}
  <div class="tgme_widget_message_text js-message_text">${text}</div><a class="tgme_widget_message_date" href="https://t.me/kanal/${id}"><time datetime="2026-12-21T13:59:05+00:00">13:59</time></a></div></div>`;

describe('Дописи телеграм-каналу', () => {
  test('текст без емодзі та цитати, час за Києвом, посилання', () => {
    const reply = '<a class="tgme_widget_message_reply" href="#"><div class="tgme_widget_message_text js-message_reply_text">Цитата</div></a>';
    const [p] = posts(message(7, '<i class="emoji"><b>🐐</b></i> Збираємо на <b>авто</b> !<br><br>• Деталі: <a href="https://site.test/n/1?utm=tg">тут</a>', reply));
    assert.deepEqual([p.url, p.published], ['https://t.me/kanal/7', '2026-12-21T15:59']);
    assert.deepEqual(p.lines, ['Збираємо на авто!', 'Деталі: тут']);
    assert.ok(p.links.includes('https://site.test/n/1?utm=tg'));
  });
  test('фото без підпису й сторінка без дописів', () => {
    assert.deepEqual(posts('<div data-post="kanal/1"><time datetime="2026-12-21T13:59:05+00:00"></time></div>'), []);
    assert.deepEqual(posts('<main></main>'), []);
  });
  test('заголовок: перше речення або те, де сказано про збір', () => {
    assert.equal(headline(['У Полтаві збирають кошти на авто. Потрібно 100 тис. грн.', 'Деталі нижче']), 'У Полтаві збирають кошти на авто');
    assert.equal(headline(['Друзі, вітаємо!', 'Ми зв’язківці бригади. Терміново збираємо 100 000 гривень на зарядну станцію.']), 'Терміново збираємо 100 000 гривень на зарядну станцію');
    assert.equal(headline(['Збір на лікування Івана з м. Полтава: потрібно 50 тис. грн до 5 січня']), 'Збір на лікування Івана з м. Полтава: потрібно 50 тис. грн до 5 січня');
  });
  test('лот розіграшу: номер і приз; повідомлення про переможця пропускаємо', () => {
    const lot = lotOf(['Лот №390 благодійного розіграшу «Полтава в дєлє. 3.0»', 'Набір для різдвяної зірки. Участь – донат від 100 грн.']);
    assert.deepEqual([lot.lot, lot.title, lot.about], [390, 'Розіграш за донат: набір для різдвяної зірки', 'Участь – донат від 100 грн.']);
    assert.equal(lotOf(['Розіграш завершено! Лот №390 благодійного розіграшу «Полтава в дєлє. 3.0» виграв квиток №12']), null);
    assert.equal(lotOf(['Просто новина']), null);
    const tea = lotOf(['Лот №385 благодійного розіграшу «Полтава в дєлє. 3.0». Guinness до чаю? Набір настоянок у чайних пакетиках. Вартість участі – 100 грн.']);
    assert.deepEqual([tea.title, tea.about], ['Розіграш за донат: Guinness до чаю? Набір настоянок у чайних пакетиках', 'Вартість участі – 100 грн.']);
  });
  test('підсумки дня пропускаємо; посилання на сайт видання — без хвоста; недоступний запит не заважає іншим', async () => {
    const html = message(1, 'Головні події дня: збір, концерт') + message(2, 'У Полтаві стартував збір речей <a href="https://site.test/news/5/?utm=tg">тут</a>');
    const page = async (url) => { if (url.includes('bad')) throw new Error('ні'); return html; };
    const list = await channel({ page }, 'kanal', { words: ['збір', 'bad'], site: /^https:\/\/site\.test\/news\/\d+/, read: true });
    assert.deepEqual(list.map((x) => [x.url, x.retitle]), [['https://site.test/news/5/', true]]);
    await assert.rejects(channel({ page }, 'kanal', { words: ['bad'] }));
  });
});

describe('Акції, про які відомо не все', () => {
  const source = { id: 's', name: 'S' };
  const run = async (title, text, published = '2026-12-10T10:00', extra = {}) => (
    toEvent(source, { title, text, url: 'https://s.test/1', published, ...extra }, { today: '2026-12-23', read: async () => ({ title: '', text: '' }) }));
  test('дати й місця немає — акцію все одно показуємо', async () => {
    const { event } = await run('У Полтаві проведуть благодійний концерт', 'Усі кошти передадуть військовим.');
    assert.deepEqual([event.undated, event.start, event.venue], [true, '2026-12-10T00:00', '']);
  });
  test('день обстрілу чи операції — не дата збору', async () => {
    const { event } = await run('Родині з Полтави збирають кошти на ремонт квартири', '5 грудня дрон влучив у будинок. Сьогодні вони живуть у друзів, а 12 січня чекають на комісію. Номер картки – в дописі.');
    assert.deepEqual([event.undated, event.online, event.price], [true, true, 'За донат']);
  });
  test('розіграш триває від оголошення до дня, коли обирають переможця', async () => {
    const { event } = await run('У Полтаві розігрують маску за донат', 'Розіграш у неділю, 27 грудня, о 18:00.');
    assert.deepEqual([event.start, event.end], ['2026-12-10T00:00', '2026-12-27T18:00']);
  });
  test('«сьогодні представляємо лот» — не день розіграшу', async () => {
    const { event } = await run('Розігруємо маску за донат', 'Сьогодні представляємо особливий лот. Розіграш переносимо із суботи, 19 грудня, на неділю, 20 грудня, о 18:00.');
    assert.equal(event.end, '2026-12-20T18:00');
  });
  test('кілька тренінгів — одна акція з розкладом; відкриття — акція з невідомим завершенням', async () => {
    const { event } = await run('Запрошуємо на тренінги в Полтаві', '26 грудня, 12:00–14:00 – малювання. 27 грудня, 10:00–14:00 – домедична допомога. Вхід – донат будь-якої суми.', '2026-12-21T10:00');
    assert.deepEqual([event.start, event.end, event.schedule, event.price], ['2026-12-26T12:00', '2026-12-27T14:00', '26 грудня 12:00–14:00; 27 грудня 10:00–14:00', 'За донат']);
    const house = await run('Резиденція Миколая в Полтаві відкриється 12 грудня', 'Гроші від продажу напоїв, десертів та донати зі скриньок спрямують на дрони.');
    assert.deepEqual([house.event.start, house.event.since], ['2026-12-12T00:00', true]);
  });
  test('подяка за донати й рішення міськради — не акції', async () => {
    assert.match((await run('Дякуємо всім, хто долучився й підтримав захід донатами', 'Зустріч відбулася в музеї, зібрали кошти на дрони.')).why, /звіт/);
    assert.match((await run('У Полтаві не пустили атракціони до театру, але дозволили благодійний фудтрак', 'Рішення ухвалив виконком.')).why, /довідка/);
  });
  test('захід уже відбувся — він серед завершених, з датою або без неї', async () => {
    const known = await run('У Полтаві відбувся благодійний ярмарок', 'Захід пройшов 8 грудня. Кошти передадуть військовим.');
    assert.deepEqual([known.event.start, known.event.closed, known.event.undated], ['2026-12-08T00:00', true, undefined]);
    const joined = await run('Полтава долучилася до всеукраїнського «Забігу звіздарів»', 'Благодійний забіг провели 9 грудня, усі кошти передадуть військовим.');
    assert.deepEqual([joined.event.start, joined.event.closed, joined.event.category], ['2026-12-09T00:00', true, 'sport']);
    const unknown = await run('Благодійний концерт у Полтаві зібрав 80 тисяч гривень', 'Кошти передадуть військовим.');
    assert.deepEqual([unknown.event.closed, unknown.event.undated], [true, true]);
  });
  test('із заголовка не видно, що це збір: додаємо пояснення', async () => {
    const { event } = await run('На фронті поранили полтавку', 'Рідні оголосили збір коштів на лікування, номер картки – на її сторінці.');
    assert.equal(event.title, 'Потрібна допомога: на фронті поранили полтавку');
  });
  test('збір закрили; новина згадує фонд, але долучитися ні до чого; виплати — не акції', async () => {
    assert.equal((await run('Збір на лікування Івана з Полтави', 'Збір закрито, усю суму зібрали. Дякуємо за донати.')).event.closed, true);
    assert.match((await run('Полтавське депо працює на генераторі', 'Його придбав благодійний фонд, волонтери допомогли встановити 9 грудня.')).why, /заклику|ознак/);
    assert.match((await run('Переселенці можуть отримати допомогу на оренду', 'Збір заявок від благодійного фонду.')).why, /виплати/);
  });
  test('номерів карток в описі немає', async () => {
    const { event } = await run('У Полтаві збирають кошти на авто для військових', 'Волонтери збирають кошти на авто для евакуації поранених. Картка: 5375 4112 0000 0000. Мета збору – двісті тисяч гривень.');
    assert.ok(!/\d{4} \d{4}/.test(event.summary) && /Мета збору/.test(event.summary));
  });
  test('та сама людина в різних новинах — один збір; різні люди — різні', () => {
    const e = (id, title) => ({ id, title, start: '2026-12-10T00:00', undated: true, summary: '', venue: '', price: '', organizer: '', sources: [{ title: id, url: `https://${id}.test/` }] });
    assert.equal(mergeEvents([e('a', 'Оголосили збір на лікування 12-річного Данила Вербенка, який перебуває в лікарні'), e('b', 'Данило Вербенко в лікарні: триває збір на лікування')]).length, 1);
    assert.equal(mergeEvents([{ ...e('a', 'Розігруємо квитки на різдвяний концерт хору'), end: '2026-12-23T18:00' }, { ...e('b', 'Розіграш за донат: набір для Різдвяної зірки'), end: '2026-12-23T18:00' }]).length, 2);
    assert.equal(mergeEvents([e('a', 'Родині Калинюків збирають кошти на відновлення квартири'), e('b', 'Для родини Вербицьких збирають кошти на ремонт квартири')]).length, 2);
    assert.equal(mergeEvents([e('a', 'Родині школяра оголосили збір після влучання «Шахеда» в будинок'), e('b', 'Родина Калинюків без житла: «Шахед» влучив у будинок, збирають кошти')]).length, 2);
    assert.equal(mergeEvents([e('a', 'До Дня Святого Миколая збирають подарунки для дітей'), e('b', 'Допоможіть притулку до Дня Святого Миколая')]).length, 2);
    assert.equal(mergeEvents([e('a', 'Родина Калинюк залишилася без житла після влучання дрона'), e('b', 'Родині Калинюків збирають кошти')]).length, 1);
    assert.equal(mergeEvents([e('a', 'Після атаки на Кременчук зруйновано квартиру захисниці: триває збір'), e('b', 'Квартира зруйнована: родині постраждалого від атаки на Кременчук оголосили збір')]).length, 2);
    assert.equal(mergeEvents([e('a', 'Волонтер Марко Гончар збирає кошти на авто'), e('b', 'Волонтер Марко Гончар збирає гроші на дрони')]).length, 2);
    assert.equal(mergeEvents([{ ...e('a', 'Благодійний концерт на лікування Данила Вербенка'), start: '2026-12-26T18:00', undated: false }, e('b', 'Данило Вербенко в лікарні: триває збір')]).length, 2);
  });
});
