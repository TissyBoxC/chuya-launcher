param(
  [string]$ManifestPath = (Join-Path $PSScriptRoot '..\test-results\build-freeze-manifest.json')
)

$ErrorActionPreference = 'Stop'
if ($PSVersionTable.PSEdition -eq 'Desktop') {
  $userModules = Join-Path $HOME 'Documents\WindowsPowerShell\Modules'
  $machineModules = Join-Path $env:ProgramFiles 'WindowsPowerShell\Modules'
  $systemModules = Join-Path $env:SystemRoot 'system32\WindowsPowerShell\v1.0\Modules'
  $env:PSModulePath = "$userModules;$machineModules;$systemModules"
}
$LauncherRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$ManifestPath = [System.IO.Path]::GetFullPath($ManifestPath)
. (Join-Path $PSScriptRoot 'freeze-common.ps1')

function Add-FrozenFile {
  param(
    [Parameter(Mandatory = $true)]$Items,
    [Parameter(Mandatory = $true)][string]$RelativePath
  )
  $normalized = $RelativePath.Replace('\', '/')
  if ($normalized -match '^[A-Za-z]:' -or $normalized -match '^/' -or $normalized -match '(^|/)\.\.(/|$)') {
    throw "Refusing non-relative build freeze path: $RelativePath"
  }
  $absolute = Join-Path $LauncherRoot $normalized
  if (-not (Test-Path -LiteralPath $absolute -PathType Leaf)) {
    throw "Required build input is missing: $normalized"
  }
  $item = Get-Item -LiteralPath $absolute
  $Items.Add([pscustomobject]@{
    path = $normalized
    size = [long]$item.Length
    sha256 = (Get-FileHash -LiteralPath $absolute -Algorithm SHA256).Hash.ToLowerInvariant()
  })
}

$items = New-Object 'System.Collections.Generic.List[object]'
$fixedPaths = @(
  'scripts/build-release.ps1',
  'scripts/verify-install.ps1',
  'scripts/verify-payload.ps1',
  'scripts/copy-game.ps1',
  'scripts/generate-build-freeze.ps1',
  'scripts/generate-source-freeze.ps1',
  'scripts/freeze-common.ps1',
  'scripts/host-policy.ps1',
  'scripts/test-host-policy.ps1',
  'scripts/xmp-cleanup.ps1',
  'scripts/clean-payload-xmp.ps1',
  'scripts/test-xmp-cleanup.ps1',
  'scripts/installer-evidence.ps1',
  'scripts/test-installer-evidence.ps1',
  'scripts/payload-log-evidence.ps1',
  'scripts/test-payload-log-evidence.ps1',
  'scripts/check-login-surface.mjs',
  'test-results/src-freeze-manifest.json',
  'package.json',
  'package-lock.json',
  'electron.vite.config.ts',
  'tsconfig.json',
  'tsconfig.node.json',
  'tsconfig.web.json',
  'vitest.config.ts',
  'resources/game/payload.json',
  'resources/authlib-injector.jar',
  'resources/game/.minecraft/versions/Clark/mods/chuyaguard-1.0.0.jar',
  'build/icon.ico'
)
foreach ($relativePath in $fixedPaths) {
  Add-FrozenFile -Items $items -RelativePath $relativePath
}

$brandRoot = Join-Path $LauncherRoot 'resources\brand'
if (-not (Test-Path -LiteralPath $brandRoot -PathType Container)) {
  throw "Brand asset directory is missing: $brandRoot"
}
$brandFiles = @(Get-ChildItem -LiteralPath $brandRoot -Recurse -File)
if ($brandFiles.Count -lt 1) {
  throw "Brand asset directory is empty: $brandRoot"
}
foreach ($brandFile in $brandFiles) {
  $relative = $brandFile.FullName.Substring($LauncherRoot.Length + 1)
  Add-FrozenFile -Items $items -RelativePath $relative
}

$runtimeRoot = Join-Path $LauncherRoot 'resources\runtime'
if (-not (Test-Path -LiteralPath $runtimeRoot -PathType Container)) {
  throw "Bundled Java runtime directory is missing: $runtimeRoot"
}
$runtimeFiles = @(Get-ChildItem -LiteralPath $runtimeRoot -Recurse -File)
if ($runtimeFiles.Count -lt 1) {
  throw "Bundled Java runtime directory is empty: $runtimeRoot"
}
foreach ($runtimeFile in $runtimeFiles) {
  $relative = $runtimeFile.FullName.Substring($LauncherRoot.Length + 1)
  Add-FrozenFile -Items $items -RelativePath $relative
}

$itemsByPath = @{}
foreach ($item in $items) {
  if ($itemsByPath.ContainsKey($item.path)) {
    throw "Duplicate build freeze path: $($item.path)"
  }
  $itemsByPath[$item.path] = $item
}
$sortedPaths = @(Get-OrdinalSortedStrings -Values ([string[]]@($itemsByPath.Keys)))
$sortedItems = @(
  foreach ($relativePath in $sortedPaths) {
    $itemsByPath[$relativePath]
  }
)
$lines = New-Object 'System.Collections.Generic.List[string]'
foreach ($item in $sortedItems) {
  $lines.Add("$($item.path):$($item.sha256)")
}
$aggregateText = [string]::Join("`n", $lines)
$aggregate = Get-Sha256HexFromText -Text $aggregateText

$payloadMarker = Join-Path $LauncherRoot 'resources\game\payload.json'
$payload = Get-Content -LiteralPath $payloadMarker -Raw | ConvertFrom-Json
$payloadMarkerHash = (Get-FileHash -LiteralPath $payloadMarker -Algorithm SHA256).Hash.ToLowerInvariant()

$payloadGameRoot = Join-Path $LauncherRoot 'resources\game\.minecraft'
if (-not (Test-Path -LiteralPath $payloadGameRoot -PathType Container)) {
  throw "Payload game root is missing: $payloadGameRoot"
}
$payloadEntries = @(
  Get-ChildItem -LiteralPath $payloadGameRoot -Recurse -File |
    ForEach-Object {
      [pscustomobject]@{
        file = $_
        relative = $_.FullName.Substring($LauncherRoot.Length + 1).Replace('\', '/')
      }
    }
)
$payloadByPath = @{}
foreach ($payloadEntry in $payloadEntries) {
  if ($payloadByPath.ContainsKey($payloadEntry.relative)) {
    throw "Duplicate payload relative path: $($payloadEntry.relative)"
  }
  $payloadByPath[$payloadEntry.relative] = $payloadEntry.file
}
$payloadOrderedPaths = @(
  Get-OrdinalSortedStrings -Values ([string[]]@(
    $payloadEntries | ForEach-Object { $_.relative }
  ))
)
$payloadActualBytes = [long](($payloadEntries | ForEach-Object { $_.file.Length } | Measure-Object -Sum).Sum)
$payloadModsDirectory = Join-Path $payloadGameRoot 'versions\Clark\mods'
$payloadModCount = @(Get-ChildItem -LiteralPath $payloadModsDirectory -File -Filter '*.jar').Count
$payloadGuardPath = Join-Path $payloadModsDirectory 'chuyaguard-1.0.0.jar'
if (-not (Test-Path -LiteralPath $payloadGuardPath -PathType Leaf)) {
  throw "Payload guard JAR is missing: $payloadGuardPath"
}
$payloadGuardHash = (Get-FileHash -LiteralPath $payloadGuardPath -Algorithm SHA256).Hash.ToLowerInvariant()
if ([int]$payload.files -ne $payloadEntries.Count) {
  throw "payload.json file count does not match payload content: marker=$($payload.files) actual=$($payloadEntries.Count)"
}
if ([long]$payload.payloadBytes -ne $payloadActualBytes) {
  throw "payload.json byte count does not match payload content: marker=$($payload.payloadBytes) actual=$payloadActualBytes"
}
if ([int]$payload.clarkMods -ne $payloadModCount) {
  throw "payload.json Clark mod count does not match payload content: marker=$($payload.clarkMods) actual=$($payloadModCount)"
}
if (([string]$payload.guardSha256).ToLowerInvariant() -ne $payloadGuardHash) {
  throw "payload.json guard hash does not match payload guard JAR: marker=$($payload.guardSha256) actual=$payloadGuardHash"
}

$payloadFileSetLines = New-Object 'System.Collections.Generic.List[string]'
foreach ($relative in $payloadOrderedPaths) {
  $payloadFile = $payloadByPath[$relative]
  if ($null -eq $payloadFile) {
    throw "Payload ordered verification lost a file: $relative"
  }
  $fileHash = (Get-FileHash -LiteralPath $payloadFile.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
  $payloadFileSetLines.Add("$relative`:$($payloadFile.Length)`:$fileHash")
}
$payloadFileSetText = [string]::Join("`n", $payloadFileSetLines)
$payloadFileSetSha256 = Get-Sha256HexFromText -Text $payloadFileSetText

$companionGuardPath = [System.IO.Path]::GetFullPath((Join-Path $LauncherRoot '..\companion-mod\build\libs\chuyaguard-1.0.0.jar'))
if (-not (Test-Path -LiteralPath $companionGuardPath -PathType Leaf)) {
  throw "Companion mod build artifact is missing: $companionGuardPath"
}
$companionGuardItem = Get-Item -LiteralPath $companionGuardPath
$companionGuardHash = (Get-FileHash -LiteralPath $companionGuardPath -Algorithm SHA256).Hash.ToLowerInvariant()
if ($companionGuardHash -ne $payloadGuardHash) {
  throw "Companion mod build artifact does not match the payload guard JAR: build=$companionGuardHash payload=$payloadGuardHash"
}

$payloadDigestText = "files=$([int]$payload.files)`nbytes=$([long]$payload.payloadBytes)`nmarkerSha256=$payloadMarkerHash"
$payloadDigestSha256 = Get-Sha256HexFromText -Text $payloadDigestText

$manifest = [ordered]@{
  generatedAt = (Get-Date).ToUniversalTime().ToString('o')
  fileCount = $sortedItems.Count
  sort = 'System.StringComparer.Ordinal'
  aggregateMethod = 'SHA256 over UTF-8 lines of "<relative path>:<file sha256>" in ordinal path order, joined with LF without trailing newline'
  aggregateSha256 = $aggregate
  externalFiles = @(
    [ordered]@{
      path = '../companion-mod/build/libs/chuyaguard-1.0.0.jar'
      size = [long]$companionGuardItem.Length
      sha256 = $companionGuardHash
    }
  )
  payloadDigest = [ordered]@{
    files = [int]$payload.files
    bytes = [long]$payload.payloadBytes
    guardSha256 = $payloadGuardHash
    markerSha256 = $payloadMarkerHash
    fileSetSha256 = $payloadFileSetSha256
    digestSha256 = $payloadDigestSha256
  }
  files = $sortedItems
}

$manifestDirectory = Split-Path -Parent $ManifestPath
New-Item -ItemType Directory -Force -Path $manifestDirectory | Out-Null
$manifestJson = $manifest | ConvertTo-Json -Depth 6
[System.IO.File]::WriteAllText($ManifestPath, $manifestJson, (New-Object System.Text.UTF8Encoding($false)))

Write-Host '=== Build freeze manifest generated ==='
Write-Host "Manifest:  $ManifestPath"
Write-Host "Files:     $($sortedItems.Count)"
Write-Host "Aggregate: $aggregate"
Write-Host "Payload:   $($payload.files) files / $($payload.payloadBytes) bytes / marker=$payloadMarkerHash"
Write-Host "Payload fileset: $payloadFileSetSha256"
Write-Host "Companion guard: $companionGuardHash"
Write-Host "Payload digest: $payloadDigestSha256"
