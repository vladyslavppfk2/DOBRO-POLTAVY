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
const FRESH_NEWS = 7;     // а новини останнього тижня читаємо й тоді, коли заголовок лише натякає на добру справу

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
function unfit(source, item, title) {
  if (F.isBanned(title)) return 'кримінал, некролог чи інша стороння тема';
  if (F.isPaper(title)) return 'виплати, угоди чи довідка, а не акція';
  if (F.isArticle(title)) return 'стаття чи порада, а не акція';
  if (F.isService(title)) return 'послуга для людей, а не акція';
  if (F.isRoutine(title) && !F.isEvent(title) && !F.isCharity(title)) return 'засідання, звіт чи трансляція';
  if (F.isReport(title) && !F.isHeld(title)) return 'звіт про минуле';
  if (F.isDigest(title)) return 'огляд багатьох подій';
  // На збір можна донатити звідки завгодно, тому збори для Кременчука чи Лубен теж беремо
  if (!source.city && F.isElsewhere(title) && !(asksMoney(item, title) && F.isRegion(title) && !F.isFar(title))) return 'інше місто';
  if (item.dated && ((!F.isGathering(title) && !F.isVictim(title) && !F.isGoal(title)) || F.isDone(title))) return 'допис не про захід';
  return '';
}
// Збір чи новина про чиюсь біду, у якій можуть бути реквізити
const asksMoney = (item, title) => item.aid || F.isFundraiser(title) || F.isVictim(title);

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
  return [...byDay.values()].sort((a, b) => (a.start < b.start ? -1 : 1)).slice(0, 5);
}
const hours = (d) => (!d.time ? '' : d.timeEnd ? ` ${d.time}–${d.timeEnd}` : ` о ${d.time}`);
const bySchedule = (days) => ({
  start: `${days[0].start}T${days[0].time || '00:00'}`,
  end: `${days[days.length - 1].start}T${days[days.length - 1].timeEnd || '23:59'}`,
  schedule: days.map((d) => `${Number(d.start.slice(8))} ${MONTHS[Number(d.start.slice(5, 7)) - 1]}${hours(d)}`).join('; '),
  slots: days.map((d) => `${d.start}T${d.time || '00:00'}`)
});

// До якого дня працюватиме те, що відкриють: «до 7 грудня, а потім з 12 до 13 грудня»
const LASTING = /відкри|запрацю|старту|розпоч|почн|ярмар|резиденц|виставк|містечк/iu;
const WORKING = /(?<!\p{L})(?:працю|діє|діятим|трива|чекатим|прийматим)\p{L}*/iu;
function closing(text, from) {
  const said = (s) => (WORKING.test(s) || /^до\s+\d/iu.test(s)) && !/збір|заяв|реєстр|квит/iu.test(s);
  const days = text.split(/\n|(?<=[.!?])\s+/).filter(said).flatMap((s) => findDates(s, from));
  return days.filter((d) => /^(?:until|range)$/.test(d.kind)).map((d) => d.end || d.start).filter((d) => d > from).sort().pop();
}

// «Новорічні подарунки дітям», «принесіть іграшки до Різдва»: строку не назвали, але після свята такий збір уже завершено
const HOLIDAYS = [['миколайчик', 'Миколая', '12-06'], ['різдвян', 'Різдва', '12-25'], ['новорічн', 'Нового\\s+року', '12-31']]
  .map(([word, name, day]) => [new RegExp(`(?<!\\p{L})${word}`, 'iu'), new RegExp(`(?<!\\p{L})до\\s+(?:дня\\s+)?(?:святого\\s+)?${name}(?!\\p{L})`, 'iu'), day]);
function season(title, text, said) {
  if ((F.isEvent(title) && !/акці/iu.test(title)) || F.isNeed(title)) return {};
  const [,, day] = HOLIDAYS.find(([word, till]) => word.test(title) || till.test(title) || (!F.isMoney(title) && till.test(text))) || [];
  const date = `${said.slice(0, 4)}-${day}`;
  return day && date > said ? { season: date } : {};
}

