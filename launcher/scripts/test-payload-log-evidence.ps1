param(
  [string]$OutputJson = (Join-Path $PSScriptRoot '..\test-results\round8-payload-log-evidence-tests.json')
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'payload-log-evidence.ps1')

$root = Join-Path $env:TEMP ("chuya-payload-log-evidence-" + [guid]::NewGuid().ToString('N'))
$failures = New-Object 'System.Collections.Generic.List[string]'
$scenarios = New-Object 'System.Collections.Generic.List[object]'
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

function Add-Scenario {
  param(
    [Parameter(Mandatory = $true)][string]$Name,
    [Parameter(Mandatory = $true)][bool]$Passed,
    [Parameter(Mandatory = $true)]$Evidence
  )
  $scenarios.Add([pscustomobject]@{
    name = $Name
    passed = $Passed
    evidence = $Evidence
  })
  if (-not $Passed) {
    $failures.Add("$Name failed: $Evidence")
  }
}

try {
  New-Item -ItemType Directory -Force -Path $root | Out-Null
  $logDirectory = Join-Path $root 'logs'
  New-Item -ItemType Directory -Force -Path $logDirectory | Out-Null
  $logPath = Join-Path $logDirectory 'launcher.log'
  $prefix = @(
    '[2026-12-03T02:00:00.000Z] [bootstrap] Copying bundled game payload to C:\old'
    '[2026-12-03T02:00:10.000Z] [bootstrap] Payload ready: repaired=false copied=3 skipped=1 protected=0'
  ) -join "`r`n"
  [System.IO.File]::WriteAllText($logPath, "$prefix`r`n", $utf8NoBom)

  $snapshot = Get-LauncherLogSnapshot -UserData $root
  $initialLength = [long]$snapshot.offset
  $prefixRead = Read-LauncherLogAppend -LogPath $snapshot.path -Offset 0
  $snapshotOk = (
    $snapshot.path -eq $logPath -and
    $snapshot.offset -eq $initialLength -and
    $initialLength -gt 0 -and
    $prefixRead -match 'copied=3'
  )
  Add-Scenario -Name 'snapshot-and-full-read' -Passed $snapshotOk -Evidence (
    "path=$($snapshot.path), offset=$($snapshot.offset), prefixHasCopied=$($prefixRead -match 'copied=3')"
  )

  $append = @(
    '[2026-12-03T02:10:00.000Z] [bootstrap] Copying bundled game payload to C:\new'
    '[2026-12-03T02:10:49.000Z] [bootstrap] Payload ready: repaired=false copied=0 skipped=14476 protected=10199'
    ''
  ) -join "`r`n"
  [System.IO.File]::AppendAllText($logPath, $append, $utf8NoBom)

  $newText = Read-LauncherLogAppend -LogPath $snapshot.path -Offset $snapshot.offset
  $newOnlyOk = (
    $newText -match 'C:\\new' -and
    $newText -notmatch 'C:\\old' -and
    $newText -notmatch 'copied=3'
  )
  Add-Scenario -Name 'offset-read-new-lines-only' -Passed $newOnlyOk -Evidence (
    "chars=$($newText.Length), hasNew=$($newText -match 'C:\\new'), hasOld=$($newText -match 'C:\\old')"
  )

  $ready = Get-PayloadReadyLine -LogText $newText
  $parseOk = (
    $null -ne $ready -and
    $ready.parsed -eq $true -and
    $ready.repaired -eq 'false' -and
    $ready.copied -eq 0 -and
    $ready.skipped -eq 14476 -and
    $ready.protected -eq 10199 -and
    $null -ne $ready.timestampUtc -and
    $ready.timestampUtc.Year -eq 2026
  )
  Add-Scenario -Name 'parse-fast-path-ready-line' -Passed $parseOk -Evidence (
    "raw=$($ready.raw), repaired=$($ready.repaired), copied=$($ready.copied), timestamp=$($ready.timestampUtc)"
  )

  $afterScreenshot = Test-PayloadReadyBeforeScreenshot `
    -PayloadReady $ready `
    -ScreenshotWrittenUtc ([datetime]'2026-12-03T02:11:00Z')
  $beforeScreenshot = Test-PayloadReadyBeforeScreenshot `
    -PayloadReady $ready `
    -ScreenshotWrittenUtc ([datetime]'2026-12-03T02:10:00Z')
  $missingScreenshot = Test-PayloadReadyBeforeScreenshot `
    -PayloadReady $ready `
    -ScreenshotWrittenUtc $null
  $comparisonOk = (
    $afterScreenshot -eq $true -and
    $beforeScreenshot -eq $false -and
    $missingScreenshot -eq $false
  )
  Add-Scenario -Name 'datetime-and-datetimeoffset-comparison' -Passed $comparisonOk -Evidence (
    "after=$afterScreenshot, before=$beforeScreenshot, missing=$missingScreenshot, readyUtc=$($ready.timestampUtc.ToString('o'))"
  )

  $latestText = @(
    '[2026-12-03T02:20:00.000Z] [bootstrap] Payload ready: repaired=true copied=2 skipped=14474 protected=10199'
    '[2026-12-03T02:30:00.000Z] [bootstrap] Payload ready: repaired=false copied=0 skipped=14476 protected=10199'
  ) -join "`n"
  $latest = Get-PayloadReadyLine -LogText $latestText
  $latestOk = (
    $null -ne $latest -and
    $latest.copied -eq 0 -and
    $latest.repaired -eq 'false'
  )
  Add-Scenario -Name 'latest-line-wins' -Passed $latestOk -Evidence (
    "raw=$($latest.raw), repaired=$($latest.repaired), copied=$($latest.copied)"
  )

  $malformed = Get-PayloadReadyLine -LogText '[2026-12-03T02:40:00.000Z] [bootstrap] Payload ready: repaired=unknown copied=x'
  $malformedOk = $null -ne $malformed -and $malformed.parsed -eq $false -and $malformed.copied -eq $null
  Add-Scenario -Name 'malformed-line-not-accepted' -Passed $malformedOk -Evidence (
    "parsed=$($malformed.parsed), raw=$($malformed.raw)"
  )

  $noReady = Get-PayloadReadyLine -LogText '[2026-12-03T02:50:00.000Z] [bootstrap] Copying bundled game payload'
  $noReadyOk = $null -eq $noReady
  Add-Scenario -Name 'missing-ready-line-is-null' -Passed $noReadyOk -Evidence "isNull=$($null -eq $noReady)"

  $failureText = '[2026-12-03T03:00:00.000Z] [bootstrap] Game payload injection failed: disk full'
  $failureOk = Test-PayloadLogInjectionFailure -LogText $failureText
  $noFailureOk = -not (Test-PayloadLogInjectionFailure -LogText $newText)
  Add-Scenario -Name 'detect-injection-failure' -Passed ($failureOk -and $noFailureOk) -Evidence (
    "failureDetected=$failureOk, cleanTextDetected=$noFailureOk"
  )

  $missingRead = Read-LauncherLogAppend -LogPath (Join-Path $root 'missing.log') -Offset 0
  $truncatedRead = Read-LauncherLogAppend -LogPath $logPath -Offset ([long]::MaxValue)
  $edgeOk = (
    $missingRead -eq '' -and
    $truncatedRead -match 'Payload ready: repaired=false copied=0'
  )
  Add-Scenario -Name 'missing-and-truncated-safe' -Passed $edgeOk -Evidence (
    "missingChars=$($missingRead.Length), truncatedHasReady=$($truncatedRead -match 'Payload ready')"
  )

  Write-Host '=== Payload log evidence helper regression ==='
  foreach ($scenario in $scenarios) {
    $state = if ($scenario.passed) { 'PASS' } else { 'FAIL' }
    Write-Host ("[{0}] {1}: {2}" -f $state, $scenario.name, $scenario.evidence)
  }
  Write-Host ("Payload log evidence regression: {0} ({1} failures)" -f (
    $(if ($failures.Count -eq 0) { 'PASS' } else { 'FAIL' })
  ), $failures.Count)

  $summary = [pscustomobject]@{
    status = $(if ($failures.Count -eq 0) { 'PASS' } else { 'FAIL' })
    generatedAt = (Get-Date).ToUniversalTime().ToString('o')
    scenarios = $scenarios.ToArray()
    failures = $failures.ToArray()
  }
  $resolvedOutput = [System.IO.Path]::GetFullPath($OutputJson)
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $resolvedOutput) | Out-Null
  [System.IO.File]::WriteAllText(
    $resolvedOutput,
    ($summary | ConvertTo-Json -Depth 8),
    $utf8NoBom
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
