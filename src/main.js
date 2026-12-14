'use strict';
const { app, BrowserWindow, Tray, Menu, ipcMain, screen, clipboard, systemPreferences, nativeImage } = require('electron');
const fs = require('fs');
const path = require('path');
const { Engine } = require('./engine');
const strings = require('./i18n');

const DEFAULTS = { activation: ['AltLeft'], topRow: false, base: 16, preview: true, autostart: false, language: 'en' };

let settings;
let engine;
let backend = null;
let backendError = '';
let tray = null;
let window = null;
let overlay = null;
let quitting = false;

const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const icon = () => path.join(__dirname, 'icon.png');

function loadSettings() {
  try {
    return { ...DEFAULTS, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) };
  } catch {
    return { ...DEFAULTS };
  }
}

function saveSettings() {
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
}

function applyAutostart() {
  if (!app.isPackaged) return;
  if (process.platform === 'linux') {
    const file = path.join(app.getPath('appData'), 'autostart', 'glyphdrop.desktop');
    if (!settings.autostart) return fs.rmSync(file, { force: true });
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const exec = process.env.APPIMAGE || process.execPath;
    fs.writeFileSync(file, `[Desktop Entry]\nType=Application\nName=Glyphdrop\nExec="${exec}" --hidden\n`);
  } else {
    app.setLoginItemSettings({ openAtLogin: settings.autostart, args: ['--hidden'] });
  }
}

function showPreview(state) {
  if (!overlay || overlay.isDestroyed()) return;
  if (!state || !settings.preview) return overlay.hide();
  const point = screen.getCursorScreenPoint();
  overlay.setPosition(point.x + 16, point.y + 20);
  overlay.webContents.send('preview', state);
  overlay.showInactive();
}

function createOverlay() {
  overlay = new BrowserWindow({
    width: 180, height: 56, show: false, frame: false, resizable: false, focusable: false,
    skipTaskbar: true, alwaysOnTop: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js') }
  });
  overlay.setAlwaysOnTop(true, 'screen-saver');
  overlay.setIgnoreMouseEvents(true);
  overlay.loadFile(path.join(__dirname, 'overlay.html'));
}

function showWindow() {
  if (window) {
    window.show();
    window.focus();
    return;
  }
  window = new BrowserWindow({
    width: 520, height: 560, title: 'Glyphdrop', icon: icon(), autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js') }
  });
  window.loadFile(path.join(__dirname, 'index.html'));
  window.on('close', (event) => {
    if (!quitting) {
      event.preventDefault();
      engine.recording && engine.stopRecording(null);
      window.hide();
    }
  });
}

function updateTray() {
  const t = strings[settings.language] ?? strings.en;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: t.open, click: showWindow },
    { label: t.quit, click: () => app.quit() }
  ]));
}

const state = () => ({ settings, error: backendError, strings: strings[settings.language] ?? strings.en });

function startBackend() {
  try {
    const file = { win32: './backends/win', linux: './backends/linux', darwin: './backends/mac' }[process.platform];
    backend = require(file)({ clipboard, systemPreferences });
    backend.start(engine);
    backendError = '';
  } catch (error) {
    console.error(error);
    backendError = error.code === 'EACCES' || error.code === 'ENOENT' ? 'LINUX_PERMISSION' : String(error.message);
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showWindow);
  app.on('window-all-closed', () => {});
  app.on('before-quit', () => { quitting = true; });
  app.on('will-quit', () => backend?.stop());

  app.whenReady().then(() => {
    settings = loadSettings();
    // never call the system from inside the hook: defer all actions
    const later = (fn) => (...args) => setTimeout(() => fn(...args), 0);
    engine = new Engine(settings, {
      send: later((text) => backend.type(text)),
      tap: later((key) => backend.tap(key)),
      mask: later(() => backend.mask()),
      preview: later(showPreview),
      recorded: later((keys) => {
        if (keys) {
          settings.activation = keys;
          saveSettings();
          engine.configure(settings);
        }
        window?.webContents.send('recorded', state());
      })
    });
    createOverlay();
    startBackend();

    tray = new Tray(nativeImage.createFromPath(icon()).resize({ width: 18, height: 18 }));
    tray.setToolTip('Glyphdrop');
    tray.on('click', showWindow);
    updateTray();

    ipcMain.handle('state', state);
    ipcMain.handle('record', () => engine.record());
    ipcMain.handle('save', (_event, changes) => {
      for (const key of ['topRow', 'base', 'preview', 'autostart', 'language']) {
        if (key in changes) settings[key] = changes[key];
      }
      saveSettings();
      engine.configure(settings);
      applyAutostart();
      updateTray();
      return state();
    });

    if (!process.argv.includes('--hidden')) showWindow();
  });
}
