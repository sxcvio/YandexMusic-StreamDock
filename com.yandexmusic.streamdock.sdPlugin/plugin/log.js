'use strict';
// Простой лог в файл plugin/../log/YYYY-MM-DD.log (последние ~1 МБ).
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'log');
try {
  fs.mkdirSync(dir, { recursive: true });
} catch {}

function write(level, args) {
  const now = new Date();
  const file = path.join(dir, now.toISOString().slice(0, 10) + '.log');
  const line =
    `[${now.toISOString()}] [${level}] ` +
    args.map((a) => (typeof a === 'string' ? a : a instanceof Error ? a.stack : JSON.stringify(a))).join(' ') +
    '\n';
  try {
    fs.appendFileSync(file, line);
  } catch {}
  if (process.env.YM_DEBUG) process.stdout.write(line);
}

module.exports = {
  info: (...a) => write('INFO', a),
  warn: (...a) => write('WARN', a),
  error: (...a) => write('ERROR', a),
};
