/*
 * Налаштування сторінки: погода й категорії. Акцій тут немає: їх збирає сервер із сайтів-джерел (js/live.js).
 */
window.DP_CONFIG = {
  /*
   * Погода в Полтаві (js/weather.js).
   * Живий прогноз береться з Open-Meteo (безкоштовно, без ключа, дані CC BY 4.0).
   * snapshot — збережений прогноз на випадок, коли сайт не може звернутися до Open-Meteo
   * (немає інтернету або сторінку відкрито у пісочниці, що блокує запити до інших сайтів).
   * Формат snapshot такий самий, як у кеші: fetched — київський час, code — код погоди WMO.
   */
  weather: {
    place: 'Полтава',
    lat: 49.5892,
    lon: 34.5537,
    snapshot: {
      fetched: '2026-12-22T16:41',
      source: null,
      current: { time: '2026-12-22T16:41', temp: 3.2, code: 3, isDay: false },
      days: [
        { date: '2026-12-22', code: 3, max: 6.1, min: 1.1, pop: 10 },
        { date: '2026-12-23', code: 3, max: 2.8, min: 1.1, pop: 10 },
        { date: '2026-12-24', code: 53, max: 1.9, min: 0.6, pop: 30 },
        { date: '2026-12-25', code: 63, max: 1.5, min: -0.3, pop: 60 },
        { date: '2026-12-26', code: 3, max: 0.1, min: -1.4, pop: 20 },
        { date: '2026-12-27', code: 3, max: -0.3, min: -1.3, pop: 15 },
        { date: '2026-12-28', code: 3, max: 0.7, min: -0.8, pop: 15 },
        { date: '2026-12-29', code: 3, max: 2.2, min: 0.5, pop: 15 }
      ]
    }
  },

  categories: [
    { id: 'fund',      label: 'Збір коштів',  one: 'Збір коштів',  icon: 'heart' },
    { id: 'blood',     label: 'Донорство',    one: 'Донорство',    icon: 'drop' },
    { id: 'fair',      label: 'Ярмарки',      one: 'Ярмарок',      icon: 'stall' },
    { id: 'culture',   label: 'Культура',     one: 'Культура',     icon: 'note' },
    { id: 'sport',     label: 'Спорт',        one: 'Спорт',        icon: 'medal' },
    { id: 'animals',   label: 'Тварини',      one: 'Тварини',      icon: 'paw' },
    { id: 'kids',      label: 'Дітям',        one: 'Дітям',        icon: 'balloon' },
    { id: 'volunteer', label: 'Волонтерство', one: 'Волонтерство', icon: 'people' },
    { id: 'collect',   label: 'Збір речей',   one: 'Збір речей',   icon: 'box' }
  ]
};
