/*
 * Шлях від запису на чужому сайті до акції на сторінці:
 * чи варто читати → чи благодійна → чи Полтава → коли → решта відомостей; потім об’єднання повторів.
 */
const F = require('./facts');
const T = require('./time');
const { findDates, pickDate, MONTHS } = require('./dates');
const { snippet, quotes } = require('./text');

const KEEP_PAST = 60;     // скільки днів показувати завершені акції
const KEEP_CLOSED = 365;  // а закриті збори із сумою — рік
const KEEP_FUND = 60;     // збір без дати завершення: скільки днів після оголошення вважати, що він триває
const KEEP_EVENT = 21;    // захід, дати якого в новині не названо
const KEEP_SINCE = 45;    // відомо лише, коли почалося: «Резиденція Миколая відкриється 29 листопада»
const KEEP_RAFFLE = 3;    // розіграш без дати: переможця зазвичай обирають за день-два
const KEEP_BLOOD = 14;    // термінова потреба в донорах для конкретної людини
const OLD_NEWS = 75;      // давніших публікацій не відкриваємо

/* ---------- Ідентифікатор ---------- */
const LATIN = { а: 'a', б: 'b', в: 'v', г: 'h', ґ: 'g', д: 'd', е: 'e', є: 'ie', ж: 'zh', з: 'z', и: 'y', і: 'i', ї: 'i', й: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ь: '', ю: 'iu', я: 'ia' };
// Стала адреса акції на сторінці (#kolo-49831): від джерела й адреси новини, тому не змінюється між оновленнями
function idOf(source, url) {
  const last = new URL(url).pathname.split('/').filter(Boolean).pop() || 'x';
  let name = last;
  try { name = decodeURIComponent(last); } catch { /* лишаємо як є */ }
  const slug = name.toLowerCase().replace(/./gu, (c) => LATIN[c] ?? c).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return `${source.id}-${slug.slice(0, 70) || 'x'}`;
}

/* ---------- Коли ---------- */
const mark = (x, d) => (x ? `${d}T${x}` : null);
function timing(when, published) {
  const day = when.start;
  if (when.kind === 'range') {
    const daily = when.time && when.timeEnd ? `з ${when.time} до ${when.timeEnd}` : '';
    return { start: mark(when.time, day) || `${day}T00:00`, end: `${when.end}T${when.timeEnd || '23:59'}`, ...(daily && { schedule: daily }) };
  }
  if (when.kind === 'until') return { start: `${published < day ? published : day}T00:00`, end: `${day}T${when.time || '23:59'}` };
  if (when.kind === 'since') return { start: mark(when.time, day) || `${day}T00:00`, since: true };
  if (!when.time) return { start: `${day}T00:00`, timeTBA: true };
  return { start: `${day}T${when.time}`, ...(when.timeEnd && { end: `${day}T${when.timeEnd}` }) };
}

/* ---------- Запис → акція ---------- */
const link = (source, url, day) => [{ title: source.name, url, date: day }];

// Збір, стан якого відомо зі списку на сайті: скільки зібрали, яка мета, чи закрито
async function fundEvent(source, item, { read, today }) {
  const { open, category, summary, ...sums } = item.fund;
  const since = item.published ? T.dayOf(item.published) : today;
  if (!open && since < T.addDays(today, -KEEP_CLOSED)) return { why: 'збір завершено давно' };
  const text = summary || await read(item.url).then((page) => page.text, () => item.lead || '');
  return {
    event: {
      id: idOf(source, item.url),
      title: quotes(snippet(item.title, 160)),
      category: category || F.category(item.title, ''),
      start: `${since}T00:00`,
      ...(!open ? { closed: true } : !sums.end && { openEnded: true }), // без строку збір триває до закриття
      ...sums,
      venue: 'Онлайн',
      online: true,
      organizer: source.name,
      price: sums.paused ? 'За донат, але зараз донати тимчасово недоступні' : 'За донат',
      summary: summary || F.summary(item.title, text),
      published: since,
      sources: link(source, item.url, since)
    }
  };
}

// Постійна акція: дати завершення немає, є лише графік
function standingEvent(source, item, today) {
  const { id, ...facts } = item.standing;
  return {
    event: {
      ...facts,
      id: `${source.id}-${id}`,
      title: item.title,
      start: `${today.slice(0, 8)}01T00:00`,
      openEnded: true,
      permanent: true,
      summary: item.lead || '',
      published: today,
      sources: link(source, item.url, today)
    }
  };
}