// Дата акції та її стан. Дату вигадувати не можна: якщо її не названо, так і позначаємо (undated).
// need — новина про чиюсь біду: названі в ній дні — це день обстрілу чи операції, датою збору може бути лише «до 5 січня»
function moment({ item, title, text, said, today, need }) {
  const past = (day) => ({ start: `${day}T00:00`, closed: true });
  if (F.isHeld(title)) {
    const day = heldOn(text, said);
    return day ? past(day.start) : { ...past(said), undated: true };
  }
  if ((need || F.isFundraiser(title)) && F.isClosed(title, text)) return { ...past(said), undated: true };
  const list = item.when || !SEVERAL.test(title) ? [] : severalDays(text, said);
  if (list.length > 1) return bySchedule(list);
  let when = item.when || pickDate({ title, text }, said);
  if (when && !item.when) {
    const donors = /донор|кров/iu.test(title) && when.time; // станція чекає на донорів певного дня з 8:00
    // «Корм приймають 3 січня о 12:00» або новина починається з «30 січня о 12:00 в парку»: сюди справді треба прийти
    const opens = () => findDates(text.slice(0, 90), said).some((d) => d.start === when.start && d.time) && !/операці|обстеж|комісі/iu.test(text.slice(0, 200));
    const bring = when.time && (!F.isMoney(title) || opens());
    if (need ? when.kind !== 'until' : F.isFundraiser(title) && when.kind === 'day' && !donors && !bring) when = null; // «5 січня операція» — це не дата збору
    else if (when.kind !== 'since' && (when.end || when.start) < said) {
      if (!F.isInvite(title) && !F.isAppeal(title)) return F.isEvent(title) ? past(when.end || when.start) : { why: 'новина про минуле' };
      when = null;
    } else if (F.isRaffle(title) && when.kind === 'day') when = { ...when, kind: 'until' }; // розіграш триває до дня, коли обирають переможця
    else if (when.kind === 'day' && /відкри(?:ється|ються|ють)(?!\p{L})/iu.test(title)) when = { ...when, kind: 'since' };
  }
  // «5 та 12 грудня з 14:00 до 16:00» — одна акція на два дні
  const days = ((when && when.days) || []).filter((d) => d >= said);
  if (days.length > 1) return bySchedule(days.map((start) => ({ ...when, start })));
  // «Триває зимова казка… до 7 грудня та з 12 по 13 грудня»: почалося ще до новини
  const open = when && /(?<!\p{L})(?:триває|працює|діє)(?!\p{L})/iu.test(title) && closing(text, said);
  if (open) return timing({ kind: 'until', start: open }, said);
  const end = when && /^(?:since|day)$/.test(when.kind) && LASTING.test(title) && closing(text, when.start);
  if (end) return timing({ ...when, kind: 'range', end, timeEnd: undefined }, said);
  // Резиденцію Миколая закривають після свята, навіть якщо дату не назвали
  const feast = when && when.kind === 'since' && /Микола[йяюєї]/u.test(title) && `${when.start.slice(0, 4)}-12-19`;
  if (when) return { ...timing(when, said), ...(feast > when.start && { season: feast }) };
  const stale = said < T.addDays(today, -keepUndated(title));
  if (stale && F.isRaffle(title)) return { ...past(said), undated: true };
  return stale ? null : { start: `${said}T00:00`, undated: true, ...(!need && season(title, text, said)) };
}

// «Ольга в лікарні, а квартира згоріла» — із заголовка не видно, що це збір, тому додаємо пояснення
const LOWER = /^(?:На|У|В|Для|До|Після|Через|З|Із|За|Під|Родина|Родині)(?=\s)/u;
const HELP = 'Потрібна допомога: ';
const explained = (title) => HELP + title.replace(LOWER, (w) => w.toLowerCase());

