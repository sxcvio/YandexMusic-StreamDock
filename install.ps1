# Устанавливает плагин «Яндекс Музыка» в fifine Control Deck / StreamDock.
# Запуск: powershell -ExecutionPolicy Bypass -File install.ps1
$ErrorActionPreference = 'Stop'
$name = 'com.yandexmusic.streamdock.sdPlugin'
$src = Join-Path $PSScriptRoot $name
$pluginsDir = Join-Path $env:APPDATA 'HotSpot\StreamDock\plugins'
$dst = Join-Path $pluginsDir $name

if (-not (Test-Path $pluginsDir)) {
  throw "Не найдена папка плагинов StreamDock: $pluginsDir. Установите fifine Control Deck (или StreamDock) и запустите его хотя бы раз."
}

# Зависимости (ws). В архиве из Releases они уже есть.
if (-not (Test-Path (Join-Path $src 'node_modules\ws'))) {
  if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
    throw 'Нет папки node_modules и не найден npm. Скачайте готовый архив из Releases или установите Node.js.'
  }
  Write-Host 'Устанавливаю зависимости…'
  Push-Location $src
  try { npm install --omit=dev --no-audit --no-fund | Out-Null } finally { Pop-Location }
}

# Остановить запущенный экземпляр плагина, чтобы файлы не были заняты
Get-CimInstance Win32_Process -Filter "name like 'node%'" |
  Where-Object { $_.CommandLine -like "*$name*" } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

if (Test-Path $dst) { Remove-Item $dst -Recurse -Force }
New-Item -ItemType Directory -Force $dst | Out-Null
Get-ChildItem $src -Force | Where-Object { $_.Name -ne 'log' } | Copy-Item -Destination $dst -Recurse -Force

Write-Host "Готово: $dst" -ForegroundColor Green
Write-Host 'Перезапустите fifine Control Deck (выход из трея и запуск заново), чтобы плагин появился.'
