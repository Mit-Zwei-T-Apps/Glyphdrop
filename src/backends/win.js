'use strict';
// Windows: low level keyboard hook and SendInput.
const koffi = require('koffi');

const MAGIC = 0x4d5a54; // marks our own injected events
const NUMPAD = { 0x52: 0, 0x4f: 1, 0x50: 2, 0x51: 3, 0x4b: 4, 0x4c: 5, 0x4d: 6, 0x47: 7, 0x48: 8, 0x49: 9 };
const NAMES = {
  0xa0: 'ShiftLeft', 0xa1: 'ShiftRight', 0xa2: 'ControlLeft', 0xa3: 'ControlRight',
  0xa4: 'AltLeft', 0xa5: 'AltRight', 0x5b: 'MetaLeft', 0x5c: 'MetaRight',
  0x14: 'CapsLock', 0x08: 'Backspace', 0x1b: 'Escape', 0x09: 'Tab', 0x20: 'Space',
  0x5d: 'ContextMenu', 0x90: 'NumLock', 0x91: 'ScrollLock', 0x13: 'Pause'
};

function keyName(vk, scan, extended) {
  if (!extended && scan in NUMPAD) return `Numpad${NUMPAD[scan]}`;
  if (NAMES[vk]) return NAMES[vk];
  if (vk >= 0x30 && vk <= 0x39) return `Digit${vk - 0x30}`;
  if (vk >= 0x41 && vk <= 0x5a) return `Key${String.fromCharCode(vk)}`;
  if (vk >= 0x70 && vk <= 0x87) return `F${vk - 0x6f}`;
  return `VK${vk}`;
}

module.exports = function createBackend() {
  const user32 = koffi.load('user32.dll');
  koffi.struct('KBDLLHOOKSTRUCT', {
    vkCode: 'uint32', scanCode: 'uint32', flags: 'uint32', time: 'uint32', dwExtraInfo: 'uintptr_t'
  });
  const INPUT = koffi.struct('INPUT', {
    type: 'uint32', _p0: 'uint32', wVk: 'uint16', wScan: 'uint16', dwFlags: 'uint32',
    time: 'uint32', dwExtraInfo: 'uintptr_t', _p1: 'uint64'
  });
  const HookProc = koffi.proto('intptr_t __stdcall HookProc(int nCode, uintptr_t wParam, void *lParam)');
  const SetWindowsHookExW = user32.func('void* __stdcall SetWindowsHookExW(int idHook, HookProc *lpfn, void *hMod, uint32 dwThreadId)');
  const UnhookWindowsHookEx = user32.func('bool __stdcall UnhookWindowsHookEx(void *hhk)');
  const CallNextHookEx = user32.func('intptr_t __stdcall CallNextHookEx(void *hhk, int nCode, uintptr_t wParam, void *lParam)');
  const SendInput = user32.func('uint32 __stdcall SendInput(uint32 cInputs, INPUT *pInputs, int cbSize)');
  const GetAsyncKeyState = user32.func('short __stdcall GetAsyncKeyState(int vKey)');
  const kernel32 = koffi.load('kernel32.dll');
  const GetModuleHandleW = kernel32.func('void* __stdcall GetModuleHandleW(void *name)');

  let hook = null;
  let callback = null;
  const raw = new Map(); // key name -> last seen codes, used for replay and resync

  const input = (wVk, wScan, dwFlags) =>
    ({ type: 1, _p0: 0, wVk, wScan, dwFlags, time: 0, dwExtraInfo: MAGIC, _p1: 0 });
  const send = (inputs) => SendInput(inputs.length, inputs, koffi.sizeof(INPUT));

  return {
    start(engine) {
      callback = koffi.register((nCode, wParam, lParam) => {
        let swallow = false;
        try {
          if (nCode === 0) {
            const e = koffi.decode(lParam, 'KBDLLHOOKSTRUCT');
            // 0x21D is the fake left Ctrl that Windows adds to AltGr
            if (Number(e.dwExtraInfo) !== MAGIC && e.scanCode !== 0x21d) {
              const extended = (e.flags & 1) !== 0;
              const name = keyName(e.vkCode, e.scanCode, extended);
              const down = (e.flags & 0x80) === 0;
              // forget modifiers whose release we never saw (lock screen, UAC prompt)
              for (const held of [...engine.held]) {
                const info = raw.get(held);
                if (held !== name && info && !engine.swallowed.has(held)
                  && /^(Control|Shift|Alt|Meta)/.test(held) && !(GetAsyncKeyState(info.vk) & 0x8000)) {
                  engine.held.delete(held);
                }
              }
              raw.set(name, { vk: e.vkCode, scan: e.scanCode, extended });
              swallow = engine.handle(name, down);
            }
          }
        } catch (error) {
          console.error(error);
        }
        return swallow ? 1 : CallNextHookEx(null, nCode, wParam, lParam);
      }, koffi.pointer(HookProc));
      hook = SetWindowsHookExW(13, callback, GetModuleHandleW(null), 0);
      if (!hook) throw new Error('Could not install the keyboard hook.');
    },
    stop() {
      if (hook) UnhookWindowsHookEx(hook);
      if (callback) koffi.unregister(callback);
      hook = callback = null;
    },
    type(text) {
      const inputs = [];
      for (let i = 0; i < text.length; i++) {
        inputs.push(input(0, text.charCodeAt(i), 4), input(0, text.charCodeAt(i), 6));
      }
      send(inputs);
    },
    mask() {
      send([input(0xe8, 0, 0), input(0xe8, 0, 2)]);
    },
    tap(name) {
      const info = raw.get(name);
      if (!info) return;
      const ext = info.extended ? 1 : 0;
      send([input(info.vk, info.scan, ext), input(info.vk, info.scan, ext | 2)]);
    }
  };
};
