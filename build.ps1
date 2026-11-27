# Builds the Chrome and Firefox packages from src/, manifests/ and icons/.
#   dist\chrome\   load this folder with "Load unpacked" in Chrome
#   dist\firefox\  load manifest.json from here in about:debugging
#   dist\usage-gauge-chrome.zip, dist\usage-gauge-firefox.zip  for store upload or sharing
# The icons are PNGs rendered from icons\src\*.svg (16 px from icon-small,
# 32 px from icon-medium, 48 and 128 px from icon-large).
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$dist = Join-Path $root 'dist'
$icons = Join-Path $root 'icons'

foreach ($size in 16, 32, 48, 128) {
  if (-not (Test-Path (Join-Path $icons "icon$size.png"))) { throw "Missing icons\icon$size.png" }
}

if (Test-Path $dist) { Remove-Item -Recurse -Force $dist }
foreach ($target in 'chrome', 'firefox') {
  $out = Join-Path $dist $target
  New-Item -ItemType Directory -Force (Join-Path $out 'icons') | Out-Null
  Copy-Item (Join-Path $root 'src\*') $out
  Copy-Item (Join-Path $icons '*.png') (Join-Path $out 'icons')
  Copy-Item (Join-Path $root "manifests\$target.json") (Join-Path $out 'manifest.json')
  # Zip with forward-slash paths, which both stores require.
  Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
  $zip = Join-Path $dist "usage-gauge-$target.zip"
  $archive = [System.IO.Compression.ZipFile]::Open($zip, 'Create')
  try {
    Get-ChildItem -Recurse -File $out | ForEach-Object {
      $entry = $_.FullName.Substring($out.Length + 1).Replace('\', '/')
      [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $_.FullName, $entry) | Out-Null
    }
  } finally {
    $archive.Dispose()
  }
}
Get-ChildItem -Recurse -File $dist | ForEach-Object { $_.FullName.Substring($dist.Length + 1) }