// Названо майбутній день («завтра» теж, а «сьогодні» й «у суботу» є мало не в кожній новині) — отже, це анонс, хоч би як його озаглавили
const isAhead = (d, said, today) => (d.end || d.start) >= today && d.vague !== 2 && !(d.vague && d.start === said);
const hasDateAhead = (text, said, today) => findDates(text, said).some((d) => /^(?:day|range)$/.test(d.kind) && isAhead(d, said, today));

// Повертає { event } або { why } — чому запис не став акцією (unread — не вдалося прочитати сторінку)
async function toEvent(source, item, ctx) {
  if (item.skip) return { why: item.skip };
  if (item.fund) return fundEvent(source, item, ctx);
  const { read, today } = ctx;
  if (item.standing) return standingEvent(source, item, today);
  let { title, published } = item;
  let why = unfit(source, item, title);
  if (why && !item.retitle) return { why };
  const lead = item.lead || '';
  const over = item.when ? T.daysBetween(item.when.end || item.when.start, today) : 0; // скільки днів тому завершилася
  if (over > KEEP_PAST) return { why: 'давно минула' };
  if (published && !item.when && T.daysBetween(published, today) > OLD_NEWS) return { why: 'давня публікація' };
  // Відкриваємо сторінку, якщо є благодійні слова або заголовок кудись запрошує, а подія ще не минула
  const hinted = F.charityScore(title, lead) + F.asksHelp(title) >= 1.5;
  const announces = F.mayInvite(title) || (!item.when && !F.isRoutine(title) && hasDateAhead(`${title}. ${lead}`, published ? T.dayOf(published) : today, today));
  const invites = !source.titleOnly && (item.must || (announces && (!F.isReport(title) || F.charityScore(title, lead) > 0))) && over <= 0;
  // Новину про чиюсь біду відкриваємо навмання: чи є в ній прохання допомогти, видно лише з тексту
  const guess = !item.text && !hinted && !invites && !source.titleOnly && F.isVictim(title);
  const fresh = !published || T.daysBetween(published, today) <= FRESH_NEWS;
  const maybe = fresh && !source.titleOnly && !F.isReport(title) && F.mayHelp(title);
  if (!item.text && !invites && !hinted && !guess && !maybe) return { why: 'немає благодійних слів' };

  let text = item.text || lead;
  let jars = item.jars || [];
  let failed = null; // чому сторінку не прочитано; unread — чи варто спробувати ще раз
  if (!item.text && !source.titleOnly) {
    try {
      const page = await read(item.url);
      if (page.text.length > text.length) text = page.text;
      jars = [...jars, ...(page.jars || [])];
      // Сторінка називається інакше, ніж допис: беремо її назву, якщо допис не говорить про збір ясніше
      const clearer = F.isFundraiser(title) && !F.isFundraiser(page.title) && !F.isReport(page.title);
      if (item.retitle && page.title.length > 20 && !clearer) title = page.title;
      published = published || page.published;
    } catch (err) {
      failed = { why: `сторінку не прочитано: ${err.message}`, unread: !err.gone };
      if (!text && !F.isCharity(title)) return failed;
    }
  }
  why = unfit(source, item, title) || (F.isProgram(title, text) && 'програма для учасників, а не акція');
  if (why) return { why };
  const pay = F.accounts([text, ...jars].join('\n'));
  const transfer = pay.length > 0 || F.byTransfer(text);
  const plea = F.isPlea(text);
  // У заголовку про благодійність ні слова — тоді дивимося, чи сказано про неї в самій новині, а не в оголошенні під нею
  const own = item.aid || F.isNeed(title) || F.charityScore(title, lead) >= 1.5 ? text : F.withoutPromo(text);
  // Запис рубрики «Допомога» з реквізитами чи закликом — це акція, навіть якщо в заголовку лише про обстріл чи хворобу
  const score = Math.max(F.charityScore(title, own) + F.asksHelp(title), !item.aid ? 0 : transfer || F.isInvite(title) ? F.ENOUGH : F.charityScore('', text) + 1);
  // Заголовок лише натякав — тоді в тексті має бути сказано ясніше
  const enough = item.text || invites || hinted || guess || (F.isNeed(title) && F.isOpened(text)) ? F.ENOUGH : F.ENOUGH + 0.5;
  if (score < enough) return { why: `замало ознак благодійності (${score} з ${enough})` };
  const all = `${title}\n${text}`;
  const money = F.isFundraiser(title) && F.isMoney(title);
  if (!source.city && !F.isPoltava(title, text) && !(asksMoney(item, title) && (money || transfer || plea) && F.isRegion(all))) return { why: 'інше місто' };

  const said = published ? T.dayOf(published) : today;
  // Заголовок незвичний, але названо майбутній день і годину або кличуть прийти. Сесії й наради не рахуються
  const planned = () => {
    const all = [title, ...own.split(/\n|(?<=[.!?])\s+/)].filter((s) => !F.isRoutine(s));
    return !F.isNeed(title) && all.some((s) => findDates(s, said).some((d) => isAhead(d, said, today) && (d.time || F.isCall(own))));
  };
  const known = item.lot || item.when || F.isInvite(title) || F.isAppeal(title) || F.isFundraiser(title) || F.isEvent(title) || F.isCall(title) || F.charityScore(title) >= F.ENOUGH
    || planned();
  // У такій новині мають просити допомогти саме цим людям: реквізити внизу бувають і для редакції чи для військових
  const call = plea || (transfer && (F.isOpened(text) || !(guess || item.dated)));
  if (!known && !(call && (item.aid || F.isNeed(title)))) return { why: 'немає заклику долучитися' };
  // Заголовок обіцяє вечір, а новина розповідає, що на зібране вже купили й передали, і нового дня не називає
  const ahead = () => all.split(/\n|(?<=[.!?…])\s+/).some((s) => !F.isReport(s) && findDates(s, said).some((d) => (d.end || d.start) > said));
  if (!item.when && !item.lot && !transfer && !plea && F.isTold(title, text) && !ahead()) return failed || { why: 'звіт про минуле' };
  const time = moment({ item, title, text, said, today, need: !known });
  if (!time) return { why: `без дати, оголошено давно (${said})` };
  if (time.why) return { why: time.why };
  // Блоги й канали: без дня беремо лише збори з реквізитами та акції, на які щось приносять
  const fund = (call && F.isVictim(title)) || (transfer && F.isGoal(title));
  if (item.dated && time.undated && !fund && !(F.isCharity(title) && (transfer || F.isNeeded(text)))) return { why: 'допис без дати' };
  // Ні заходу, ні збору, ні заклику прийти чи принести — це новина або стаття на благодійну тему
  const timed = !time.undated && (F.isInvite(title) || !time.start.endsWith('T00:00')); // названо день і годину
  const clear = !known || timed || item.lot || item.when || F.isFundraiser(title) || F.isRaffle(title) || F.isEvent(title) || F.isCall(all);
  if (!clear) return failed || { why: 'немає заклику долучитися' };
  if (T.dayOf(time.end || time.start) < T.addDays(today, time.since ? -KEEP_SINCE : time.undated && !time.closed ? -KEEP_FUND : -KEEP_PAST)) return { why: 'давно минула' };

  const name = known ? title : explained(title);
  const category = F.category(name, text, !time.undated && !time.end);
  // Кошти переказують онлайн, а речі й кров онлайн не передаси
  const remote = money || ((transfer || plea) && (!known || (F.isFundraiser(title) && category !== 'blood' && category !== 'collect')));
  // Вулиця в новині про постраждалих — це адреса їхнього будинку чи лікарні, а не місце акції
  const place = item.venue ? F.knownPlace(item.venue) || quotes(item.venue) : quotes(remote && F.isNeed(title) ? F.labelled(all) : F.venue(all));
  const online = item.online || (!place && (remote || F.isOnline(all) || (transfer && F.isRaffle(title))));
  return {
    event: {
      id: idOf(source, item.url),
      title: quotes(snippet(name, 160)),
      category,
      ...time,
      venue: online ? place || 'Онлайн' : place,
      ...(online && { online: true }),
      ...(item.lot && { lot: item.lot }),
      organizer: item.organizer || F.organizer(text),
      price: item.price || F.price(all) || (transfer || remote || F.isRaffle(title) ? 'За донат' : ''),
      summary: F.summary(title, item.about || text),
      published: said,
      ...(pay.length && { pay }),
      ...(F.isEvent(title) && { quoted: names(text).slice(0, 12) }),
      sources: link(source, item.url, said)
    }
  };
}

