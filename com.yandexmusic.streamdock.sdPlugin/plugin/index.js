'use strict';
// Плагин «Яндекс Музыка» для StreamDock / fifine Control Deck.
// Хост запускает: node index.js -port <p> -pluginUUID <uuid> -registerEvent <evt> -info <json>

const WebSocket = require('ws');
const log = require('./log');
const YandexMusic = require('./yandexMusic');
const mediaKeys = require('./mediaKeys');

const ACTION_PREFIX = 'com.yandexmusic.streamdock.';

// ---------- аргументы запуска ----------
const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith('-') && i + 1 < process.argv.length) args[a.replace(/^-+/, '')] = process.argv[++i];
}
if (!args.port) {
  console.error('Этот файл запускает StreamDock. Для ручной проверки используйте tools/test-connection.js');
  process.exit(1);
}

process.on('uncaughtException', (e) => log.error('uncaughtException', e));
process.on('unhandledRejection', (e) => log.error('unhandledRejection', e));

// ---------- связь с хостом ----------
const host = new WebSocket('ws://127.0.0.1:' + args.port);
const contexts = new Map(); // context -> { action, settings }

function send(obj) {
  if (host.readyState === WebSocket.OPEN) host.send(JSON.stringify(obj));
}
const setState = (context, state) => send({ event: 'setState', context, payload: { state } });
const setTitle = (context, title) => send({ event: 'setTitle', context, payload: { title, target: 0 } });
const setImage = (context, image) => send({ event: 'setImage', context, payload: { image, target: 0 } });
const showAlert = (context) => send({ event: 'showAlert', context });
const showOk = (context) => send({ event: 'showOk', context });
const toPI = (context, action, payload) => send({ event: 'sendToPropertyInspector', context, action, payload });

host.on('open', () => {
  send({ event: args.registerEvent, uuid: args.pluginUUID });
  log.info('Registered with host, plugin UUID', args.pluginUUID);
});
host.on('close', () => {
  log.info('Host connection closed, exiting');
  mediaKeys.dispose();
  process.exit(0);
});
host.on('error', (e) => log.error('Host ws error', e.message));
host.on('message', (raw) => {
  let msg;
  try {
    msg = JSON.parse(raw.toString());
  } catch {
    return;
  }
  handleHostEvent(msg).catch((e) => log.error('handler failed', msg.event, e));
});

// ---------- Яндекс Музыка ----------
const ym = new YandexMusic();
ym.on('state', () => renderAll());
ym.on('connection', (c) => {
  for (const [ctx, c2] of contexts) toPI(ctx, c2.action, statusPayload());
  log.info('YM connection', c);
});
ym.start();

function statusPayload() {
  return {
    type: 'status',
    connected: ym.connected,
    mode: ym.state ? ym.state.mode : null,
    track: ym.state && ym.state.title ? `${ym.state.artists} — ${ym.state.title}` : '',
    port: YandexMusic.CDP_PORT,
  };
}

const shortName = (a) => (a || '').replace(ACTION_PREFIX, '');

async function handleHostEvent(msg) {
  const { event, context, payload } = msg;
  const action = shortName(msg.action);

  switch (event) {
    case 'willAppear':
      contexts.set(context, { action, settings: (payload && payload.settings) || {} });
      forget(context);
      render(context);
      break;
    case 'willDisappear':
      contexts.delete(context);
      forget(context);
      break;
    case 'didReceiveSettings':
      if (contexts.has(context)) contexts.get(context).settings = payload.settings || {};
      forget(context);
      render(context);
      break;
    case 'keyDown':
      await onKey(context, action);
      break;
    case 'propertyInspectorDidAppear':
      toPI(context, msg.action, statusPayload());
      break;
    case 'sendToPlugin':
      await onPIMessage(context, msg.action, payload || {});
      break;
    default:
      break;
  }
}

// ---------- нажатия ----------
async function onKey(context, action) {
  const cmd = action === 'nowplaying' ? 'playpause' : action;
  const settings = (contexts.get(context) || {}).settings || {};
  try {
    if (ym.connected) {
      const before = ym.state;
      await ym.command(cmd);
      if (cmd === 'dislike' && before && !before.disliked && settings.skipAfterDislike !== false) {
        // Если приложение само не переключило трек — переключаем.
        setTimeout(async () => {
          await ym.tick();
          if (ym.state && ym.state.id === before.id) await ym.command('next');
        }, 500);
      }
      return;
    }

    // Нет связи через порт отладки.
    const exe = YandexMusic.findExe();
    const running = exe ? await YandexMusic.isRunning(exe) : false;
    if (!running && exe) {
      await ym.launch();
      showOk(context);
      return;
    }
    if (mediaKeys.supports(cmd)) {
      mediaKeys.press(cmd);
      return;
    }
    // Лайк/дизлайк невозможны без порта отладки.
    log.warn(`"${cmd}" requires debug port; open the key settings and press "Перезапустить"`);
    showAlert(context);
  } catch (e) {
    log.error('command failed', cmd, e);
    showAlert(context);
  }
}

