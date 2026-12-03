'use strict';
// Запасной вариант: системные медиа-клавиши Windows (работают без порта отладки,
// но только для паузы и переключения треков).
const { spawn } = require('child_process');
const log = require('./log');

const VK = { playpause: 0xb3, next: 0xb0, previous: 0xb1 };

let ps = null;

function ensureShell() {
  if (ps && ps.exitCode === null) return ps;
  ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', '-'], {
    windowsHide: true,
    stdio: ['pipe', 'ignore', 'pipe'],
  });
  ps.on('error', (e) => log.warn('mediaKeys shell error', e.message));
  ps.stderr.on('data', (d) => log.warn('mediaKeys:', d.toString().trim()));
  ps.stdin.write(
    `Add-Type -Namespace YM -Name K -MemberDefinition '[DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, System.UIntPtr extra);'\n`
  );
  return ps;
}

function press(cmd) {
  const vk = VK[cmd];
  if (!vk) return false;
  const shell = ensureShell();
  shell.stdin.write(`[YM.K]::keybd_event(${vk},0,1,[UIntPtr]::Zero); [YM.K]::keybd_event(${vk},0,3,[UIntPtr]::Zero)\n`);
  return true;
}

function dispose() {
  if (ps && ps.exitCode === null) ps.kill();
}

module.exports = { press, dispose, supports: (cmd) => cmd in VK };