// Чи варто показати відхилений запис у перевірці: причина не однозначна або в записі є благодійні слова
const CLEAR = /^(?:немає благодійних слів|давня публікація|давно минула|збір завершено|інша область)/;
const isDoubtful = (item, why) => !CLEAR.test(why) && Boolean(item.must || item.aid || F.isInvite(item.title) || F.isVictim(item.title) || F.charityScore(item.title, item.lead) > 0);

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
const COMMON = /^(?:полтав|благод|відбуд|провед|запрош|акці|захід|заход|місті|місто|грудн|січн|лютог|берез|квітн|травн|черв|липн|серпн|верес|жовтн|листоп|програм|який|якого|разом|буде|наш|збір|збира|збор|кошт|гроші|донат|розігр|розіграш|допом|потріб|потреб|лікуван|родин|терміно|гривен|мільйон|військ|захисн|відкри|оголо|трива|після|через|різдв|новор|свято|квитк|день|сьогодн|завтра|вчора|вперше|цьогор|всеукр|долуч|прос[ия]|клас(?:у|и|ів|ах|ом)?$|виготовл|20\d\d$)/;
// А після обстрілу такі слова є в новинах про кожну з постраждалих родин
const DAMAGE = /^(?:атак|обстр|удар|влуч|дрон|шахед|ракет|ворож|росій|зруйн|пошкод|знищ|згор|постражд|поран|внаслід|кварт|будин|будівл|житл|домів|відновл|ремонт|втрат|залиш|кременч)/;
// «Забіг» і «Забігу», «рак» і «раком», «маска» й «маску» — одне слово: порівнюємо початки без закінчень
const ENDING = /(?:[оеє]ві|ами|ями|ого|ому|ими|іми|ої|ою|ею|єю|[иі]й|[иі]м|[иі]х|[ії]в|ей|[оеє]м|[ая]м|[ая]х|[аяуюоеєиіїйь])$/;
const stem = (w) => {
  const base = w.replace(ENDING, '');
  return (base.length > 2 ? base : w).slice(0, 5);
};
// Вік — одне слово разом із числом: «12-річний» і «23-річна» нічого спільного не мають
const tokens = (s) => s.toLowerCase().replace(/(\d+)\s?[–-]\s?річн/gu, '$1річн').split(/[^\p{L}\d]+/u).filter((w) => w.length > 3 && !COMMON.test(w));
// Кожну акцію порівнюємо з усіма іншими, тому розібраний рядок запам’ятовуємо, а не розбираємо щоразу
function memo(f) {
  const known = new Map();
  return (s) => {
    if (!known.has(s)) {
      if (known.size > 2000) known.clear();
      known.set(s, f(s));
    }
    return known.get(s);
  };
}
const words = memo((s) => new Set(tokens(s).map(stem)));
const shared = (x, y) => [...x].filter((w) => y.has(w)).length;
const plain = (s) => s.toLowerCase().replace(/[^\p{L}\d]+/gu, ' ').trim();
const lastDay = (e) => (e.openEnded ? '9999-12-31' : T.dayOf(e.end || e.start));

