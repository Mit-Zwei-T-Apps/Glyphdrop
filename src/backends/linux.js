'use strict';
// Linux (X11 and Wayland): grab the keyboards through evdev and forward everything through uinput.
const fs = require('fs');
const koffi = require('koffi');

const EVIOCGRAB = 0x40044590;
const UI_SET_EVBIT = 0x40045564;
const UI_SET_KEYBIT = 0x40045565;
const UI_DEV_CREATE = 0x5501;
const UI_DEV_DESTROY = 0x5502;
const DEVICE_NAME = 'Glyphdrop virtual keyboard';
const EVENT_SIZE = 24;

const NAMES = {
  1: 'Escape', 14: 'Backspace', 15: 'Tab', 29: 'ControlLeft', 42: 'ShiftLeft', 54: 'ShiftRight',
  56: 'AltLeft', 57: 'Space', 58: 'CapsLock', 69: 'NumLock', 70: 'ScrollLock', 97: 'ControlRight',
  100: 'AltRight', 119: 'Pause', 125: 'MetaLeft', 126: 'MetaRight', 127: 'ContextMenu',
  82: 'Numpad0', 79: 'Numpad1', 80: 'Numpad2', 81: 'Numpad3', 75: 'Numpad4', 76: 'Numpad5',
  77: 'Numpad6', 71: 'Numpad7', 72: 'Numpad8', 73: 'Numpad9'
};
const row = (start, letters) => [...letters].forEach((c, i) => { NAMES[start + i] = `Key${c}`; });
row(16, 'QWERTYUIOP');
row(30, 'ASDFGHJKL');
row(44, 'ZXCVBNM');
for (let i = 0; i <= 9; i++) NAMES[i === 0 ? 11 : i + 1] = `Digit${i}`;
for (let i = 1; i <= 10; i++) NAMES[58 + i] = `F${i}`;
NAMES[87] = 'F11';
NAMES[88] = 'F12';
for (let i = 13; i <= 24; i++) NAMES[170 + i] = `F${i}`;

function findKeyboards() {
  const result = [];
  for (const block of fs.readFileSync('/proc/bus/input/devices', 'utf8').split('\n\n')) {
    const name = /N: Name="(.*)"/.exec(block)?.[1];
    const handlers = /H: Handlers=(.*)/.exec(block)?.[1] ?? '';
    const keys = /B: KEY=(.*)/.exec(block)?.[1];
    const event = /\bevent\d+\b/.exec(handlers)?.[0];
    if (!event || !keys || name === DEVICE_NAME || /\bmouse\d+\b/.test(handlers)) continue;
    const low = BigInt(`0x${keys.trim().split(' ').pop()}`);
    if (low & (1n << 30n)) result.push(`/dev/input/${event}`); // has KEY_A
  }
  return result;
}

module.exports = function createBackend({ clipboard }) {
  const libc = koffi.load('libc.so.6');
  const ioctl = libc.func('int ioctl(int fd, unsigned long request, ...)');
  const devices = new Map();
  let output = null;
  let poll = null;
  let rescan = null;

  function emit(type, code, value) {
    const buffer = Buffer.alloc(EVENT_SIZE);
    buffer.writeUInt16LE(type, 16);
    buffer.writeUInt16LE(code, 18);
    buffer.writeInt32LE(value, 20);
    fs.writeSync(output, buffer);
  }
  const key = (code, value) => { emit(1, code, value); emit(0, 0, 0); };

  function createOutput() {
    output = fs.openSync('/dev/uinput', 'w');
    ioctl(output, UI_SET_EVBIT, 'int', 1);
    for (let code = 1; code < 249; code++) ioctl(output, UI_SET_KEYBIT, 'int', code);
    const setup = Buffer.alloc(1116); // struct uinput_user_dev
    setup.write(DEVICE_NAME, 0);
    setup.writeUInt16LE(0x06, 80); // virtual bus
    fs.writeSync(output, setup);
    if (ioctl(output, UI_DEV_CREATE) < 0) throw new Error('Could not create the virtual keyboard.');
  }

  function openDevices() {
    for (const path of findKeyboards()) {
      if (devices.has(path)) continue;
      try {
        const fd = fs.openSync(path, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
        devices.set(path, { fd, grabbed: false, since: Date.now() });
      } catch (error) {
        if (error.code === 'EACCES') throw error;
      }
    }
  }

  function read(engine) {
    const buffer = Buffer.alloc(EVENT_SIZE * 64);
    for (const [path, device] of devices) {
      // grab shortly after opening, so the Enter key that started the app is already released
      if (!device.grabbed && Date.now() - device.since > 500) {
        device.grabbed = ioctl(device.fd, EVIOCGRAB, 'int', 1) === 0;
      }
      let length = 0;
      try {
        length = fs.readSync(device.fd, buffer);
      } catch (error) {
        if (error.code !== 'EAGAIN') {
          fs.closeSync(device.fd);
          devices.delete(path); // unplugged
        }
        continue;
      }
      if (!device.grabbed) continue;
      for (let offset = 0; offset + EVENT_SIZE <= length; offset += EVENT_SIZE) {
        if (buffer.readUInt16LE(offset + 16) !== 1) continue; // only key events
        const code = buffer.readUInt16LE(offset + 18);
        const value = buffer.readInt32LE(offset + 20);
        const swallow = engine.handle(NAMES[code] ?? `Code${code}`, value !== 0);
        if (!swallow) key(code, value);
      }
    }
  }

  const codeOf = (name) => Number(Object.keys(NAMES).find((c) => NAMES[c] === name));

  return {
    start(engine) {
      createOutput();
      openDevices();
      if (!devices.size) throw new Error('No keyboard found.');
      poll = setInterval(() => {
        try { read(engine); } catch (error) { console.error(error); }
      }, 4);
      rescan = setInterval(() => {
        try { openDevices(); } catch (error) { console.error(error); }
      }, 3000);
    },
    stop() {
      clearInterval(poll);
      clearInterval(rescan);
      for (const { fd } of devices.values()) fs.closeSync(fd); // releases the grab
      devices.clear();
      if (output !== null) {
        ioctl(output, UI_DEV_DESTROY);
        fs.closeSync(output);
        output = null;
      }
    },
    // uinput cannot send Unicode, so the character is pasted with Shift+Insert.
    type(text) {
      const previous = clipboard.readText();
      clipboard.writeText(text);
      clipboard.writeText(text, 'selection');
      setTimeout(() => {
        key(42, 1); key(110, 1); key(110, 0); key(42, 0);
        setTimeout(() => { if (previous) clipboard.writeText(previous); }, 300);
      }, 60);
    },
    mask() { key(29, 1); key(29, 0); },
    tap(name) {
      const code = codeOf(name);
      if (code) { key(code, 1); key(code, 0); }
    }
  };
};
