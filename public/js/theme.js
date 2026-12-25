/* Збережена тема застосовується ще до відмалювання сторінки, щоб не було «спалаху» */
(() => {
  try {
    const saved = localStorage.getItem('dp-theme');
    if (saved === 'light' || saved === 'dark') document.documentElement.setAttribute('data-theme', saved);
  } catch (err) { /* сховище заборонено — лишається тема системи */ }
})();
