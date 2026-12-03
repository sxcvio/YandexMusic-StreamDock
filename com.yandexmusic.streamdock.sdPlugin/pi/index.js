/* Property Inspector для плагина «Яндекс Музыка». Хост вызывает connectElgatoStreamDeckSocket. */
let ws = null;
let piUUID = null;
let actionUUID = null;
let context = null;
let settings = {};

const $ = (id) => document.getElementById(id);

function send(obj) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
}
function sendToPlugin(payload) {
  send({ event: 'sendToPlugin', action: actionUUID, context: piUUID, payload });
}
function saveSettings() {
  send({ event: 'setSettings', context: piUUID, payload: settings });
}

function showStatus(p) {
  $('dot').classList.toggle('on', !!p.connected);
  $('statusText').textContent = p.connected
    ? p.mode === 'api'
      ? 'подключено (PulseSync API)'
      : 'подключено'
    : 'нет связи с Яндекс Музыкой';
  $('flag').textContent = '--remote-debugging-port=' + p.port;
  $('setup').classList.toggle('hidden', !!p.connected);
  $('trackRow').classList.toggle('hidden', !p.track);
  $('track').textContent = p.track || '';
}

function applySettings() {
  $('skipAfterDislike').checked = settings.skipAfterDislike !== false;
  $('showTitle').checked = settings.showTitle !== false;
}

// eslint-disable-next-line no-unused-vars
function connectElgatoStreamDeckSocket(port, uuid, registerEvent, appInfo, actionInfo) {
  piUUID = uuid;
  const info = JSON.parse(actionInfo || '{}');
  actionUUID = info.action;
  context = info.context;
  settings = (info.payload && info.payload.settings) || {};
  applySettings();

  const short = (actionUUID || '').split('.').pop();
  $('optDislike').classList.toggle('hidden', short !== 'dislike');
  $('optNowPlaying').classList.toggle('hidden', short !== 'nowplaying');

  ws = new WebSocket('ws://127.0.0.1:' + port);
  ws.onopen = () => {
    send({ event: registerEvent, uuid });
    sendToPlugin({ cmd: 'status' });
  };
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.event === 'didReceiveSettings') {
      settings = msg.payload.settings || {};
      applySettings();
    } else if (msg.event === 'sendToPropertyInspector') {
      const p = msg.payload || {};
      if (p.type === 'status') showStatus(p);
      if (p.type === 'info') $('info').textContent = p.text;
    }
  };
}
// Некоторые версии StreamDock используют это имя.
const connectSocket = connectElgatoStreamDeckSocket;

$('restart').addEventListener('click', () => {
  $('info').textContent = 'Перезапускаю…';
  sendToPlugin({ cmd: 'restart' });
});
$('shortcuts').addEventListener('click', () => {
  $('info').textContent = 'Обновляю ярлыки…';
  sendToPlugin({ cmd: 'patchShortcuts' });
});
$('skipAfterDislike').addEventListener('change', (e) => {
  settings.skipAfterDislike = e.target.checked;
  saveSettings();
});
$('showTitle').addEventListener('change', (e) => {
  settings.showTitle = e.target.checked;
  saveSettings();
});

setInterval(() => sendToPlugin({ cmd: 'status' }), 3000);
