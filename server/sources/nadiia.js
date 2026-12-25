/*
 * Благодійний фонд «Сподіваюсь і вірю»: збори на лікування. У картці — ім’я, вік і область, дата, потрібна й зібрана суми.
 * Беремо лише збори для жителів Полтави й області. Прізвища й діагнози дітей не копіюємо: вони є на сторінці фонду.
 */
const { cards } = require('../html');
const { stampOf } = require('./common');

const HOME = 'https://www.ucccf-help.org.ua';
const WHO = /^\S+\s+(\p{Lu}[\p{L}’-]+),\s*(\d+)\s+(рок\p{L}+|рік)/u; // «Прізвище Ім’я, 7 років, Полтавська обл.»
const sum = (text, label) => Number((new RegExp(`${label}:?\\s*(\\d[\\d\\s]*)`, 'iu').exec(text)?.[1] || '0').replace(/\s/g, ''));

module.exports = {
  id: 'nadiia',
  name: 'Фонд «Сподіваюсь і вірю»',
  url: `${HOME}/ua`,
  what: 'збори на лікування дітей із Полтавщини',
  collect: async ({ page, today }) => (
    cards(await page(`${HOME}/ua`), HOME, /^\/ua\/podderzhivaemye-missiej-deti\/[^/]+\/?$/).map((c) => {
      const who = WHO.exec(c.title);
      const text = c.pieces.join(' ');
      const local = /Полтав/u.test(c.title);
      return {
        title: who ? `Збір на лікування: ${who[1]}, ${who[2]} ${who[3]}` : c.title,
        url: c.url,
        published: stampOf(c, today),
        ...(!local && { skip: 'інша область' }),
        ...(local && who && {
          fund: {
            open: true,
            goal: sum(text, 'Необхідно'),
            raised: sum(text, 'Зібрано'),
            category: Number(who[2]) < 18 ? 'kids' : 'fund',
            summary: `Благодійний фонд збирає кошти на лікування: ${/м\.\s*Полтава/u.test(c.title) ? 'Полтава' : 'Полтавська область'}. Реквізити й подробиці — на сторінці фонду.`
          }
        })
      };
    })
  )
};
