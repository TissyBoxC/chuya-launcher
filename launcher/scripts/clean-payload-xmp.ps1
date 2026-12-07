param(
  [string]$PayloadRoot = (Join-Path $PSScriptRoot '..\resources\game'),
  [switch]$UpdateMarker,
  [string]$OutputJson = ''
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'xmp-cleanup.ps1')

$PayloadRoot = [System.IO.Path]::GetFullPath($PayloadRoot)
$GameRoot = Join-Path $PayloadRoot '.minecraft'
$MarkerPath = Join-Path $PayloadRoot 'payload.json'

$before = @(Get-PayloadCreatorPathHits -GameRoot $GameRoot)
$cleanup = Invoke-PayloadXmpCleanup -GameRoot $GameRoot
$after = @(Get-PayloadCreatorPathHits -GameRoot $GameRoot)

if ($UpdateMarker) {
  if (-not (Test-Path -LiteralPath $MarkerPath -PathType Leaf)) {
    throw "Payload marker is missing: $MarkerPath"
  }
  $marker = [System.IO.File]::ReadAllText(
    $MarkerPath,
    [System.Text.Encoding]::UTF8
  ) | ConvertFrom-Json
  $payloadFiles = @(Get-ChildItem -LiteralPath $GameRoot -Recurse -File)
  $payloadBytes = [long](($payloadFiles | Measure-Object -Property Length -Sum).Sum)
  $modsDirectory = Join-Path $GameRoot 'versions\Clark\mods'
  $modCount = (Get-ChildItem -LiteralPath $modsDirectory -File -Filter '*.jar' | Measure-Object).Count
  $guardPath = Join-Path $modsDirectory 'chuyaguard-1.0.0.jar'
  $guardHash = (Get-FileHash -LiteralPath $guardPath -Algorithm SHA256).Hash.ToLowerInvariant()
  $marker.files = $payloadFiles.Count
  $marker.payloadBytes = $payloadBytes
  $marker.clarkMods = $modCount
  $marker.guardSha256 = $guardHash
  [System.IO.File]::WriteAllText(
    $MarkerPath,
    ($marker | ConvertTo-Json -Depth 4),
    (New-Object System.Text.UTF8Encoding($false))
  )
}

$summary = [pscustomobject]@{
  status = $(if ($cleanup.errors.Count -eq 0 -and $after.Count -eq 0) { 'PASS' } else { 'FAIL' })
  payloadRoot = $PayloadRoot
  gameRoot = $GameRoot
  scannedXmpFiles = $cleanup.scannedXmpFiles
  scannedZipFiles = $cleanup.scannedZipFiles
  cleanedFiles = @($cleanup.cleanedFiles)
  cleanedZipEntries = @($cleanup.cleanedZipEntries)
  errors = @($cleanup.errors)
  hitsBefore = $before
  hitsAfter = $after
  markerUpdated = [bool]$UpdateMarker
  generatedAt = (Get-Date).ToUniversalTime().ToString('o')
}

Write-Host '=== Payload XMP creator-path cleanup ==='
Write-Host "Game root:       $GameRoot"
Write-Host "XMP scanned:     $($summary.scannedXmpFiles) files"
Write-Host "ZIP scanned:     $($summary.scannedZipFiles) files"
Write-Host "Hits before:     $($before.Count)"
Write-Host "Cleaned files:   $($summary.cleanedFiles.Count)"
Write-Host "Cleaned entries: $($summary.cleanedZipEntries.Count)"
Write-Host "Hits after:      $($after.Count)"
if ($UpdateMarker) {
  Write-Host "Marker updated:  $MarkerPath"
}
foreach ($hit in $after) {
  Write-Host "[FAIL] remaining: $($hit.path) :: $($hit.sample)"
}
foreach ($errorItem in $summary.errors) {
  Write-Host "[FAIL] $errorItem"
}
Write-Host "Cleanup result:  $($summary.status)"

if ($OutputJson) {
  $resolved = [System.IO.Path]::GetFullPath($OutputJson)
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $resolved) | Out-Null
  [System.IO.File]::WriteAllText(
    $resolved,
    ($summary | ConvertTo-Json -Depth 6),
    (New-Object System.Text.UTF8Encoding($false))
  )
  Write-Host "Report: $resolved"
}

if ($summary.status -ne 'PASS') {
  exit 1
}
exit 0

