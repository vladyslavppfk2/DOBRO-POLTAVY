/*
 * «Ми готові. Полтава» — телеграм-канал волонтерів. Розіграші за донат виходять під номерами: «Лот №390 благодійного
 * розіграшу…», у дописі є приз, внесок і день, коли обирають переможця. З інших дописів беремо лише заходи з датою
 * й прохання допомогти людям, під якими є номер картки.
 */
const { channel } = require('../telegram');

const NAME = 'Ми готові. Полтава';

module.exports = {
  id: 'gotovi',
  name: `«${NAME}»`,
  url: 'https://t.me/s/my_gotovi_poltava',
  what: 'телеграм-канал волонтерів: розіграші за донат і заходи',
  city: true,
  feed: true,
  async collect(ctx) {
    const items = await channel(ctx, 'my_gotovi_poltava', { words: ['лот', 'благодійний', 'донат', 'розіграш', 'картки'] });
    // Про той самий лот пишуть кілька разів: найповніший допис — найдовший
    const lots = new Map();
    for (const x of items) if (x.lot && x.text.length > (lots.get(x.lot)?.text.length || 0)) lots.set(x.lot, x);
    return [
      ...[...lots.values()].map((x) => ({ ...x, venue: `Телеграм-канал «${NAME}»`, organizer: `Волонтери каналу «${NAME}»` })),
      ...items.filter((x) => !x.lot).map((x) => ({ ...x, dated: true }))
    ];
  }
};
