/*
 * Усі джерела. Щоб додати ще один сайт, опишіть його так само і впишіть сюди:
 *   { id, name, url, what, city?, feed?, titleOnly?, collect(ctx) → [{ title, url, published?, lead?, text?, when?, must?, aid?… }] }
 *   city      — сайт лише про Полтаву, місто не перевіряємо
 *   feed      — анонси з часом зникають зі списку, тому знайдені акції пам’ятаємо, доки вони не завершаться
 *   titleOnly — у списку вже є все потрібне, сторінки не відкриваємо
 *   when      — дата події, якщо вона є вже в списку; інакше її знайдуть у тексті
 *   must      — прочитати сторінку повністю, навіть якщо із заголовка не видно, що акція благодійна
 *   aid       — запис із рубрики «Допомога»: це прохання допомогти, хоч би який був заголовок
 *   retitle   — заголовок узяти зі сторінки новини (допис у каналі починається по-різному)
 *   dated     — брати лише заходи з датою та прохання допомогти людям, під якими є реквізити
 *   jars      — посилання на банки збору: за ними впізнаємо той самий збір на різних сайтах
 *   skip      — причина не брати запис, яку видно вже в списку
 *   lot       — номер лота благодійного розіграшу
 *   fund      — це збір із сумою: { open, raised, percent або goal, end?, approx?, paused?, category?, summary? };
 *               approx — день завершення приблизний, paused — донати тимчасово не приймають
 *   standing  — це постійна акція з графіком: { id, category, schedule, venue, organizer, price }
 *   ctx       — { page(url), today, remember(ключ, строк, функція) }
 */
module.exports = [
  require('./kultura'),
  require('./rada'),
  require('./kuda'),
  require('./kolo'),
  require('./internet-bilet'),
  require('./poltava-to'),
  require('./zmist'),
  require('./gotovi'),
  require('./misto'),
  require('./suspilne'),
  require('./khvylia'),
  require('./krov'),
  require('./nadiia')
];
