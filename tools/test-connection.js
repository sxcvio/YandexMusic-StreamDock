// Проверка связи с Яндекс Музыкой без StreamDock.
//   node tools/test-connection.js            — показать состояние плеера
//   node tools/test-connection.js next       — выполнить команду (playpause|next|previous|like|dislike)
const YandexMusic = require('../com.yandexmusic.streamdock.sdPlugin/plugin/yandexMusic');

(async () => {
  const ym = new YandexMusic();
  await ym.connect();
  if (!ym.connected) {
    console.log(`Нет связи. Запустите Яндекс Музыку с флагом ${YandexMusic.CDP_FLAG}`);
    process.exit(1);
  }
  await ym.tick();
  console.log('Состояние:', ym.state);
  const cmd = process.argv[2];
  if (cmd) {
    await ym.command(cmd);
    await new Promise((r) => setTimeout(r, 800));
    await ym.tick();
    console.log(`После "${cmd}":`, ym.state);
  }
  process.exit(0);
})();