async function onPIMessage(context, actionUUID, p) {
  try {
    if (p.cmd === 'restart') {
      await ym.launch({ restart: true });
      toPI(context, actionUUID, { type: 'info', text: 'Яндекс Музыка перезапускается…' });
    } else if (p.cmd === 'patchShortcuts') {
      const n = await YandexMusic.patchShortcuts();
      toPI(context, actionUUID, {
        type: 'info',
        text: n ? `Готово: обновлено ярлыков — ${n}. Запускайте Яндекс Музыку через них.` : 'Ярлыки Яндекс Музыки не найдены.',
      });
    } else if (p.cmd === 'status') {
      toPI(context, actionUUID, statusPayload());
    }
  } catch (e) {
    log.error('PI command failed', p.cmd, e);
    toPI(context, actionUUID, { type: 'info', text: 'Ошибка: ' + e.message });
  }
}

// ---------- отрисовка ----------
function renderAll() {
  for (const ctx of contexts.keys()) render(ctx);
}

const lastRender = new Map(); // context -> ключ последнего отрисованного состояния

function render(context) {
  const c = contexts.get(context);
  if (!c) return;
  const s = ym.state;
  switch (c.action) {
    case 'playpause':
      setOnce(context, 'state', s && s.playing ? 1 : 0, (v) => setState(context, v));
      break;
    case 'like':
      setOnce(context, 'state', s && s.liked ? 1 : 0, (v) => setState(context, v));
      break;
    case 'dislike':
      setOnce(context, 'state', s && s.disliked ? 1 : 0, (v) => setState(context, v));
      break;
    case 'nowplaying':
      renderNowPlaying(context, c.settings, s);
      break;
    default:
      break;
  }
}

function forget(context) {
  for (const k of [...lastRender.keys()]) if (k.startsWith(context + ':')) lastRender.delete(k);
}

function setOnce(context, key, value, fn) {
  const k = context + ':' + key;
  if (lastRender.get(k) === value) return;
  lastRender.set(k, value);
  fn(value);
}

function coverUrl(cover, size = '200x200') {
  if (!cover) return '';
  if (/^https?:\/\//.test(cover)) return cover;
  return 'https://' + cover.replace('%%', size);
}

const coverCache = new Map(); // url -> dataURL
async function loadCover(url) {
  if (coverCache.has(url)) return coverCache.get(url);
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const type = res.headers.get('content-type') || 'image/jpeg';
  const data = `data:${type};base64,` + Buffer.from(await res.arrayBuffer()).toString('base64');
  if (coverCache.size > 30) coverCache.delete(coverCache.keys().next().value);
  coverCache.set(url, data);
  return data;
}

function wrap(text, width, lines) {
  const out = [];
  let rest = (text || '').trim();
  while (rest && out.length < lines) {
    if (rest.length <= width) {
      out.push(rest);
      rest = '';
      break;
    }
    let cut = rest.lastIndexOf(' ', width);
    if (cut < width / 2) cut = width;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest && out.length) out[out.length - 1] = out[out.length - 1].slice(0, width - 1) + '…';
  return out.join('\n');
}

function renderNowPlaying(context, settings, s) {
  const showTitle = settings.showTitle !== false;
  const title = s && s.title ? wrap(s.title, 10, 2) : ym.connected ? '' : 'нет связи';
  setOnce(context, 'title', showTitle ? title : '', (v) => setTitle(context, v));

  const url = s ? coverUrl(s.cover) : '';
  const k = context + ':cover';
  if (lastRender.get(k) === url) return;
  lastRender.set(k, url);
  if (!url) {
    setImage(context, ''); // вернуть картинку по умолчанию
    return;
  }
  loadCover(url)
    .then((img) => {
      if (lastRender.get(k) === url) setImage(context, img);
    })
    .catch((e) => log.warn('cover load failed', url, e.message));
}
