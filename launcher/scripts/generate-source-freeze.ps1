param(
  [string]$ManifestPath = (Join-Path $PSScriptRoot '..\test-results\src-freeze-manifest.json')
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

$scopeRoots = @('src', 'tests')
$itemsByPath = @{}
foreach ($scopeRoot in $scopeRoots) {
  $absoluteRoot = Join-Path $LauncherRoot $scopeRoot
  if (-not (Test-Path -LiteralPath $absoluteRoot -PathType Container)) {
    throw "Source freeze scope directory is missing: $absoluteRoot"
  }
  $files = @(Get-ChildItem -LiteralPath $absoluteRoot -Recurse -File)
  if ($files.Count -lt 1) {
    throw "Source freeze scope directory is empty: $absoluteRoot"
  }
  foreach ($file in $files) {
    $relative = Get-LauncherRelativePath -LauncherRoot $LauncherRoot -Path $file.FullName
    if ($itemsByPath.ContainsKey($relative)) {
      throw "Duplicate source freeze path: $relative"
    }
    $itemsByPath[$relative] = [pscustomobject]@{
      path = $relative
      size = [long]$file.Length
      lastWriteTimeUtc = $file.LastWriteTimeUtc.ToString('o')
      sha256 = (Get-Sha256HexFromFile -Path $file.FullName)
    }
  }
}

if ($itemsByPath.Count -lt 1) {
  throw 'Source freeze scope contains no files.'
}
$sortedPaths = @(Get-OrdinalSortedStrings -Values ([string[]]@($itemsByPath.Keys)))
$sortedItems = New-Object 'System.Collections.Generic.List[object]'
$lines = New-Object 'System.Collections.Generic.List[string]'
foreach ($relative in $sortedPaths) {
  $item = $itemsByPath[$relative]
  if ($null -eq $item) {
    throw "Source freeze sort produced an unknown path: $relative"
  }
  $sortedItems.Add($item)
  $lines.Add("$($item.path):$($item.sha256)")
}

$aggregateText = [string]::Join("`n", $lines)
$aggregate = Get-Sha256HexFromText -Text $aggregateText
$manifest = [ordered]@{
  generatedAt = (Get-Date).ToUniversalTime().ToString('o')
  fileCount = $sortedItems.Count
  scope = 'src/** + tests/**'
  sort = 'System.StringComparer.Ordinal'
  aggregateMethod = 'SHA256 over UTF-8 lines of "<relative path>:<file sha256>" in ordinal path order, joined with LF without trailing newline'
  aggregateSha256 = $aggregate
  files = $sortedItems
}

$manifestDirectory = Split-Path -Parent $ManifestPath
New-Item -ItemType Directory -Force -Path $manifestDirectory | Out-Null
[System.IO.File]::WriteAllText(
  $ManifestPath,
  ($manifest | ConvertTo-Json -Depth 6),
  (New-Object System.Text.UTF8Encoding($false))
)

Write-Host '=== Source freeze manifest generated ==='
Write-Host "Manifest:  $ManifestPath"
Write-Host "Scope:     src/** + tests/**"
Write-Host "Files:     $($sortedItems.Count)"
Write-Host "Sort:      System.StringComparer.Ordinal (invariant, case-sensitive)"
Write-Host "Aggregate: $aggregate"

