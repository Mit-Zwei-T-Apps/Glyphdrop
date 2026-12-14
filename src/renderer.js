'use strict';
const $ = (id) => document.getElementById(id);

function render({ settings, strings, error }) {
  document.querySelectorAll('[data-t]').forEach((el) => { el.textContent = strings[el.dataset.t]; });
  $('keys').textContent = settings.activation
    .map((k) => strings.names[k] ?? k.replace(/^Key/, ''))
    .join(' + ');
  for (const id of ['topRow', 'preview', 'autostart']) $(id).checked = settings[id];
  $('base').value = String(settings.base);
  $('language').value = settings.language;
  $('error').hidden = !error;
  $('error').textContent = error === 'LINUX_PERMISSION' ? strings.linux : error;
  $('recording').hidden = true;
}

for (const id of ['topRow', 'preview', 'autostart', 'base', 'language']) {
  $(id).addEventListener('change', async (event) => {
    const el = event.target;
    const value = el.type === 'checkbox' ? el.checked : id === 'base' ? Number(el.value) : el.value;
    render(await window.api.save({ [id]: value }));
  });
}
$('change').addEventListener('click', () => {
  $('change').blur();
  $('recording').hidden = false;
  window.api.record();
});
window.api.onRecorded(render);
window.api.state().then(render);