// Назва в лапках: «Забіг звіздарів» в одному заголовку і в описі іншої новини, хоч би в якому відмінку
const names = (s) => (s.match(/«[^»]{4,60}»|"[^"]{4,60}"|“[^”]{4,60}”/g) || []).map((x) => x.slice(1, -1).toLowerCase().trim()).filter((x) => !/^(?:шахед|герань|дія|монобанк)/.test(x));
function mentions(a, b) {
  const text = `${b.title} ${b.summary}`.toLowerCase();
  const known = words(text);
  return names(a.title).some((n) => text.includes(n) || (words(n).size > 1 && shared(words(n), known) === words(n).size));
}

// Люди й родини в новині. Назви місць, свят і установ та посадовці, яких цитують у багатьох новинах, не рахуються
const NOT_PERSON = /^(?:Полтав|Україн|Кременч|Миргород|Лубн|Росі|Одес|Харків|Київ|Донеч|Запоріж|Європ|Німеч|Польщ|Різдв|Нов|Центр|Свят(?!осл)|День|Дня|Микола[йяюєї]|Гогол|Короленк|Котляревськ|Ярошенк|Кричевськ|Притул|Перемог|Незалежн|Соборн|Гідност|Свобод|Захис|Геро|Збройн|Сил|Національн|Міжнародн|Корпусн|Театральн|Зеленськ|Когут|Ямщиков|Пархоменк|Малецьк)/u;
const proper = (list) => new Set((list || []).filter((w) => !NOT_PERSON.test(w)).map((w) => stem(w.toLowerCase())));
const unquoted = (s) => s.replace(/«[^»]*»/g, '.');
// «Данила Вербенка», «Вербенко Данило Ігорович» → основи слів
const people = memo((s) => (unquoted(s).match(/\p{Lu}[\p{Ll}’]{2,}(?: \p{Lu}[\p{Ll}’]{2,}){1,2}/gu) || []).map((x) => proper(x.split(' '))).filter((x) => x.size > 1));
// Кого цитують («повідомив Марко Гончар»), той не просить про допомогу: такі речення пропускаємо
const QUOTED = /повідоми|розпові|зазнач|наголоси|написа|за\s+(?:словами|даними)|начальни|очільни|(?<!\p{L})голов[аи](?!\p{L})|речни|депутат/iu;
const unsaid = memo((s) => s.split(/(?<=[.!?…])\s+/).filter((x) => !QUOTED.test(x)).join(' '));
const about = (e) => people(`${e.title}. ${unsaid(e.summary)}`);
const families = memo((s) => proper(s.match(/(?<=(?:[Рр]один|[Сс]ім’)\p{L}* )\p{Lu}[\p{Ll}’]{3,}(?![\p{L}’]| \p{Lu})/gu))); // «родині Вербицьких»
// Одне ім’я вміщається в іншому: «Данило Вербенко» і «Вербенко Данило Ігорович», але не «Волонтерка Олена Бойко» й «Волонтерка Олена Коваль»
const metAs = (x, y) => x.flatMap((p) => y.filter((q) => shared(p, q) > 1 && shared(p, q) === Math.min(p.size, q.size)).map(() => p))[0];

// Чи це допомога тій самій людині або родині. null — із новин цього не видно
const GEAR = /(?<!\p{L})(?:авт(?:о(?!р)|івк)|машин|пікап|позашлях|дрон|fpv|бпла|квадрокоптер|реб(?!\p{L})|раці|генератор|зарядн|старлінк|starlink|ecoflow|тепловіз|приціл|нагрівач|обладнан|спорядж|технік|сітк)/iu;
function sameCase(a, b) {
  if (shared(families(a.title), families(b.title))) return true;
  const person = metAs(about(a), about(b));
  // Ті самі реквізити на різних сайтах — той самий збір, хоч би як назвали новину, аби лише не названо різних людей
  const named = (e) => people(e.title).length + families(e.title).size > 0;
  const enough = a.sources[0].title === b.sources[0].title ? 2 : 1; // спільних слів у заголовках
  if ((a.pay || []).some((x) => (b.pay || []).includes(x)) && shared(words(a.title), words(b.title)) >= enough && !(named(a) && named(b) && !person)) return true;
  const beyond = (x, y) => [...x].some((w) => y.has(w) && !person.has(w) && w !== 'волон'); // чи є спільне, крім імені
  if (person) {
    // Хворому чи погорільцю збирають одне й те саме, а волонтер — то на авто, то на дрони: тоді має збігтися й мета
    if (GEAR.test(a.title + b.title)) return beyond(words(a.title), words(b.title));
    // Ім’я є лише в описах — тоді має збігтися ще й те, що сталося: журналістів і посадовців згадують у різних новинах
    if ([a, b].some((e) => people(e.title).some((p) => shared(p, person) > 1))) return true;
    const same = (x, y) => beyond(words(x.title), words(`${y.title} ${y.summary}`));
    if (same(a, b) || same(b, a)) return true;
  }
  return people(a.title).length && people(b.title).length ? false : null; // у заголовках названо різних людей
}

const isPersonal = memo((title) => F.isFundraiser(title) || F.isNeed(title));
const caseWords = memo((title) => new Set(tokens(title).filter((w) => !DAMAGE.test(w)).map(stem)));
const hourOf = (e) => (e.timeTBA || e.undated || e.start.endsWith('T00:00') ? '' : e.start);
// Скільки днів між акціями; 0 — строки перетинаються
const apart = (a, b) => Math.max(0, T.daysBetween(lastDay(a), T.dayOf(b.start)), T.daysBetween(lastDay(b), T.dayOf(a.start)));
const near = (a, b) => apart(a, b) <= (a.undated || b.undated ? KEEP_FUND : 0);

const isPost = (e) => e.sources[0].url.startsWith('https://t.me/');
function sameEvent(a, b) {
  if (a.lot && b.lot) return a.lot === b.lot;
  if (a.sources.some((s) => b.sources.some((x) => x.url === s.url))) return true;
  if (!near(a, b) || (a.raised !== undefined && b.raised !== undefined)) return false; // два збори з одного списку — різні
  if (plain(a.title) === plain(b.title)) return true;
  const undated = a.undated || b.undated;
  const raffles = F.isRaffle(a.title) && F.isRaffle(b.title);
  // Кілька дописів каналу про захід на ту саму годину — один захід
  const sameChannel = isPost(a) && isPost(b) && a.sources[0].title === b.sources[0].title;
  const until = (e) => !e.timeTBA && !e.undated && (e.end || e.start);
  if (!raffles && sameChannel && until(a) && until(a) === until(b)) return true;

  const personal = !raffles && [a, b].every((e) => isPersonal(e.title));
  const gathering = (e) => F.isEvent(e.title) && !e.undated;
  if (personal && !gathering(a) && !gathering(b)) {
    const same = sameCase(a, b);
    if (same !== null) return same;
  } else if (personal && !(F.isEvent(a.title) && F.isEvent(b.title))) return false; // концерт на лікування й сам збір — різні акції

  const [x, y] = [a, b].map((e) => (personal ? caseWords(e.title) : words(e.title)));
  const common = shared(x, y);
  if (raffles && a.end && a.end === b.end) return common >= (sameChannel ? 2 : 1);
  if ((mentions(a, b) || mentions(b, a)) && (!undated || common >= 2)) return true;
  const share = common / Math.max(1, Math.min(x.size, y.size));
  if (common >= 3 && share >= 0.5) return true;
  const both = (test) => test(a.title) && test(b.title);
  const [here, there] = [a, b].map((e) => (/^(?:м\.\s*)?Полтава$/iu.test(e.venue) ? '' : e.venue)); // «Полтава» місця не уточнює
  const otherHour = hourOf(a) && hourOf(b) && hourOf(a) !== hourOf(b);
  const samePlace = here && there && (here.includes(there) || there.includes(here)); // «Соборний майдан» і «Соборний майдан, 1»
  const otherPlace = here && there && !samePlace;
  const clash = otherHour || otherPlace;

  // Допис каналу перелічує кілька тренінгів, а в афіші кожен окремо — це той самий захід
  if (common && ((a.slots || []).includes(b.start) || (b.slots || []).includes(a.start))) return true;
  // Той самий час початку і те саме місце чи два спільні слова в назвах, або всі слова однієї назви є в описі другої новини
  const told = (one, other) => { const w = [...words(one.title)]; return w.length > 1 && w.every((x) => words(`${other.title} ${other.summary}`).has(x)); };
  // «Теплий вечір» і «Теплий квартирник» о 18:00: в обох описах та сама школа «…»
  const inside = (e) => names(`${e.title} ${e.summary}`);
  const alike = () => common >= 2 || told(a, b) || told(b, a) || (common && inside(a).some((n) => inside(b).includes(n)));
  if (!raffles && both(F.isGathering) && hourOf(a) && hourOf(a) === hourOf(b) && !clash && (samePlace || alike())) return true;
  // «26 грудня відбудеться забіг Звіздарів» і «Полтава долучилася до забігу Звіздарів»: коротша назва вся є в довшій.
  // Місце можуть назвати по-різному, «Соборний майдан» і «кав’ярня «Затишок», але тоді цей заклад має бути в обох новинах
  const named = common >= 2 && (a.quoted || []).some((n) => (b.quoted || []).includes(n));
  return both(F.isEvent) && share === 1 && apart(a, b) <= 10 && !otherHour && (otherPlace ? named : common >= (a.venue && b.venue ? 1 : 2));
}
// За рівних умов — новина на сайті, а не допис каналу, і заголовок, до якого не довелося додавати пояснення
const richness = (e) => (e.closed ? 0 : 5) + (e.undated ? 0 : 4) + (e.timeTBA ? 0 : 2) + (hourOf(e) ? 1 : 0) + (e.venue ? 2 : 0) + (e.price ? 1 : 0) + (e.organizer ? 1 : 0) + (e.end ? 1 : 0)
  + (isPost(e) ? 0 : 0.5) + (e.title.startsWith(HELP) ? 0 : 0.25);

// Найповніший запис лишається на картці, з решти беремо те, чого в ньому немає, і посилання
function add(card, e) {
  if (!card.venue && e.venue) Object.assign(card, { venue: e.venue, ...(e.online && { online: true }) });
  for (const k of ['organizer', 'price', 'summary']) if (!card[k] && e[k]) card[k] = e[k];
  // Пізніша новина знає більше: захід відбувся, збір закрили
  if (card.undated && !card.closed && e.closed && e.published > card.published) Object.assign(card, { start: e.start, undated: e.undated, closed: true });
  // Другий допис того самого каналу як окреме джерело не показуємо
  for (const s of e.sources) if (!card.sources.some((x) => x.url === s.url || (x.title === s.title && s.url.startsWith('https://t.me/')))) card.sources.push(s);
}

function mergeEvents(events) {
  const groups = [];
  for (const e of events.slice().sort((a, b) => richness(b) - richness(a))) {
    // Порівнюємо з кожною новиною групи: у першій могло не бути імені, яке є в другій. Новина може поєднати й дві групи
    const [group, ...others] = groups.filter((g) => near(g[0], e) && g.some((x) => sameEvent(x, e)));
    if (!group) { groups.push([e]); continue; }
    group.push(...others.flat(), e);
    others.forEach((g) => groups.splice(groups.indexOf(g), 1));
  }
  const cards = groups.map(([best, ...rest]) => {
    const card = { ...best, sources: best.sources.slice() };
    rest.forEach((e) => add(card, e));
    return card;
  });
  return cards.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : a.title.localeCompare(b.title, 'uk')));
}

module.exports = { toEvent, mergeEvents, stillOn, expired, idOf, isDoubtful };
