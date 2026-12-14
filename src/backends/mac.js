'use strict';
// macOS: CGEventTap. Needs the Accessibility permission.
const koffi = require('koffi');

const MAGIC = 0x4d5a54;
const NAMES = {
  53: 'Escape', 51: 'Backspace', 48: 'Tab', 49: 'Space',
  59: 'ControlLeft', 62: 'ControlRight', 56: 'ShiftLeft', 60: 'ShiftRight',
  58: 'AltLeft', 61: 'AltRight', 55: 'MetaLeft', 54: 'MetaRight',
  82: 'Numpad0', 83: 'Numpad1', 84: 'Numpad2', 85: 'Numpad3', 86: 'Numpad4',
  87: 'Numpad5', 88: 'Numpad6', 89: 'Numpad7', 91: 'Numpad8', 92: 'Numpad9',
  29: 'Digit0', 18: 'Digit1', 19: 'Digit2', 20: 'Digit3', 21: 'Digit4',
  23: 'Digit5', 22: 'Digit6', 26: 'Digit7', 28: 'Digit8', 25: 'Digit9',
  0: 'KeyA', 11: 'KeyB', 8: 'KeyC', 2: 'KeyD', 14: 'KeyE', 3: 'KeyF',
  122: 'F1', 120: 'F2', 99: 'F3', 118: 'F4', 96: 'F5', 97: 'F6', 98: 'F7', 100: 'F8',
  101: 'F9', 109: 'F10', 103: 'F11', 111: 'F12', 105: 'F13', 107: 'F14', 113: 'F15'
};
// device dependent modifier bits in the event flags
const BITS = { 59: 0x1, 56: 0x2, 60: 0x4, 55: 0x8, 54: 0x10, 58: 0x20, 61: 0x40, 62: 0x2000 };

module.exports = function createBackend({ systemPreferences }) {
  const app = koffi.load('/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices');
  const cf = koffi.load('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation');
  const TapCallback = koffi.proto('void* TapCallback(void *proxy, uint32 type, void *event, void *userInfo)');
  const CGEventTapCreate = app.func('void* CGEventTapCreate(uint32 tap, uint32 place, uint32 options, uint64 mask, TapCallback *callback, void *userInfo)');
  const CGEventTapEnable = app.func('void CGEventTapEnable(void *tap, bool enable)');
  const CGEventGetIntegerValueField = app.func('int64 CGEventGetIntegerValueField(void *event, uint32 field)');
  const CGEventSetIntegerValueField = app.func('void CGEventSetIntegerValueField(void *event, uint32 field, int64 value)');
  const CGEventGetFlags = app.func('uint64 CGEventGetFlags(void *event)');
  const CGEventSetFlags = app.func('void CGEventSetFlags(void *event, uint64 flags)');
  const CGEventCreateKeyboardEvent = app.func('void* CGEventCreateKeyboardEvent(void *source, uint16 key, bool down)');
  const CGEventKeyboardSetUnicodeString = app.func('void CGEventKeyboardSetUnicodeString(void *event, unsigned long length, const uint16 *text)');
  const CGEventPost = app.func('void CGEventPost(uint32 tap, void *event)');
  const CFStringCreateWithCString = cf.func('void* CFStringCreateWithCString(void *alloc, const char *text, uint32 encoding)');
  const CFMachPortCreateRunLoopSource = cf.func('void* CFMachPortCreateRunLoopSource(void *alloc, void *port, long order)');
  const CFRunLoopGetMain = cf.func('void* CFRunLoopGetMain()');
  const CFRunLoopAddSource = cf.func('void CFRunLoopAddSource(void *loop, void *source, void *mode)');
  const CFRunLoopRemoveSource = cf.func('void CFRunLoopRemoveSource(void *loop, void *source, void *mode)');
  const CFRelease = cf.func('void CFRelease(void *object)');

  let tap = null;
  let source = null;
  let mode = null;
  let callback = null;

  function post(code, down, text) {
    const event = CGEventCreateKeyboardEvent(null, code, down);
    CGEventSetFlags(event, 0);
    CGEventSetIntegerValueField(event, 42, MAGIC);
    if (text) {
      const units = Array.from({ length: text.length }, (_, i) => text.charCodeAt(i));
      CGEventKeyboardSetUnicodeString(event, units.length, units);
    }
    CGEventPost(1, event);
    CFRelease(event);
  }

  return {
    start(engine) {
      if (!systemPreferences.isTrustedAccessibilityClient(true)) {
        throw new Error('Allow Glyphdrop under System Settings > Privacy & Security > Accessibility, then restart it.');
      }
      callback = koffi.register((proxy, type, event) => {
        try {
          if (type === 0xfffffffe || type === 0xffffffff) {
            CGEventTapEnable(tap, true);
            return event;
          }
          if (Number(CGEventGetIntegerValueField(event, 42)) === MAGIC) return event;
          const code = Number(CGEventGetIntegerValueField(event, 9));
          let down = type === 10;
          if (type === 12) {
            if (!BITS[code]) return event;
            down = (Number(CGEventGetFlags(event)) & BITS[code]) !== 0;
          }
          return engine.handle(NAMES[code] ?? `Code${code}`, down) ? null : event;
        } catch (error) {
          console.error(error);
          return event;
        }
      }, koffi.pointer(TapCallback));
      tap = CGEventTapCreate(1, 0, 0, (1 << 10) | (1 << 11) | (1 << 12), callback, null);
      if (!tap) throw new Error('Could not create the keyboard event tap.');
      mode = CFStringCreateWithCString(null, 'kCFRunLoopCommonModes', 0x08000100);
      source = CFMachPortCreateRunLoopSource(null, tap, 0);
      CFRunLoopAddSource(CFRunLoopGetMain(), source, mode);
      CGEventTapEnable(tap, true);
    },
    stop() {
      if (tap) {
        CGEventTapEnable(tap, false);
        CFRunLoopRemoveSource(CFRunLoopGetMain(), source, mode);
      }
      if (callback) koffi.unregister(callback);
      tap = callback = null;
    },
    type(text) {
      post(0, true, text);
      post(0, false, text);
    },
    mask() { post(59, true); post(59, false); },
    tap(name) {
      const code = Number(Object.keys(NAMES).find((c) => NAMES[c] === name));
      if (!Number.isNaN(code)) { post(code, true); post(code, false); }
    }
  };
};
