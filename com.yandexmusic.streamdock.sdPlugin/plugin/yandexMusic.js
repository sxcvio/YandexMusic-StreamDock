'use strict';
// Связь с десктопной Яндекс Музыкой через Chrome DevTools Protocol.
// Приложение нужно запускать с флагом --remote-debugging-port=<CDP_PORT>.
// Внутри страницы используется window.pulsesyncApi (мод PulseSync), а если его нет —
// кнопки плеера по data-test-id.

const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');
const { EventEmitter } = require('events');
const WebSocket = require('ws');
const log = require('./log');

const CDP_PORT = 9233;
const CDP_FLAG = `--remote-debugging-port=${CDP_PORT}`;
const POLL_MS = 1000;

// Код, выполняемый внутри страницы Яндекс Музыки. Возвращает JSON-строку.
const PAGE_HELPERS = `
  const api = window.pulsesyncApi;
  const hasApi = !!(api && api.playerInstance);
  const bar = document.querySelector('[data-test-id="PLAYERBAR_DESKTOP"]') || document;
  const btn = (id) => bar.querySelector('[data-test-id="' + id + '"]') || document.querySelector('[data-test-id="' + id + '"]');
  const pressed = (el) => !!el && (el.getAttribute('aria-pressed') === 'true' || el.getAttribute('aria-checked') === 'true');
`;

const STATE_EXPR = `(() => {
  ${PAGE_HELPERS}
  try {
    if (hasApi) {
      const t = api.getCurrentTrack() || {};
      return JSON.stringify({
        mode: 'api',
        playing: !!api.isPlaying(),
        liked: !!api.isTrackLiked(),
        disliked: !!api.isTrackDisliked(),
        id: t.id != null ? String(t.id) : null,
        title: t.title || '',
        version: t.version || '',
        artists: (t.artists || []).map(a => a.name).filter(Boolean).join(', '),
        cover: t.coverUri || t.ogImage || ''
      });
    }
    const md = navigator.mediaSession && navigator.mediaSession.metadata;
    const art = md && md.artwork && md.artwork.length ? md.artwork[md.artwork.length - 1].src : '';
    return JSON.stringify({
      mode: 'dom',
      playing: !!btn('PAUSE_BUTTON') || (navigator.mediaSession && navigator.mediaSession.playbackState === 'playing'),
      liked: pressed(btn('LIKE_BUTTON')),
      disliked: pressed(btn('DISLIKE_BUTTON')),
      id: md ? (md.title + '|' + md.artist) : null,
      title: md ? md.title : '',
      version: '',
      artists: md ? md.artist : '',
      cover: art
    });
  } catch (e) {
    return JSON.stringify({ error: String(e) });
  }
})()`;

function commandExpr(cmd) {
  // Каждая команда: сначала API PulseSync, иначе клик по кнопке плеера.
  const map = {
    playpause: `hasApi ? api.togglePlayPause() : (btn('PAUSE_BUTTON') || btn('PLAY_BUTTON'))?.click()`,
    next: `hasApi ? api.next() : btn('NEXT_TRACK_BUTTON')?.click()`,
    previous: `hasApi ? api.previous() : btn('PREVIOUS_TRACK_BUTTON')?.click()`,
    like: `hasApi ? (api.isTrackLiked() ? api.unlikeTrack() : api.likeTrack()) : btn('LIKE_BUTTON')?.click()`,
    dislike: `hasApi ? (api.isTrackDisliked() ? api.undislikeTrack() : api.dislikeTrack()) : btn('DISLIKE_BUTTON')?.click()`,
  };
  const body = map[cmd];
  if (!body) throw new Error('Unknown command ' + cmd);
  return `(async () => { ${PAGE_HELPERS} const r = ${body}; if (r && typeof r.then === 'function') await r; return true; })()`;
}

