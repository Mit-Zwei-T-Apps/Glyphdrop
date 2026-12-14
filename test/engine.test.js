'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { Engine, toChar } = require('../src/engine');

function setup(settings) {
  const log = [];
  const engine = new Engine(settings, {
    send: (t) => log.push(['send', t]),
    tap: (k) => log.push(['tap', k]),
    recorded: (k) => log.push(['recorded', k])
  });
  const press = (...keys) => keys.map((k) => [engine.handle(k, true), engine.handle(k, false)]);
  const down = (k) => engine.handle(k, true);
  const up = (k) => engine.handle(k, false);
  return { engine, log, press, down, up };
}

test('Alt + numpad types the hex code point on release', () => {
  const { log, press, down, up } = setup();
  assert.strictEqual(down('AltLeft'), false);
  press('Numpad2', 'Numpad1', 'Numpad9', 'Numpad2');
  assert.deepStrictEqual(log, []);
  up('AltLeft');
  assert.deepStrictEqual(log, [['send', '→']]);
});

test('hex letters, backspace and emoji', () => {
  const { log, press, down, up } = setup();
  down('AltLeft');
  press('Numpad1', 'KeyF', 'Numpad6', 'Numpad0', 'Numpad0', 'Numpad9', 'Backspace');
  up('AltLeft');
  assert.deepStrictEqual(log, [['send', '😀']]);
});

test('top row only when enabled', () => {
  const off = setup();
  off.down('AltLeft');
  assert.strictEqual(off.down('Digit4'), false);
  const on = setup({ topRow: true });
  on.down('AltLeft');
  on.press('Digit4', 'Digit0');
  on.up('AltLeft');
  assert.deepStrictEqual(on.log, [['send', '@']]);
});

test('shortcuts stay untouched', () => {
  const { down, up, log } = setup();
  down('AltLeft');
  assert.strictEqual(down('KeyF'), false);
  up('KeyF');
  assert.strictEqual(down('Tab'), false);
  up('Tab'); up('AltLeft');
  down('ControlLeft'); down('AltLeft');
  assert.strictEqual(down('Numpad1'), false);
  assert.deepStrictEqual(log, []);
});

test('escape cancels, decimal mode works', () => {
  const a = setup();
  a.down('AltLeft'); a.press('Numpad4', 'Numpad0', 'Escape'); a.up('AltLeft');
  assert.deepStrictEqual(a.log, []);
  const b = setup({ base: 10 });
  b.down('AltLeft'); b.press('Numpad8', 'Numpad5', 'Numpad9', 'Numpad4'); b.up('AltLeft');
  assert.deepStrictEqual(b.log, [['send', '→']]);
});

test('combination sends only after all activation keys are released', () => {
  const { down, up, press, log } = setup({ activation: ['ControlRight', 'ShiftRight'] });
  down('ControlRight'); down('ShiftRight');
  press('Numpad4', 'Numpad0');
  up('ShiftRight');
  assert.deepStrictEqual(log, []);
  up('ControlRight');
  assert.deepStrictEqual(log, [['send', '@']]);
});

test('non modifier activation key keeps its function when tapped', () => {
  const { down, up, press, log } = setup({ activation: ['CapsLock'] });
  assert.strictEqual(down('CapsLock'), true);
  assert.strictEqual(up('CapsLock'), true);
  assert.deepStrictEqual(log, [['tap', 'CapsLock']]);
  log.length = 0;
  down('CapsLock'); press('Numpad4', 'Numpad0'); up('CapsLock');
  assert.deepStrictEqual(log, [['send', '@']]);
});

test('recording new activation keys', () => {
  const { engine, down, up, log } = setup();
  engine.record();
  down('ControlRight'); down('ShiftRight'); up('ShiftRight'); up('ControlRight');
  assert.deepStrictEqual(log, [['recorded', ['ControlRight', 'ShiftRight']]]);
});

test('invalid code points are ignored', () => {
  assert.strictEqual(toChar('D800', 16), '');
  assert.strictEqual(toChar('110000', 16), '');
  assert.strictEqual(toChar('1F', 16), '');
  assert.strictEqual(toChar('A', 10), '');
});
