'use strict';
// Platform independent logic. Keys are named like DOM codes (AltLeft, Numpad1, Digit1, KeyA ...).

const MODIFIER = /^(Control|Shift|Alt|Meta)(Left|Right)$/;
const MAX_LENGTH = 7;
const FORBIDDEN_ACTIVATION = /^(Numpad\d|Digit\d|Key[A-F]|Backspace|Escape)$/;

function toChar(buffer, base) {
  if (!buffer) return '';
  if (base === 10 && !/^\d+$/.test(buffer)) return '';
  const n = parseInt(buffer, base);
  if (!(n >= 0x20 && n <= 0x10ffff) || (n >= 0xd800 && n <= 0xdfff)) return '';
  return String.fromCodePoint(n);
}

class Engine {
  constructor(settings, events = {}) {
    this.events = events; // send(text), mask(), tap(key), preview(state|null), recorded(keys|null)
    this.held = new Set();
    this.swallowed = new Set();
    this.recording = null;
    this.configure(settings);
  }

  configure(settings) {
    this.settings = { activation: ['AltLeft'], topRow: false, base: 16, ...settings };
    this.cancel();
  }

  cancel() {
    this.buffer = '';
    this.collecting = false;
    this.pending = '';
    this.tapKey = null;
    this.events.preview?.(null);
  }

  record() {
    this.cancel();
    this.recording = { keys: [], invalid: false };
  }

  stopRecording(keys = null) {
    this.recording = null;
    this.events.recorded?.(keys);
  }

  digit(key) {
    let m = /^Numpad(\d)$/.exec(key);
    if (!m && this.settings.topRow) m = /^Digit(\d)$/.exec(key);
    return m ? m[1] : null;
  }

  armed() {
    const { activation } = this.settings;
    return activation.length > 0
      && activation.every((k) => this.held.has(k))
      && [...this.held].every((k) => !MODIFIER.test(k) || activation.includes(k));
  }

  showPreview() {
    const { base } = this.settings;
    this.events.preview?.({ code: (base === 16 ? 'U+' : '') + this.buffer, char: toChar(this.buffer, base) });
  }

  // Returns true if the key event must not reach other programs.
  handle(key, down) {
    return down ? this.keyDown(key) : this.keyUp(key);
  }

  swallow(key) {
    this.swallowed.add(key);
    return true;
  }

  keyDown(key) {
    const repeat = this.held.has(key);
    this.held.add(key);

    if (this.recording) {
      if (key === 'Escape') this.stopRecording(null);
      else if (!repeat) {
        if (FORBIDDEN_ACTIVATION.test(key) || this.recording.keys.length >= 3) this.recording.invalid = true;
        else this.recording.keys.push(key);
      }
      return this.swallow(key);
    }

    const { activation, base } = this.settings;

    if (activation.includes(key)) {
      if (MODIFIER.test(key)) return false;
      const modifiersHeld = activation.every((k) => k === key || !MODIFIER.test(k) || this.held.has(k));
      if (!modifiersHeld) return false;
      if (!repeat) this.tapKey = key;
      return this.swallow(key);
    }

    const digit = this.digit(key);
    if (digit !== null && (this.collecting || this.armed())) {
      if (!this.collecting) {
        this.collecting = true;
        this.pending = '';
        this.buffer = '';
        this.tapKey = null;
        if (activation.some((k) => /^(Alt|Meta)/.test(k))) this.events.mask?.();
      }
      if (this.buffer.length < MAX_LENGTH) this.buffer += digit;
      this.showPreview();
      return this.swallow(key);
    }

    if (this.collecting) {
      const hex = /^Key([A-F])$/.exec(key);
      if (hex && base === 16) {
        if (this.buffer.length < MAX_LENGTH) this.buffer += hex[1];
        this.showPreview();
        return this.swallow(key);
      }
      if (key === 'Backspace') {
        this.buffer = this.buffer.slice(0, -1);
        this.showPreview();
        return this.swallow(key);
      }
      if (key === 'Escape') {
        this.cancel();
        return this.swallow(key);
      }
      if (key === 'NumLock') return false;
      this.cancel(); // any other key (e.g. Tab) ends the input and behaves normally
    }

    return this.swallowed.has(key);
  }

  keyUp(key) {
    this.held.delete(key);
    const swallowed = this.swallowed.delete(key);

    if (this.recording) {
      const { keys, invalid } = this.recording;
      if (keys.length && keys.every((k) => !this.held.has(k))) {
        if (invalid) this.recording = { keys: [], invalid: false };
        else this.stopRecording(keys);
      }
      return swallowed;
    }

    const { activation, base } = this.settings;
    if (activation.includes(key)) {
      if (this.collecting) {
        this.pending = toChar(this.buffer, base);
        this.buffer = '';
        this.collecting = false;
        this.events.preview?.(null);
      } else if (this.tapKey === key && swallowed) {
        this.events.tap?.(key); // used alone: keep the key's normal function
      }
      if (this.tapKey === key) this.tapKey = null;
    }
    // Type only after all activation keys are released, so no modifier is still active.
    if (this.pending && !activation.some((k) => this.held.has(k))) {
      this.events.send?.(this.pending);
      this.pending = '';
    }
    return swallowed;
  }
}

module.exports = { Engine, toChar, MODIFIER };
