# Генерирует PNG-иконки плагина в com.yandexmusic.streamdock.sdPlugin\images
# Запуск: powershell -ExecutionPolicy Bypass -File tools\gen-icons.ps1
Add-Type -AssemblyName System.Drawing

$out = Join-Path $PSScriptRoot '..\com.yandexmusic.streamdock.sdPlugin\images'
New-Item -ItemType Directory -Force $out | Out-Null
$out = (Resolve-Path $out).Path

$BG     = [System.Drawing.Color]::FromArgb(255, 24, 24, 24)
$YELLOW = [System.Drawing.Color]::FromArgb(255, 255, 204, 0)
$WHITE  = [System.Drawing.Color]::FromArgb(255, 235, 235, 235)
$RED    = [System.Drawing.Color]::FromArgb(255, 255, 72, 96)
$GREY   = [System.Drawing.Color]::FromArgb(255, 150, 150, 150)

function New-Canvas([int]$size, [bool]$transparent) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.PixelOffsetMode = 'HighQuality'
  if ($transparent) { $g.Clear([System.Drawing.Color]::Transparent) } else { $g.Clear($BG) }
  return @($bmp, $g)
}

function Save($bmp, $g, $name) {
  $g.Dispose()
  $bmp.Save((Join-Path $out $name), [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
}

# --- фигуры в нормализованных координатах (0..1), s = размер ---
function P([double]$x, [double]$y, [double]$s) { New-Object System.Drawing.PointF ([float]($x * $s)), ([float]($y * $s)) }

function Heart-Path([double]$s, [double]$scale = 1.0) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $o = (1 - $scale) / 2
  function Q([double]$x, [double]$y) { P ($o + $x * $scale) ($o + $y * $scale) $s }
  $p.AddBezier((Q 0.5 0.86), (Q 0.22 0.66), (Q 0.08 0.50), (Q 0.10 0.34))
  $p.AddBezier((Q 0.10 0.34), (Q 0.12 0.16), (Q 0.36 0.08), (Q 0.5 0.28))
  $p.AddBezier((Q 0.5 0.28), (Q 0.64 0.08), (Q 0.88 0.16), (Q 0.90 0.34))
  $p.AddBezier((Q 0.90 0.34), (Q 0.92 0.50), (Q 0.78 0.66), (Q 0.5 0.86))
  $p.CloseFigure()
  return $p
}

function Draw-Play($g, $s, $c) {
  $b = New-Object System.Drawing.SolidBrush $c
  $pts = [System.Drawing.PointF[]]@((P 0.36 0.26 $s), (P 0.36 0.74 $s), (P 0.76 0.50 $s))
  $g.FillPolygon($b, $pts)
}
function Draw-Pause($g, $s, $c) {
  $b = New-Object System.Drawing.SolidBrush $c
  $g.FillRectangle($b, [float](0.31 * $s), [float](0.26 * $s), [float](0.13 * $s), [float](0.48 * $s))
  $g.FillRectangle($b, [float](0.56 * $s), [float](0.26 * $s), [float](0.13 * $s), [float](0.48 * $s))
}
function Draw-Next($g, $s, $c, [bool]$mirror) {
  $b = New-Object System.Drawing.SolidBrush $c
  if ($mirror) { $g.TranslateTransform([float]$s, 0); $g.ScaleTransform(-1, 1) }
  $g.FillPolygon($b, [System.Drawing.PointF[]]@((P 0.28 0.28 $s), (P 0.28 0.72 $s), (P 0.62 0.50 $s)))
  $g.FillRectangle($b, [float](0.63 * $s), [float](0.28 * $s), [float](0.09 * $s), [float](0.44 * $s))
  $g.ResetTransform()
}
function Draw-Heart($g, $s, $c, [bool]$filled) {
  $path = Heart-Path $s 0.78
  if ($filled) { $g.FillPath((New-Object System.Drawing.SolidBrush $c), $path) }
  else {
    $pen = New-Object System.Drawing.Pen $c, ([float](0.065 * $s))
    $pen.LineJoin = 'Round'
    $g.DrawPath($pen, $path)
  }
}
function Draw-Slash($g, $s, $c, $gap) {
  # линия с «прорезью» цвета фона, чтобы перечёркивание читалось на заливке
  $w = [float](0.065 * $s)
  $penGap = New-Object System.Drawing.Pen $gap, ([float]($w * 2.4))
  $penGap.StartCap = 'Round'; $penGap.EndCap = 'Round'
  $pen = New-Object System.Drawing.Pen $c, $w
  $pen.StartCap = 'Round'; $pen.EndCap = 'Round'
  $g.DrawLine($penGap, (P 0.22 0.20 $s), (P 0.78 0.80 $s))
  $g.DrawLine($pen, (P 0.22 0.20 $s), (P 0.78 0.80 $s))
}
function Draw-Note($g, $s, $c) {
  $b = New-Object System.Drawing.SolidBrush $c
  $g.FillEllipse($b, [float](0.22 * $s), [float](0.60 * $s), [float](0.20 * $s), [float](0.15 * $s))
  $g.FillEllipse($b, [float](0.56 * $s), [float](0.54 * $s), [float](0.20 * $s), [float](0.15 * $s))
  $g.FillRectangle($b, [float](0.37 * $s), [float](0.28 * $s), [float](0.05 * $s), [float](0.40 * $s))
  $g.FillRectangle($b, [float](0.71 * $s), [float](0.22 * $s), [float](0.05 * $s), [float](0.40 * $s))
  $g.FillPolygon($b, [System.Drawing.PointF[]]@((P 0.37 0.28 $s), (P 0.76 0.20 $s), (P 0.76 0.30 $s), (P 0.37 0.38 $s)))
}

# --- картинки кнопок 144x144 (тёмный фон) ---
$K = 144
$c = New-Canvas $K $false; Draw-Play  $c[1] $K $YELLOW;               Save $c[0] $c[1] 'play.png'
$c = New-Canvas $K $false; Draw-Pause $c[1] $K $YELLOW;               Save $c[0] $c[1] 'pause.png'
$c = New-Canvas $K $false; Draw-Next  $c[1] $K $WHITE $false;         Save $c[0] $c[1] 'next.png'
$c = New-Canvas $K $false; Draw-Next  $c[1] $K $WHITE $true;          Save $c[0] $c[1] 'previous.png'
$c = New-Canvas $K $false; Draw-Heart $c[1] $K $WHITE $false;         Save $c[0] $c[1] 'like_off.png'
$c = New-Canvas $K $false; Draw-Heart $c[1] $K $RED $true;            Save $c[0] $c[1] 'like_on.png'
$c = New-Canvas $K $false; Draw-Heart $c[1] $K $WHITE $false; Draw-Slash $c[1] $K $WHITE $BG; Save $c[0] $c[1] 'dislike_off.png'
$c = New-Canvas $K $false; Draw-Heart $c[1] $K $GREY $true;   Draw-Slash $c[1] $K $WHITE $BG; Save $c[0] $c[1] 'dislike_on.png'
$c = New-Canvas $K $false; Draw-Note  $c[1] $K $YELLOW;               Save $c[0] $c[1] 'nowplaying.png'

# --- иконки в списке действий (прозрачный фон, белый значок) 40 и 80 px ---
$T = [System.Drawing.Color]::Transparent
foreach ($pair in @(@(40, ''), @(80, '@2x'))) {
  $n = $pair[0]; $suf = $pair[1]
  $c = New-Canvas $n $true; Draw-Play $c[1] $n $WHITE;                        Save $c[0] $c[1] "action_playpause$suf.png"
  $c = New-Canvas $n $true; Draw-Next $c[1] $n $WHITE $false;                 Save $c[0] $c[1] "action_next$suf.png"
  $c = New-Canvas $n $true; Draw-Next $c[1] $n $WHITE $true;                  Save $c[0] $c[1] "action_previous$suf.png"
  $c = New-Canvas $n $true; Draw-Heart $c[1] $n $WHITE $false;                Save $c[0] $c[1] "action_like$suf.png"
  $c = New-Canvas $n $true; Draw-Heart $c[1] $n $WHITE $false; Draw-Slash $c[1] $n $WHITE $T; Save $c[0] $c[1] "action_dislike$suf.png"
  $c = New-Canvas $n $true; Draw-Note $c[1] $n $WHITE;                        Save $c[0] $c[1] "action_nowplaying$suf.png"
}

# --- иконка плагина и категории ---
foreach ($pair in @(@(72, ''), @(144, '@2x'))) {
  $c = New-Canvas $pair[0] $false; Draw-Note $c[1] $pair[0] $YELLOW; Save $c[0] $c[1] "plugin$($pair[1]).png"
}
foreach ($pair in @(@(28, ''), @(56, '@2x'))) {
  $c = New-Canvas $pair[0] $true; Draw-Note $c[1] $pair[0] $WHITE; Save $c[0] $c[1] "category$($pair[1]).png"
}

Get-ChildItem $out -Filter *.png | Select-Object Name, Length | Format-Table -AutoSize
