/* Ochrona przed clickjackingiem.
 *
 * GitHub Pages nie pozwala ustawić nagłówków X-Frame-Options ani
 * CSP frame-ancestors, więc strona sprawdza w JS, kto ją osadza. Dozwolony jest
 * wyłącznie pulpit-agregator właściciela (ten sam host github.io) oraz localhost.
 * Przeglądarki bez location.ancestorOrigins (Firefox) nie dają tej informacji –
 * tam ochrona nie jest egzekwowana (ograniczenie platformy).
 *
 * Dodatkowo oznacza <html class="in-frame">, żeby style ukryły własny pasek tytułu,
 * gdy aplikacja działa jako okno wewnątrz pulpitu.
 */
(function () {
  'use strict';

  var ALLOWED_PARENTS = [
    'https://susiemay.github.io',
    'http://localhost',
    'http://127.0.0.1'
  ];

  if (window.self === window.top) {
    if (window.location.hostname === 'susiemay.github.io') {
      window.location.replace('https://susiemay.github.io/A/');
    }
    return;
  }
  document.documentElement.classList.add('in-frame');

  var ancestors = window.location.ancestorOrigins;
  if (!ancestors || !ancestors.length) return;

  function allowed(origin) {
    return ALLOWED_PARENTS.some(function (base) {
      return origin === base || origin.indexOf(base + ':') === 0;
    });
  }

  for (var i = 0; i < ancestors.length; i++) {
    if (!allowed(ancestors[i])) {
      window.stop();
      document.documentElement.textContent = '';
      var msg = document.createElement('p');
      msg.textContent = 'Ta strona nie może być wyświetlana w obcej ramce.';
      document.documentElement.appendChild(document.createElement('body')).appendChild(msg);
      return;
    }
  }
})();