// Скільки днів після оголошення показувати акцію, дату якої не названо
function keepUndated(title) {
  if (F.isRaffle(title)) return KEEP_RAFFLE;
  if (/донор/iu.test(title)) return KEEP_BLOOD;
  return F.isFundraiser(title) || !F.isInvite(title) ? KEEP_FUND : KEEP_EVENT;
}

// Чому запис точно не акція: видно вже із заголовка
function unfit(source, title) {
  if (F.isBanned(title)) return 'кримінал, некролог чи інша стороння тема';
  if (F.isPaper(title)) return 'виплати, угоди чи довідка, а не акція';
  if (F.isReport(title) && !F.isHeld(title)) return 'звіт про минуле';
  if (F.isDigest(title)) return 'огляд багатьох подій';
  if (!source.city && F.isElsewhere(title)) return 'інше місто';
  return '';
}

// Коли відбувся захід, про який уже звітують: остання названа дата за два тижні до новини
function heldOn(text, said) {
  const days = findDates(text, said).filter((d) => d.kind === 'day' && !d.vague && d.start <= said && d.start >= T.addDays(said, -14));
  return days.sort((a, b) => (a.start < b.start ? 1 : -1))[0];
}

// «Тренінги в Центрі готовності»: 26 грудня, 12:00–14:00, і 27 грудня, 10:00–14:00 — одна акція з розкладом
const SEVERAL = /(?<!\p{L})(?:тренінги|лекції|концерти|заходи|зустрічі|покази|вистави|майстер-класи|події)(?!\p{L})/iu;
function severalDays(text, said) {
  const byDay = new Map();
  for (const d of findDates(text, said)) if (d.kind === 'day' && !d.vague && d.time && d.start >= said && !byDay.has(d.start)) byDay.set(d.start, d);
  return [...byDay.values()].sort((a, b) => (a.start < b.start ? -1 : 1)).slice(0, 5).map((d) => ({
    start: `${d.start}T${d.time}`,
    end: `${d.start}T${d.timeEnd || '23:59'}`,
    label: `${Number(d.start.slice(8))} ${MONTHS[Number(d.start.slice(5, 7)) - 1]} ${d.timeEnd ? `${d.time}–${d.timeEnd}` : `о ${d.time}`}`
  }));
}

// Дата акції та її стан. Дату вигадувати не можна: якщо її не названо, так і позначаємо (undated)
function moment({ item, title, text, said, today }) {
  const past = (day) => ({ start: `${day}T00:00`, closed: true });
  if (F.isHeld(title)) {
    const day = heldOn(text, said);
    return day ? past(day.start) : { ...past(said), undated: true };
  }
  if (F.isFundraiser(title) && F.isClosed(title, text)) return { ...past(said), undated: true };
  const list = item.when || !SEVERAL.test(title) ? [] : severalDays(text, said);
  if (list.length > 1) return list.reduce((all, d) => ({ ...all, end: d.end }), { start: list[0].start, schedule: list.map((d) => d.label).join('; ') });
  let when = item.when || pickDate({ title, text }, said);
  if (when && !item.when) {
    if (F.isFundraiser(title) && when.kind === 'day') when = null; // «5 січня операція» — це не дата збору
    else if (when.kind !== 'since' && (when.end || when.start) < said) {
      if (!F.isInvite(title) && !F.isAppeal(title)) return past(when.end || when.start); // новина про те, що вже минуло
      when = null;
    } else if (F.isRaffle(title) && when.kind === 'day') when = { ...when, kind: 'until' }; // розіграш триває до дня, коли обирають переможця
    else if (when.kind === 'day' && /відкриє(?:ться|ють)/iu.test(title)) when = { ...when, kind: 'since' };
  }
  if (when) return timing(when, said);
  const stale = said < T.addDays(today, -keepUndated(title));
  if (stale && F.isRaffle(title)) return { ...past(said), undated: true };
  return stale ? null : { start: `${said}T00:00`, undated: true };
}

// «Ольга в лікарні, а квартира згоріла» — із заголовка не видно, що це збір, тому додаємо пояснення
const LOWER = /^(?:На|У|В|Для|До|Після|Через|З|Із|За|Під|Родина|Родині)(?=\s)/u;
const explained = (title) => `Потрібна допомога: ${title.replace(LOWER, (w) => w.toLowerCase())}`;