class YandexMusic extends EventEmitter {
  constructor() {
    super();
    this.ws = null;
    this.msgId = 0;
    this.pending = new Map();
    this.state = null; // последнее состояние плеера
    this.connected = false;
    this.connecting = false;
    this.timer = null;
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), POLL_MS);
    this.tick();
  }

  async tick() {
    if (!this.connected) {
      if (!this.connecting) await this.connect();
      return;
    }
    try {
      const st = await this.evaluate(STATE_EXPR);
      const parsed = JSON.parse(st);
      if (parsed.error) {
        log.warn('state error', parsed.error);
        return;
      }
      this.setState(parsed);
    } catch (e) {
      log.warn('state poll failed', e.message);
    }
  }

  setState(s) {
    const prev = this.state;
    this.state = s;
    if (!prev || JSON.stringify(prev) !== JSON.stringify(s)) this.emit('state', s, prev);
  }

  async findTarget() {
    const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`, { signal: AbortSignal.timeout(800) });
    const list = await res.json();
    const pages = list.filter((t) => t.type === 'page' && t.webSocketDebuggerUrl);
    return (
      pages.find((t) => /^music-application:\/\/desktop/.test(t.url) && !/miniplayer/i.test(t.url)) ||
      pages.find((t) => /music\.yandex\./.test(t.url)) ||
      null
    );
  }

  async connect() {
    this.connecting = true;
    try {
      const target = await this.findTarget();
      if (!target) throw new Error('page target not found');
      await new Promise((resolve, reject) => {
        const ws = new WebSocket(target.webSocketDebuggerUrl, { perMessageDeflate: false });
        const fail = (e) => reject(e);
        ws.once('error', fail);
        ws.once('open', () => {
          ws.off('error', fail);
          this.ws = ws;
          this.connected = true;
          ws.on('message', (data) => this.onMessage(data));
          ws.on('close', () => this.onClose());
          ws.on('error', (e) => log.warn('cdp ws error', e.message));
          resolve();
        });
      });
      log.info('Connected to Yandex Music', target.url);
      this.emit('connection', true);
      this.tick();
    } catch (e) {
      if (this.state !== null || this.lastConnErr !== e.message) {
        log.info('CDP not available:', e.message);
        this.lastConnErr = e.message;
      }
      if (this.state !== null) {
        this.state = null;
        this.emit('state', null);
      }
    } finally {
      this.connecting = false;
    }
  }

  onClose() {
    log.info('CDP connection closed');
    this.connected = false;
    this.ws = null;
    for (const { reject } of this.pending.values()) reject(new Error('closed'));
    this.pending.clear();
    this.state = null;
    this.emit('connection', false);
    this.emit('state', null);
  }

  onMessage(data) {
    let msg;
    try {
      msg = JSON.parse(data.toString());
    } catch {
      return;
    }
    if (msg.id && this.pending.has(msg.id)) {
      const { resolve, reject, timer } = this.pending.get(msg.id);
      clearTimeout(timer);
      this.pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    }
  }

  send(method, params) {
    if (!this.ws) return Promise.reject(new Error('not connected'));
    const id = ++this.msgId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('timeout ' + method));
      }, 5000);
      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  }

  // Выполнить команду. Возвращает true при успехе через CDP.
  async command(cmd) {
    if (!this.connected) return false;
    await this.evaluate(commandExpr(cmd));
    setTimeout(() => this.tick(), 150);
    setTimeout(() => this.tick(), 600);
    return true;
  }

  // ---------- Управление процессом приложения ----------

  static findExe() {
    const dir = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'YandexMusic');
    try {
      const exe = fs
        .readdirSync(dir)
        .find((f) => f.toLowerCase().endsWith('.exe') && !/uninstall|elevate|ffmpeg/i.test(f));
      return exe ? path.join(dir, exe) : null;
    } catch {
      return null;
    }
  }

  static isRunning(exePath) {
    return new Promise((resolve) => {
      const name = path.basename(exePath);
      execFile('tasklist', ['/FI', `IMAGENAME eq ${name}`, '/NH', '/FO', 'CSV'], { windowsHide: true, encoding: 'buffer' }, (err, out) => {
        if (err) return resolve(false);
        // tasklist выводит в OEM-кодировке; достаточно проверить, что есть строка с .exe
        resolve(/\.exe"/i.test(out.toString('latin1')));
      });
    });
  }

  // Запустить (или перезапустить) Яндекс Музыку с открытым портом отладки.
  async launch({ restart = false } = {}) {
    const exe = YandexMusic.findExe();
    if (!exe) throw new Error('Яндекс Музыка не найдена в %LOCALAPPDATA%\\Programs\\YandexMusic');
    if (restart && (await YandexMusic.isRunning(exe))) {
      log.info('Restarting Yandex Music with', CDP_FLAG);
      await new Promise((resolve) =>
        execFile('taskkill', ['/F', '/T', '/IM', path.basename(exe)], { windowsHide: true }, () => resolve())
      );
      await new Promise((r) => setTimeout(r, 1500));
    }
    log.info('Launching', exe, CDP_FLAG);
    const child = spawn(exe, [CDP_FLAG], { detached: true, stdio: 'ignore', cwd: path.dirname(exe) });
    child.unref();
  }

  // Добавить флаг в ярлыки Яндекс Музыки (рабочий стол, меню Пуск), чтобы он был всегда.
  static patchShortcuts() {
    const script = `
$ErrorActionPreference = 'SilentlyContinue'
$flag = '${CDP_FLAG}'
$dirs = @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('CommonDesktopDirectory'), [Environment]::GetFolderPath('CommonPrograms'), "$env:APPDATA\\Microsoft\\Internet Explorer\\Quick Launch\\User Pinned\\TaskBar")
$sh = New-Object -ComObject WScript.Shell
$n = 0
foreach ($d in $dirs) {
  if (-not (Test-Path $d)) { continue }
  Get-ChildItem -Path $d -Filter *.lnk -Recurse | ForEach-Object {
    $l = $sh.CreateShortcut($_.FullName)
    if ($l.TargetPath -like '*\\Programs\\YandexMusic\\*' -and $l.TargetPath -notlike '*Uninstall*') {
      if ($l.Arguments -notlike '*remote-debugging-port*') { $l.Arguments = ($l.Arguments + ' ' + $flag).Trim(); $l.Save() }
      $n++
    }
  }
}
Write-Output $n`;
    return new Promise((resolve, reject) => {
      execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
        { windowsHide: true },
        (err, out) => (err ? reject(err) : resolve(parseInt(String(out).trim(), 10) || 0))
      );
    });
  }
}

YandexMusic.CDP_PORT = CDP_PORT;
YandexMusic.CDP_FLAG = CDP_FLAG;
module.exports = YandexMusic;
