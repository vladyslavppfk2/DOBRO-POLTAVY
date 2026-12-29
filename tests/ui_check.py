"""
Перевірка інтерфейсу в справжньому браузері (Playwright для Python).

    pip install playwright && playwright install chromium
    python tests/ui_check.py [шлях/до/axe.min.js]

Запускається справжній сервер, але замість сайтів-джерел він читає зразки сторінок (tests/samples).
Запити до Open-Meteo і Google Fonts підмінено, тому інтернет не потрібен, а «зараз» — 23 грудня 2026, 12:00.
"""
import pathlib
import subprocess
import sys

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
AXE = pathlib.Path(sys.argv[1]).read_text(encoding='utf-8') if len(sys.argv) > 1 else None
NOW = '2026-12-23T12:00'
WEATHER = {
    'current': {'time': '2026-12-23T12:00', 'temperature_2m': -3.4, 'apparent_temperature': -8.1,
                'relative_humidity_2m': 86, 'weather_code': 73, 'wind_speed_10m': 4.6, 'is_day': 1},
    'daily': {'time': [f'2026-12-{d}' for d in range(23, 30)], 'weather_code': [73, 3, 66, 3, 63, 45, 0],
              'temperature_2m_max': [-2.6, -1.2, 0.4, 2.2, 4.6, 7.5, 8.8],
              'temperature_2m_min': [-7.0, -5.2, -2.7, -0.3, 2.2, 3.6, 4.4],
              'precipitation_probability_max': [15, 80, 60, 10, 70, 5, 0]},
}
results, js_errors, servers = [], [], []


def check(name, ok, detail=''):
    results.append(bool(ok))
    print(('✔ ' if ok else '✖ ') + name + (f' ({detail})' if detail else ''))


def start_server(delay=0, down=''):
    s = subprocess.Popen(['node', str(ROOT / 'tests/samples/server.js'), str(delay), down], stdout=subprocess.PIPE, text=True)
    servers.append(s)
    return s, s.stdout.readline().strip()


def open_page(browser, url, width=1280, height=900, theme='light', weather=True, path='', api=None, wait='ok'):
    c = browser.new_context(viewport={'width': width, 'height': height}, color_scheme=theme, locale='uk-UA')
    c.add_init_script(f"window.DP_NOW = '{NOW}'")
    c.route('**/fonts.googleapis.com/**', lambda r: r.abort())
    c.route('https://api.open-meteo.com/**', lambda r: r.fulfill(json=WEATHER) if weather else r.abort())
    if api:
        c.route('**/api/events', lambda r: r.fulfill(json=api))
    p = c.new_page()
    p.on('pageerror', lambda e: js_errors.append(str(e)))
    p.goto(url + path, wait_until='load')
    if wait:
        p.wait_for_selector(f'#live[data-state={wait}]', timeout=60000)
    p.wait_for_timeout(350)
    return p


titles = "() => [...document.querySelectorAll('#list h3 a, #list .row a')].map(a => a.textContent)"

