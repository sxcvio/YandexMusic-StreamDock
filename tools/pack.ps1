# Собирает архив для GitHub Releases: dist\YandexMusic-StreamDock-v<версия>.zip
# Внутри — папка плагина с node_modules и install.ps1. Запуск: powershell -ExecutionPolicy Bypass -File tools\pack.ps1
$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..')
$name = 'com.yandexmusic.streamdock.sdPlugin'
$src = Join-Path $root $name
$version = (Get-Content (Join-Path $src 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json).Version

Push-Location $src
try { npm install --omit=dev --no-audit --no-fund | Out-Null } finally { Pop-Location }

$stage = Join-Path $root 'dist\stage'
if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory -Force (Join-Path $stage $name) | Out-Null
Get-ChildItem $src -Force | Where-Object { $_.Name -ne 'log' } | Copy-Item -Destination (Join-Path $stage $name) -Recurse
Copy-Item (Join-Path $root 'install.ps1') $stage

$zip = Join-Path $root "dist\YandexMusic-StreamDock-v$version.zip"
if (Test-Path $zip) { Remove-Item $zip -Force }
Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $zip
Remove-Item $stage -Recurse -Force
Write-Host "Архив: $zip" -ForegroundColor Green
