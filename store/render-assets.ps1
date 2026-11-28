# Renders the store screenshots and promo tile from the real add-on code,
# using store\demo\ (sample figures, no claude.ai account involved).
# Needs Microsoft Edge. Run from anywhere:  .\store\render-assets.ps1
# Render only some images with -Only and part of their names:  -Only positions   or   -Only 3,promo
param([string[]]$Only)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$store = $PSScriptRoot
$port = 8765
$edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") |
  Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $edge) { throw 'Microsoft Edge not found.' }

# A tiny local server: /ext/* is the add-on (pages get the demo shim injected),
# /demo/* the harness, /chat/* the demo chat page.
$server = Start-Job -ArgumentList $root, $port -ScriptBlock {
  param($root, $port)
  $listener = [System.Net.HttpListener]::new()
  $listener.Prefixes.Add("http://localhost:$port/")
  $listener.Start()
  $types = @{ '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript'; '.css' = 'text/css'; '.png' = 'image/png'; '.svg' = 'image/svg+xml' }
  while ($listener.IsListening) {
    $ctx = $listener.GetContext()
    $path = $ctx.Request.Url.AbsolutePath
    if ($path -eq '/quit') { $ctx.Response.Close(); $listener.Stop(); break }
    $file = $null
    if ($path -like '/ext/*') { $file = Join-Path $root ('src\' + $path.Substring(5)) }
    elseif ($path -like '/ext/icons/*') { $file = Join-Path $root ('icons\' + $path.Substring(11)) }
    elseif ($path -like '/demo/*') { $file = Join-Path $root ('store\demo\' + $path.Substring(6)) }
    elseif ($path -like '/chat/*') { $file = Join-Path $root 'store\demo\page.html' }
    $res = $ctx.Response
    if ($file -and (Test-Path $file -PathType Leaf)) {
      $ext = [IO.Path]::GetExtension($file)
      $bytes = [IO.File]::ReadAllBytes($file)
      if ($path -like '/ext/*.html') {
        $html = [Text.Encoding]::UTF8.GetString($bytes).Replace('<script src="shared.js">', '<script src="/demo/shim.js"></script><script src="shared.js">')
        $bytes = [Text.Encoding]::UTF8.GetBytes($html)
      }
      $res.ContentType = $types[$ext]
      $res.OutputStream.Write($bytes, 0, $bytes.Length)
    } else { $res.StatusCode = 404 }
    $res.Close()
  }
}
Start-Sleep -Milliseconds 800

$shots = @(
  @{ out = 'screenshot-1-gauge.png'; size = '1280,800'; url = "/chat/00000000-0000-4000-8000-000000000001?h=Your Claude limits, at a glance&s=5-hour and weekly usage, reset times and chat capacity, right above the message box." },
  @{ out = 'screenshot-2-details.png'; size = '1280,800'; url = "/chat/00000000-0000-4000-8000-000000000001?dark=1&expanded=1&advanced=1&five=83&w=820&z=1.05&h=Details when you want them&s=Weekly breakdown, Advanced estimates, colors and layout. Light and dark." },
  @{ out = 'screenshot-3-popup-settings.png'; size = '1280,800'; url = '/demo/extras.html' },
  @{ out = 'screenshot-4-drag-to-dock.png'; size = '1280,800'; url = '/demo/drag-to-dock.html' },
  @{ out = 'screenshot-5-positions-overview.png'; size = '1280,800'; url = '/demo/positions-overview.html' },
  @{ out = 'promo-440x280.png'; size = '440,280'; url = '/demo/promo.html' }
)
if ($Only) { $shots = @($shots | Where-Object { $o = $_.out; $Only | Where-Object { $o -like "*$_*" } }) }
if (-not $shots) { throw "No image matches -Only $($Only -join ', ')." }
$profile = Join-Path $env:TEMP "usage-gauge-render-$PID"
try {
  foreach ($s in $shots) {
    $target = Join-Path $store $s.out
    $url = "http://localhost:$port" + ($s.url -replace ' ', '%20')
    Start-Process -FilePath $edge -Wait -WindowStyle Hidden -ArgumentList @(
      '--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars', '--force-device-scale-factor=1',
      "--user-data-dir=$profile", "--window-size=$($s.size)", '--virtual-time-budget=6000', "--screenshot=$target", $url)
    "{0}: {1}" -f $s.out, (Test-Path $target)
  }
} finally {
  # Ask the server to stop first; stopping the job while it waits for a request hangs.
  try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 "http://localhost:$port/quit" | Out-Null } catch {}
  Stop-Job $server; Remove-Job $server -Force
  Remove-Item -Recurse -Force $profile -ErrorAction SilentlyContinue
}
