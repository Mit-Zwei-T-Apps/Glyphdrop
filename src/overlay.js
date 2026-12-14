'use strict';
window.api.onPreview(({ code, char }) => {
  document.getElementById('code').textContent = code;
  document.getElementById('char').textContent = char;
});
