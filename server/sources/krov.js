/*
 * Полтавська обласна станція переливання крові.
 *  — На головній сторінці є графік прийому донорів: з нього виходить постійна акція;
 *  — новини станції («День донора» тощо) проходять звичайний відбір.
 */
const cheerio = require('cheerio');
const { cards, paragraphs } = require('../html');
const { snippet } = require('../text');
const { allOf, unique, stampOf, leadOf } = require('./common');

const HOME = 'https://kppospk.pl.ua';
const HOURS = /\d{1,2}[:.]\d{2}\s*(?:[-–]|до)\s*\d{1,2}[:.]\d{2}/;
const DAY = '(?:пн|вт|ср|чт|пт|сб|нд)';

// «Пн-Пт: 8:00-14:00», «друга та четверта субота 9:00-13:00». День може стояти окремим рядком над годинами
function schedule(lines) {
  const found = lines.flatMap((line, i) => {
    if (!HOURS.test(line) || line.length > 160) return [];
    const named = /\p{L}{2}/u.test(line.replace(HOURS, ''));
    const above = !named && lines[i - 1] && lines[i - 1].length < 60 && !HOURS.test(lines[i - 1]) ? lines[i - 1] : '';
    return [`${above} ${line}`.trim().replace(/[\s.,;]+$/, '')];
  });
  return [...new Set(found)].slice(0, 2).join('; ').toLowerCase()
    .replace(/(\d)\s*[-–]\s*(?=\d{1,2}[:.])/g, '$1–')
    .replace(new RegExp(`(${DAY})\\s*[-–]\\s*(?=${DAY})`, 'gu'), '$1–');
}

async function donors({ page }) {
  const lines = paragraphs(cheerio.load(await page(`${HOME}/`)).root()[0]);
  const about = lines.filter((l) => l.length > 60 && /донор/iu.test(l) && !HOURS.test(l));
  if (!lines.some((l) => /донор/iu.test(l))) return [];
  return [{
    title: 'Донорство крові: станція переливання приймає донорів',
    url: `${HOME}/`,
    lead: snippet(about.join(' ')),
    standing: {
      id: 'donorstvo',
      category: 'blood',
      schedule: schedule(lines),
      venue: 'Полтавська обласна станція переливання крові, вул. Шевченка, 23',
      organizer: 'Полтавська обласна станція переливання крові',
      price: 'Безоплатно'
    }
  }];
}

async function news({ page, today }) {
  return cards(await page(`${HOME}/news`), HOME, /^\/news\/[^/]+$/)
    .map((c) => ({ title: c.title, url: c.url, lead: leadOf(c), published: stampOf(c, today), must: true }));
}

module.exports = {
  id: 'krov',
  name: 'Станція переливання крові',
  url: `${HOME}/`,
  what: 'графік прийому донорів і новини',
  collect: async (ctx) => unique(await allOf([donors(ctx), news(ctx)]))
};
