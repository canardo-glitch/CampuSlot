(function () {
  var tokenMeta = document.querySelector('meta[name="csrf-token"]');
  if (!tokenMeta) return;

  function addToken(form) {
    var method = (form.method || 'get').toUpperCase();
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return;

    var input = form.querySelector('input[name="_csrf"]');
    if (!input) {
      input = document.createElement('input');
      input.type = 'hidden';
      input.name = '_csrf';
      form.appendChild(input);
    }
    input.value = tokenMeta.content;
  }

  document.querySelectorAll('form').forEach(addToken);
  document.addEventListener('submit', function (event) {
    if (event.target instanceof HTMLFormElement) addToken(event.target);
  }, true);
})();
