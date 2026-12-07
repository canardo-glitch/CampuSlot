(function () {
  'use strict';

  var storageKey = 'campuslot-theme';
  var savedTheme = null;
  try {
    savedTheme = localStorage.getItem(storageKey);
  } catch (error) {
    savedTheme = null;
  }

  var media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  var followsSystem = savedTheme !== 'dark' && savedTheme !== 'light';
  var currentTheme = followsSystem && media && media.matches ? 'dark' : (savedTheme === 'dark' ? 'dark' : 'light');

  function applyTheme(theme) {
    currentTheme = theme;
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    document.querySelectorAll('[data-theme-toggle]').forEach(function (button) {
      var label = theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
      button.setAttribute('aria-label', label);
      button.setAttribute('title', label);
    });
  }

  applyTheme(currentTheme);
  document.addEventListener('DOMContentLoaded', function () {
    applyTheme(currentTheme);
  });

  document.addEventListener('click', function (event) {
    var button = event.target.closest('[data-theme-toggle]');
    if (!button) return;
    var nextTheme = currentTheme === 'dark' ? 'light' : 'dark';
    applyTheme(nextTheme);
    try {
      localStorage.setItem(storageKey, nextTheme);
    } catch (error) {
      // The selected theme remains active for this page when storage is unavailable.
    }
  });

  if (media) {
    var onSystemThemeChange = function (event) {
      if (followsSystem) applyTheme(event.matches ? 'dark' : 'light');
    };
    if (media.addEventListener) media.addEventListener('change', onSystemThemeChange);
    else if (media.addListener) media.addListener(onSystemThemeChange);
  }

  window.addEventListener('storage', function (event) {
    if (event.key !== storageKey) return;
    followsSystem = !event.newValue;
    applyTheme(event.newValue === 'dark' ? 'dark' : event.newValue === 'light' ? 'light' : media && media.matches ? 'dark' : 'light');
  });
})();