// Повертає { event } або { why } — чому запис не став акцією (unread — не вдалося прочитати сторінку)
async function toEvent(source, item, ctx) {
  if (item.skip) return { why: item.skip };
  if (item.fund) return fundEvent(source, item, ctx);
  const { read, today } = ctx;
  if (item.standing) return standingEvent(source, item, today);
  let { title, published } = item;
  let why = unfit(source, title);
  if (why && !item.retitle) return { why };
  const lead = item.lead || '';
  const over = item.when ? T.daysBetween(item.when.end || item.when.start, today) : 0; // скільки днів тому завершилася
  if (over > KEEP_PAST) return { why: 'давно минула' };
  if (published && !item.when && T.daysBetween(published, today) > OLD_NEWS) return { why: 'давня публікація' };
  // Відкриваємо сторінку, якщо є благодійні слова або заголовок кудись запрошує, а подія ще не минула
  const invites = !source.titleOnly && (item.must || (F.isInvite(title) && (!F.isReport(title) || F.charityScore(title, lead) > 0))) && over <= 0;
  if (!item.text && !invites && F.charityScore(title, lead) < 1.5) return { why: 'немає благодійних слів' };

  let text = item.text || lead;
  if (!item.text && !source.titleOnly) {
    try {
      const page = await read(item.url);
      if (page.text.length > text.length) text = page.text;
      if (item.retitle && page.title.length > 20) title = page.title;
      published = published || page.published;
    } catch (err) {
      if (!text && !F.isCharity(title)) return { why: `сторінку не прочитано: ${err.message}`, unread: true };
    }
  }
  why = unfit(source, title);
  if (why) return { why };
  const score = F.charityScore(title, text);
  if (score < F.ENOUGH) return { why: `замало ознак благодійності (${score} з ${F.ENOUGH})` };
  // На збір можна донатити звідки завгодно, тож тут досить, що він для жителя області
  if (!source.city && !F.isPoltava(title, text) && !(F.isFundraiser(title) && F.isRegion(text))) return { why: 'інше місто' };

  const said = published ? T.dayOf(published) : today;
  const known = item.lot || item.when || F.isInvite(title) || F.isAppeal(title) || F.isFundraiser(title) || F.isEvent(title) || F.charityScore(title) >= F.ENOUGH;
  const transfer = F.byTransfer(text);
  if (!known && !(transfer && F.isNeed(title))) return { why: 'немає заклику долучитися' };
  if (item.dated && !F.isGathering(title)) return { why: 'допис не про захід' };
  const time = moment({ item, title, text, said, today });
  if (!time) return { why: `без дати, оголошено давно (${said})` };
  if (time.undated && item.dated) return { why: 'допис без дати' };
  if (T.dayOf(time.end || time.start) < T.addDays(today, time.since ? -KEEP_SINCE : time.undated && !time.closed ? -KEEP_FUND : -KEEP_PAST)) return { why: 'давно минула' };

  const all = `${title}\n${text}`;
  const place = item.venue ? F.knownPlace(item.venue) || quotes(item.venue) : quotes(F.venue(all));
  const money = F.isFundraiser(title) && F.isMoney(title);
  const online = item.online || (!place && (money || F.isOnline(all) || (transfer && (F.isRaffle(title) || !known))));
  return {
    event: {
      id: idOf(source, item.url),
      title: quotes(snippet(known ? title : explained(title), 160)),
      category: F.category(title, text, !time.undated && !time.end),
      ...time,
      venue: online ? place || 'Онлайн' : place,
      ...(online && { online: true }),
      ...(item.lot && { lot: item.lot }),
      organizer: item.organizer || F.organizer(text),
      price: item.price || F.price(all) || (transfer || money || F.isRaffle(title) ? 'За донат' : ''),
      summary: F.summary(title, item.about || text),
      published: said,
      sources: link(source, item.url, said)
    }
  };
}

// Коли акцію вже час прибрати зі списку
function expired(e, today) {
  if (e.openEnded) return false; // відкритий збір триває, хоч би коли почався
  const days = e.closed && e.raised !== undefined ? KEEP_CLOSED : e.closed || !(e.undated || e.since) ? KEEP_PAST : e.since ? KEEP_SINCE : keepUndated(e.title);
  return lastDay(e) < T.addDays(today, -days);
}
// Чи пам’ятати акцію, новина про яку вже зникла зі стрічки. Стан збору із сумою видно лише зі списку зборів
const stillOn = (e, today) => !e.openEnded && e.raised === undefined && !expired(e, today);