try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        srv, URL = start_server()

        # --- Живі дані ---
        slow, slow_url = start_server(delay=60)
        p = open_page(browser, slow_url, wait='run')
        check('Поки сервер обходить сайти, видно хід збору', 'перевірено' in p.text_content('#liveText'), p.text_content('#liveText'))
        p.wait_for_selector('#live[data-state=ok]', timeout=60000)
        check('Після збору: час, кількість сайтів і перелік джерел',
              'зібрано' in p.text_content('#liveText') and p.locator('#srcList .so-ok').count() == 13, p.text_content('#liveText'))
        slow.kill()
        p.click('#liveBtn')
        p.wait_for_selector('#live[data-state=lost]')
        check('Сервер зник: акції лишаються, стан пояснено', p.locator('.card').count() > 0, p.text_content('#liveText'))
        p.context.close()

        _, broken_url = start_server(down='kolo.news,rada-poltava')
        p = open_page(browser, broken_url)
        check('Недоступні сайти позначено, решта працює', p.locator('#srcList .so-error').count() == 2 and p.locator('.card').count() > 0, p.text_content('#liveText'))
        p.context.close()

        p = browser.new_page()
        p.goto((ROOT / 'public/index.html').as_uri())
        p.wait_for_selector('#live[data-state=saved]')
        check('Без сервера — збережена копія з поясненням', 'збережена копія' in p.text_content('#liveText') and p.locator('#sources').is_hidden())
        p.close()

        # --- Періоди, пошук, категорії ---
        p = open_page(browser, URL)
        text = lambda sel: p.locator(sel).first.text_content().strip()
        count = lambda: len(p.evaluate(titles))
        heads = lambda: [' '.join(x.split()) for x in p.locator('#list .grp > h3').all_text_contents()]
        check('На старті: акції, що тривають, заплановані, без дати й нещодавно завершені — окремо',
              heads() == ['Тривають зараз 9', 'Незабаром 13', 'Дата невідома 12', 'Нещодавно завершилися 7'] and count() == 40, '; '.join(heads()))
        unknown = p.locator('.card', has_text='Допоможіть пухнастим')
        nowhere = p.locator('.card', has_text='Виставка на підтримку тварин')
        check('Невідомі дата й місце так і підписані', 'Дата невідома' in unknown.text_content() and 'Місце невідоме' in nowhere.text_content())
        p.click('[data-act=ended]')
        p.wait_for_timeout(300)
        check('«Показати всі завершені» відкриває повний перелік', 'Уже завершилися 7' in heads() and p.locator('.card.done').count() == 7, text('#rSub'))
        p.click('#periods [data-p=now]')
        car = ' '.join(p.locator('.card', has_text='авто для військової частини').text_content().split())
        check('Збір із сумою: строк, мета й прогрес зі сторінки збору',
              p.locator('.bar[aria-valuenow="89"]').count() == 1 and all(x in car for x in ('Триває, ще 7 днів', '15 листопада – 30 грудня', 'з 135', 'тимчасово недоступні')), car[:170])
        heat = ' '.join(p.locator('.card', has_text='дизельних нагрівачів').text_content().split())
        check('Округлений строк показано як приблизний', 'ще близько місяця' in heat and 'орієнтовно до 22 січня 2027' in heat, heat[:120])
        blood = p.locator('.card', has_text='Донорство крові')
        check('Постійна акція: графік замість дати, у календарі її немає',
              'Постійно' in blood.text_content() and '8:00–14:00' in blood.text_content()
              and '1 нова акція' in p.locator('.d[data-day="2026-12-01"]').get_attribute('aria-label'),  # лише виставка
              ' '.join(blood.locator('.meta li').first.text_content().split()))
        p.click('#liveBtn')
        p.wait_for_timeout(300)
        check('«Оновити» двічі поспіль: пояснюємо, що дані щойно зібрано', 'щойно зібрано' in text('#toast'))
        counts = {}
        for period in ('week', 'month', 'quarter', 'half', 'all'):
            p.click(f'#periods [data-p={period}]')
            counts[period] = count()
        future = [p.locator(f'.d[data-day="2027-01-0{d}"]').get_attribute('aria-label') for d in (4, 5)]
        api = p.evaluate("fetch('api/events').then((r) => r.json())")
        quiet = open_page(browser, URL, api={**api, 'events': [e for e in api['events'] if e['start'] < NOW]})
        check('Кожен довший період містить не менше акцій; анонси на січень є в календарі, а коли попереду нічого немає, про це сказано',
              list(counts.values()) == sorted(counts.values()) and all('1 нова акція' in x for x in future)
              and p.locator('#calNone').is_hidden() and quiet.locator('#calNone').is_visible(), str(list(counts.values())))
        quiet.context.close()
        p.click('#periods [data-p=custom]')
        p.fill('#from', '2026-12-29')
        p.fill('#to', '2026-12-26')
        p.dispatch_event('#to', 'change')
        check('Дати навпаки: друга межа підтягується', p.input_value('#from') == '2026-12-26' and p.input_value('#to') == '2026-12-26')
        p.click('#periods [data-p=all]')
        p.fill('#q', 'ярмарки')
        p.wait_for_timeout(250)
        check('Пошук знаходить іншу форму слова й підсвічує збіг', count() == 5 and p.locator('#list mark').count() > 0, ', '.join(p.evaluate(titles)))
        p.fill('#q', 'неіснуюче')
        p.wait_for_timeout(250)
        check('Порожній результат пояснено й запропоновано дію', p.locator('.empty button').count() > 0)
        p.fill('#q', '')
        p.wait_for_timeout(250)
        p.click('.chip[data-cat=blood]')
        check('Фільтр за категорією', count() == 2, ', '.join(p.evaluate(titles)))
        p.click('.d[data-day="2026-12-27"]')
        check('Натискання на день: спершу акції, що стартують того дня, хоч би який фільтр був увімкнений',
              text('#rTitle') == 'Неділя, 27 грудня' and heads()[0].startswith('Стартують цього дня') and p.get_attribute('.chip[data-cat=""]', 'aria-pressed') == 'true', '; '.join(heads()))
        check('Акцій без дати серед акцій одного дня немає', not any('невідома' in h for h in heads()))

        # --- Вікно акції ---
        p.click('#periods [data-p=week]')
        p.click('#list h3 a >> nth=0')
        p.wait_for_timeout(200)
        check('Вікно акції відкривається, адреса отримує #id', p.locator('#dlg[open]').count() == 1 and '#' in p.url)
        check('У вікні є посилання на джерело', p.locator('#dlg .d-src a[href^=https]').count() > 0)
        p.go_back()
        p.wait_for_timeout(200)
        check('Кнопка «Назад» закриває вікно', p.locator('#dlg[open]').count() == 0)
        d = open_page(browser, URL, path='#kolo-49940')
        check('Пряме посилання відкриває потрібну акцію, щойно її зібрано', 'звіздарі' in d.locator('#dTitle').text_content())
        d.context.close()

        # --- Збереження налаштувань ---
        p.click('.fav >> nth=0')
        p.click('#themeBtn')
        p.wait_for_timeout(700)
        p.reload(wait_until='load')
        p.wait_for_selector('#live[data-state=ok]')
        p.wait_for_timeout(300)
        check('Тема й збережені акції лишаються після перезавантаження',
              p.evaluate("document.documentElement.dataset.theme") == 'dark' and text('#savedCount') == '1')

        # --- Погода ---
        check('Погода: живий прогноз на 7 днів', p.locator('.wx-day').count() == 7 and 'Open-Meteo' in text('#wxMeta'), text('#wxTemp'))
        off = open_page(browser, URL, weather=False)
        check('Погода без зв’язку: збережений прогноз', off.locator('.wx-day').count() == 7 and 'станом на' in off.locator('#wxMeta').text_content())
        off.context.close()

        # --- Чужий текст не виконується ---
        evil = '<img src=x onerror="window.HACKED=1"><script>window.HACKED=1</script>'
        bad = {**next(e for e in api['events'] if e['id'] == 'kultura-tvarini-parku'), 'id': 'x"><b>', 'title': evil, 'summary': evil, 'venue': evil, 'organizer': evil, 'price': evil,
               'sources': [{'title': evil, 'url': 'javascript:window.HACKED=1', 'date': '2026-12-20'}]}
        h = open_page(browser, URL, api={**api, 'events': [bad]})
        h.click('#list h3 a >> nth=0')
        h.wait_for_timeout(300)
        h.click('#dlg .d-src a')
        h.wait_for_timeout(200)
        check('HTML і небезпечні адреси з чужих сайтів показано як текст',
              not h.evaluate('window.HACKED') and h.locator('#list img, #dlg img, a[href^="javascript"]').count() == 0 and h.locator('#dTitle').text_content() == evil)
        h.context.close()

        # --- Адаптивність ---
        wide = []
        for width in (360, 390, 768, 1024, 1440):
            q = open_page(browser, URL, width=width, height=800)
            q.click('#periods [data-p=all]')
            extra = q.evaluate('document.documentElement.scrollWidth - innerWidth')
            if extra > 0:
                wide.append(f'{width}: +{extra}px')
            # Мишкою рядок не погортаєш, тому жодна категорія не має ховатися за краєм
            cut = q.evaluate("() => { const c = document.querySelector('#chips'); return c.scrollWidth - c.clientWidth }")
            if cut > 0:
                wide.append(f'{width}: категорії обрізано на {cut}px')
            q.context.close()
        check('Немає горизонтального прокручування від 360 до 1440 px, усі категорії видно', not wide, ', '.join(wide))

        # --- Доступність (axe-core) ---
        if AXE:
            for theme in ('light', 'dark'):
                for label, path in (('сторінка', ''), ('вікно акції', '#kuda-rw2026')):
                    a = open_page(browser, URL, theme=theme, path=path)
                    a.wait_for_timeout(1900)
                    a.evaluate(AXE)
                    found = a.evaluate("async () => (await axe.run({runOnly: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']})).violations"
                                       ".map(v => v.id + ' ×' + v.nodes.length + ' ' + v.nodes[0].target.join(' '))")
                    check(f'Доступність WCAG 2.2 AA: {label}, {theme}', not found, '; '.join(found))
                    a.context.close()

        # --- Навантаження ---
        many = [{**api['events'][i % 13], 'id': f'load-{i}', 'undated': False, 'openEnded': False, 'permanent': False,
                 'start': f'2027-0{1 + i % 6}-{1 + i % 28:02d}T10:00', 'end': None} for i in range(1000)]
        big = open_page(browser, URL, api={**api, 'events': many})
        ms = big.evaluate("""() => {
          const run = (f) => { const t = performance.now(); f(); document.body.offsetHeight; return Math.round(performance.now() - t); };
          const all = run(() => document.querySelector('#periods [data-p=all]').click());
          const q = document.querySelector('#q');
          const search = run(() => { q.value = 'донор'; q.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); });
          return { all, search };
        }""")
        check('1000 акцій: список будується швидше ніж за 1 с', ms['all'] < 1000, f"усі — {ms['all']} мс, пошук — {ms['search']} мс")

        check('Немає помилок JavaScript', not js_errors, '; '.join(js_errors))
        browser.close()
finally:
    for s in servers:
        s.kill()

print(f'\nПеревірок: {len(results)}, помилок: {results.count(False)}')
sys.exit(0 if all(results) else 1)
