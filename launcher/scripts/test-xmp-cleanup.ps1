param(
  [string]$OutputJson = (Join-Path $PSScriptRoot '..\test-results\round6-xmp-cleanup-tests.json')
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
. (Join-Path $PSScriptRoot 'xmp-cleanup.ps1')

$root = Join-Path $env:TEMP ("chuya-xmp-cleanup-" + [guid]::NewGuid().ToString('N'))
$gameRoot = Join-Path $root '.minecraft'
$zipSource = Join-Path $root 'zip-source'
$zipPath = Join-Path $gameRoot 'resourcepacks\creator-pack.zip'
$standaloneXmp = Join-Path $gameRoot 'screenshots\creator.xmp'
$checks = New-Object 'System.Collections.Generic.List[object]'
$failures = New-Object 'System.Collections.Generic.List[string]'

function Add-XmpTestCheck {
  param(
    [Parameter(Mandatory = $true)][string]$Name,
    [Parameter(Mandatory = $true)][bool]$Passed,
    [Parameter(Mandatory = $true)][string]$Evidence
  )
  $status = if ($Passed) { 'PASS' } else { 'FAIL' }
  Write-Host ("[{0}] {1}: {2}" -f $status, $Name, $Evidence)
  $checks.Add([pscustomobject]@{
    name = $Name
    status = $status
    passed = $Passed
    evidence = $Evidence
  })
  if (-not $Passed) {
    $failures.Add("$Name`: $Evidence")
  }
}

function Read-ZipEntryText {
  param(
    [Parameter(Mandatory = $true)][string]$ArchivePath,
    [Parameter(Mandatory = $true)][string]$EntryName
  )
  $archive = [System.IO.Compression.ZipFile]::OpenRead($ArchivePath)
  try {
    $normalizedEntryName = $EntryName.Replace('\', '/')
    $entry = @(
      $archive.Entries |
        Where-Object { $_.FullName.Replace('\', '/') -eq $normalizedEntryName }
    ) | Select-Object -First 1
    if ($null -eq $entry) {
      throw "ZIP entry is missing: $EntryName"
    }
    $reader = New-Object System.IO.StreamReader(
      $entry.Open(),
      [System.Text.Encoding]::UTF8,
      $true
    )
    try {
      return $reader.ReadToEnd()
    } finally {
      $reader.Dispose()
    }
  } finally {
    $archive.Dispose()
  }
}

try {
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $standaloneXmp) | Out-Null
  New-Item -ItemType Directory -Force -Path (Join-Path $zipSource 'docs') | Out-Null
  New-Item -ItemType Directory -Force -Path (Join-Path $zipSource 'assets') | Out-Null

  $creatorPath = 'C:\Users\Alice\Documents\private-art.psd'
  $xmpText = @"
<?xpacket begin=""﻿""?>
<x:xmpmeta xmlns:x=""adobe:ns:meta/"">
  <rdf:RDF xmlns:rdf=""http://www.w3.org/1999/02/22-rdf-syntax-ns#"">
    <rdf:Description xmlns:creatorAtom=""http://ns.adobe.com/creatorAtom/1.0/"">
      <creatorAtom:uncProjectPath>$creatorPath</creatorAtom:uncProjectPath>
      <creatorAtom:absolutePath>\\workstation\private\source.psd</creatorAtom:absolutePath>
    </rdf:Description>
  </rdf:RDF>
</x:xmpmeta>
<?xpacket end=""w""?>
"@
  [System.IO.File]::WriteAllText(
    $standaloneXmp,
    $xmpText,
    (New-Object System.Text.UTF8Encoding($false))
  )
  [System.IO.File]::WriteAllText(
    (Join-Path $zipSource 'docs\creator.xmp'),
    $xmpText,
    (New-Object System.Text.UTF8Encoding($false))
  )
  [System.IO.File]::WriteAllText(
    (Join-Path $zipSource 'docs\readme.txt'),
    'keep-me',
    (New-Object System.Text.UTF8Encoding($false))
  )
  [System.IO.File]::WriteAllBytes(
    (Join-Path $zipSource 'assets\payload.bin'),
    [byte[]](0..63)
  )

  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $zipPath) | Out-Null
  [System.IO.Compression.ZipFile]::CreateFromDirectory(
    $zipSource,
    $zipPath,
    [System.IO.Compression.CompressionLevel]::Optimal,
    $false
  )

  $archiveBefore = [System.IO.Compression.ZipFile]::OpenRead($zipPath)
  try {
    $entryNamesBefore = @($archiveBefore.Entries | ForEach-Object { $_.FullName } | Sort-Object)
    $entryCountBefore = @($archiveBefore.Entries).Count
  } finally {
    $archiveBefore.Dispose()
  }
  $readmeBefore = Read-ZipEntryText -ArchivePath $zipPath -EntryName 'docs/readme.txt'
  $hitsBefore = @(Get-PayloadCreatorPathHits -GameRoot $gameRoot)
  Add-XmpTestCheck -Name 'fixture-contains-creator-paths' -Passed (
    $hitsBefore.Count -ge 2
  ) -Evidence "hits=$($hitsBefore.Count), kinds=$((@($hitsBefore | ForEach-Object { $_.kind }) -join ','))"

  $cleanup = Invoke-PayloadXmpCleanup -GameRoot $gameRoot
  $hitsAfter = @(Get-PayloadCreatorPathHits -GameRoot $gameRoot)
  Add-XmpTestCheck -Name 'cleanup-reports-no-errors' -Passed (
    @($cleanup.errors).Count -eq 0
  ) -Evidence "errors=$(@($cleanup.errors) -join '; ')"
  Add-XmpTestCheck -Name 'cleanup-scans-both-surfaces' -Passed (
    $cleanup.scannedXmpFiles -eq 1 -and $cleanup.scannedZipFiles -eq 1
  ) -Evidence "xmpFiles=$($cleanup.scannedXmpFiles), zipFiles=$($cleanup.scannedZipFiles)"
  Add-XmpTestCheck -Name 'cleanup-rewrites-xmp-surfaces' -Passed (
    @($cleanup.cleanedFiles).Count -eq 1 -and
    @($cleanup.cleanedZipEntries).Count -eq 1
  ) -Evidence "files=$(@($cleanup.cleanedFiles).Count), zipEntries=$(@($cleanup.cleanedZipEntries).Count)"
  Add-XmpTestCheck -Name 'cleanup-removes-all-creator-paths' -Passed (
    $hitsAfter.Count -eq 0
  ) -Evidence "hitsAfter=$($hitsAfter.Count)"

  $archiveAfter = [System.IO.Compression.ZipFile]::OpenRead($zipPath)
  try {
    $entryNamesAfter = @($archiveAfter.Entries | ForEach-Object { $_.FullName } | Sort-Object)
    $entryCountAfter = @($archiveAfter.Entries).Count
  } finally {
    $archiveAfter.Dispose()
  }
  $readmeAfter = Read-ZipEntryText -ArchivePath $zipPath -EntryName 'docs/readme.txt'
  $cleanedZipXmp = Read-ZipEntryText -ArchivePath $zipPath -EntryName 'docs/creator.xmp'
  $standaloneAfter = [System.IO.File]::ReadAllText(
    $standaloneXmp,
    [System.Text.Encoding]::UTF8
  )
  Add-XmpTestCheck -Name 'zip-remains-readable' -Passed (
    $entryCountAfter -ge 1
  ) -Evidence "entriesBefore=$entryCountBefore, entriesAfter=$entryCountAfter"
  Add-XmpTestCheck -Name 'zip-entry-inventory-unchanged' -Passed (
    $entryCountAfter -eq $entryCountBefore -and
    (@($entryNamesAfter) -join "`n") -eq (@($entryNamesBefore) -join "`n")
  ) -Evidence "before=$(@($entryNamesBefore) -join ','), after=$(@($entryNamesAfter) -join ',')"
  Add-XmpTestCheck -Name 'zip-unrelated-entry-bytes-unchanged' -Passed (
    $readmeAfter -eq 'keep-me' -and $readmeBefore -eq 'keep-me'
  ) -Evidence "beforeBytes=$($readmeBefore.Length), afterBytes=$($readmeAfter.Length)"
  Add-XmpTestCheck -Name 'zip-xmp-is-sanitized' -Passed (
    $cleanedZipXmp -notmatch '(?i)creatorAtom:uncProjectPath' -and
    $cleanedZipXmp -notmatch '(?i)[A-Za-z]:[\\/]Users[\\/]' -and
    $cleanedZipXmp -notmatch '\\\\[^<"\s]+\\'
  ) -Evidence "chars=$($cleanedZipXmp.Length)"
  Add-XmpTestCheck -Name 'standalone-xmp-is-sanitized' -Passed (
    $standaloneAfter -notmatch '(?i)creatorAtom:uncProjectPath' -and
    $standaloneAfter -notmatch '(?i)[A-Za-z]:[\\/]Users[\\/]' -and
    $standaloneAfter -notmatch '\\\\[^<"\s]+\\'
  ) -Evidence "chars=$($standaloneAfter.Length)"

  $secondCleanup = Invoke-PayloadXmpCleanup -GameRoot $gameRoot
  $hitsAfterSecond = @(Get-PayloadCreatorPathHits -GameRoot $gameRoot)
  Add-XmpTestCheck -Name 'cleanup-is-idempotent' -Passed (
    @($secondCleanup.cleanedFiles).Count -eq 0 -and
    @($secondCleanup.cleanedZipEntries).Count -eq 0 -and
    @($secondCleanup.errors).Count -eq 0 -and
    $hitsAfterSecond.Count -eq 0
  ) -Evidence (
    "files=$(@($secondCleanup.cleanedFiles).Count), zipEntries=$(@($secondCleanup.cleanedZipEntries).Count), errors=$(@($secondCleanup.errors).Count), hits=$($hitsAfterSecond.Count)"
  )

  Write-Host ("XMP ZIP cleanup regression: {0} ({1} checks, {2} failures)" -f `
    $(if ($failures.Count -eq 0) { 'PASS' } else { 'FAIL' }), $checks.Count, $failures.Count)
  $summary = [pscustomobject]@{
    status = $(if ($failures.Count -eq 0) { 'PASS' } else { 'FAIL' })
    generatedAt = (Get-Date).ToUniversalTime().ToString('o')
    checks = $checks.ToArray()
    failures = $failures.ToArray()
    cleanup = [pscustomobject]@{
      scannedXmpFiles = $cleanup.scannedXmpFiles
      scannedZipFiles = $cleanup.scannedZipFiles
      cleanedFiles = @($cleanup.cleanedFiles)
      cleanedZipEntries = @($cleanup.cleanedZipEntries)
      errors = @($cleanup.errors)
      hitsBefore = $hitsBefore.Count
      hitsAfter = $hitsAfter.Count
    }
  }
  $resolvedOutput = [System.IO.Path]::GetFullPath($OutputJson)
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $resolvedOutput) | Out-Null
  [System.IO.File]::WriteAllText(
    $resolvedOutput,
    ($summary | ConvertTo-Json -Depth 8),
    (New-Object System.Text.UTF8Encoding($false))
  )
  Write-Host "Report: $resolvedOutput"
  if ($failures.Count -gt 0) {
    foreach ($failure in $failures) {
      Write-Host " - $failure"
    }
    exit 1
  }
  exit 0
} finally {
  if (Test-Path -LiteralPath $root -PathType Container) {
    $resolvedRoot = [System.IO.Path]::GetFullPath($root)
    $tempPrefix = [System.IO.Path]::GetFullPath($env:TEMP).TrimEnd('\') + '\'
    if ($resolvedRoot.StartsWith($tempPrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
      Remove-Item -LiteralPath $resolvedRoot -Recurse -Force
    }
  }
}