/* ---------- Та сама акція на різних сайтах ---------- */
// Слова, які є мало не в кожному оголошенні, схожості не доводять
const COMMON = /^(?:полтав|благод|відбуд|провед|запрош|акці|захід|заход|місті|місто|грудн|січн|лютог|берез|квітн|травн|черв|липн|серпн|верес|жовтн|листоп|програм|який|якого|разом|буде|наш|збір|збира|збор|кошт|гроші|донат|розігр|розіграш|допом|потріб|потреб|лікуван|родин|терміно|гривен|мільйон|військ|захисн|відкри|оголо|трива|після|через|різдв|новор|свято|квитк)/;
const stem = (w) => w.slice(0, Math.max(3, Math.min(5, w.length - 1))); // «маска» й «маску» — одне слово
const words = (s) => new Set(s.toLowerCase().split(/[^\p{L}\d]+/u).filter((w) => w.length > 3 && !COMMON.test(w)).map(stem));
const names = (s) => (s.match(/«[^»]{4,60}»/g) || []).map((x) => x.slice(1, -1).toLowerCase().trim()).filter((x) => !/^(?:шахед|герань|дія|монобанк)/.test(x));
// Ім’я та прізвище всередині речення: «збір для Данила Вербенка» і «Данило Вербенко в лікарні» — про ту саму людину
const NOT_PERSON = /^(?:Полтав|Україн|Кременч|Росі|Одес|Харків|Київ|Різдв|Нов|Центр|Свят|Микол|Гогол|Короленк|Котляревськ|Перемог|Незалежн|Соборн|Гідност|Свобод|Захис|Геро|Збройн|Корпусн|Театральн)/u;
const people = (s) => new Set((s.replace(/«[^»]*»/g, ' ').match(/(?<=[\p{L}\d,:–] )\p{Lu}[\p{Ll}’]{3,}|\p{Lu}[\p{Ll}’]{3,}(?= \p{Lu}\p{Ll})/gu) || []).filter((w) => !NOT_PERSON.test(w)).map((w) => stem(w.toLowerCase())));
const shared = (x, y) => [...x].filter((w) => y.has(w)).length;
const plain = (s) => s.toLowerCase().replace(/[^\p{L}\d]+/gu, ' ').trim();
const lastDay = (e) => (e.openEnded ? '9999-12-31' : T.dayOf(e.end || e.start));

function sameEvent(a, b) {
  if (a.lot && b.lot) return a.lot === b.lot;
  const undated = a.undated || b.undated;
  const near = undated || (T.dayOf(a.start) <= lastDay(b) && T.dayOf(b.start) <= lastDay(a));
  if (!near) return false;
  if (plain(a.title) === plain(b.title)) return true;
  // Кілька дописів каналу про захід на ту саму годину — один захід
  const post = (e) => e.sources[0].url.startsWith('https://t.me/');
  const sameChannel = post(a) && post(b) && a.sources[0].title === b.sources[0].title;
  const hour = (e) => !e.timeTBA && !e.undated && (e.end || e.start);
  const raffles = F.isRaffle(a.title) && F.isRaffle(b.title);
  if (!raffles && sameChannel && hour(a) && hour(a) === hour(b)) return true;
  const personal = (e) => F.isFundraiser(e.title) || F.isNeed(e.title);
  if (personal(a) && personal(b) && shared(people(a.title), people(b.title)) >= 2) return true;
  const [x, y] = [words(a.title), words(b.title)];
  const common = shared(x, y);
  if (raffles && a.end && a.end === b.end) return common >= (sameChannel ? 2 : 1);
  const share = common / Math.max(1, Math.min(x.size, y.size));
  // Назва в лапках: «Забіг звіздарів» в одному заголовку і в описі іншої новини
  const mentions = (p, r) => names(p.title).some((n) => `${r.title} ${r.summary}`.toLowerCase().includes(n));
  if ((mentions(a, b) || mentions(b, a)) && (!undated || common >= 2)) return true;
  return common >= 3 && share >= 0.5;
}
const richness = (e) => (e.closed ? 0 : 5) + (e.undated ? 0 : 4) + (e.timeTBA ? 0 : 2) + (e.venue ? 2 : 0) + (e.price ? 1 : 0) + (e.organizer ? 1 : 0) + (e.end ? 1 : 0);

function mergeEvents(events) {
  const out = [];
  for (const e of events.slice().sort((a, b) => richness(b) - richness(a))) {
    const twin = out.find((x) => sameEvent(x, e));
    if (!twin) { out.push({ ...e, sources: e.sources.slice() }); continue; }
    for (const k of ['venue', 'organizer', 'price']) if (!twin[k] && e[k]) twin[k] = e[k];
    // Другий допис того самого каналу як окреме джерело не показуємо
    for (const s of e.sources) if (!twin.sources.some((x) => x.url === s.url || (x.title === s.title && s.url.startsWith('https://t.me/')))) twin.sources.push(s);
  }
  return out.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : a.title.localeCompare(b.title, 'uk')));
}

module.exports = { toEvent, mergeEvents, stillOn, expired, idOf };
