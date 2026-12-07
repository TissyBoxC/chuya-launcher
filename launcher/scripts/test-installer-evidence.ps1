param(
  [string]$OutputJson = (Join-Path $PSScriptRoot '..\test-results\round6-installer-evidence-tests.json')
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'installer-evidence.ps1')

$root = Join-Path $env:TEMP ("chuya-installer-evidence-" + [guid]::NewGuid().ToString('N'))
$failures = New-Object 'System.Collections.Generic.List[string]'
$scenarios = New-Object 'System.Collections.Generic.List[object]'

function Assert-Scenario {
  param(
    [string]$Name,
    [string]$ExpectedStatus,
    [string[]]$ExpectedFailedChecks,
    [string[]]$ExpectedPassedChecks,
    $Evidence
  )
  $failedNames = @($Evidence.checks | Where-Object { -not $_.passed } | ForEach-Object { $_.name })
  $passedNames = @($Evidence.checks | Where-Object { $_.passed } | ForEach-Object { $_.name })
  $scenarioOk = $Evidence.status -eq $ExpectedStatus
  foreach ($expectedFailure in $ExpectedFailedChecks) {
    if ($failedNames -notcontains $expectedFailure) {
      $scenarioOk = $false
      $failures.Add("$Name missing expected failure: $expectedFailure")
    }
  }
  foreach ($expectedPass in $ExpectedPassedChecks) {
    if ($passedNames -notcontains $expectedPass) {
      $scenarioOk = $false
      $failures.Add("$Name missing expected pass: $expectedPass")
    }
  }
  if (-not $scenarioOk) {
    $failures.Add("$Name status=$($Evidence.status) expected=$ExpectedStatus")
  }
  $scenarios.Add([pscustomobject]@{
    name = $Name
    expectedStatus = $ExpectedStatus
    actualStatus = $Evidence.status
    passed = $scenarioOk
    failedChecks = $failedNames
    checks = $Evidence.checks
  })
}

function Write-Fixture {
  param(
    [string]$InstallerPath,
    [string]$BlockmapPath,
    [string]$ReportPath,
    [string]$SumsPath,
    [string]$Status = 'PASS'
  )
  $installerItem = Get-Item -LiteralPath $InstallerPath
  $blockmapItem = Get-Item -LiteralPath $BlockmapPath
  $installerHash = (Get-FileHash -LiteralPath $InstallerPath -Algorithm SHA256).Hash.ToUpperInvariant()
  $blockmapHash = (Get-FileHash -LiteralPath $BlockmapPath -Algorithm SHA256).Hash.ToUpperInvariant()
  $report = [ordered]@{
    status = $Status
    installer = [ordered]@{
      path = $InstallerPath
      bytes = [long]$installerItem.Length
      sha256 = $installerHash
    }
    artifacts = @(
      [ordered]@{
        name = $installerItem.Name
        bytes = [long]$installerItem.Length
        sha256 = $installerHash
        kind = 'installer'
      },
      [ordered]@{
        name = $blockmapItem.Name
        bytes = [long]$blockmapItem.Length
        sha256 = $blockmapHash
        kind = 'blockmap'
      }
    )
  }
  [System.IO.File]::WriteAllText(
    $ReportPath,
    ($report | ConvertTo-Json -Depth 5),
    (New-Object System.Text.UTF8Encoding($false))
  )
  $sums = @(
    "$installerHash *$($installerItem.Name)",
    "$blockmapHash *$($blockmapItem.Name)"
  ) -join "`r`n"
  [System.IO.File]::WriteAllText(
    $SumsPath,
    $sums,
    (New-Object System.Text.UTF8Encoding($false))
  )
}

try {
  New-Item -ItemType Directory -Force -Path $root | Out-Null
  $installerPath = Join-Path $root 'ChuyaLauncher-Setup-1.0.0.exe'
  $blockmapPath = "$installerPath.blockmap"
  $reportPath = Join-Path $root 'release-report.json'
  $sumsPath = Join-Path $root 'SHA256SUMS.txt'
  [System.IO.File]::WriteAllBytes($installerPath, [byte[]](0..63))
  [System.IO.File]::WriteAllBytes($blockmapPath, [byte[]](64..95))
  Write-Fixture -InstallerPath $installerPath -BlockmapPath $blockmapPath -ReportPath $reportPath -SumsPath $sumsPath

  $good = Get-InstallerEvidence -InstallerPath $installerPath
  Assert-Scenario -Name 'matching-release-evidence' -ExpectedStatus 'PASS' `
    -ExpectedFailedChecks @() `
    -ExpectedPassedChecks @(
      'installer-present',
      'installer-sha256',
      'release-report-present',
      'release-report-json',
      'release-report-status-pass',
      'installer-sha256-matches-release-report',
      'installer-size-matches-release-report',
      'installer-sha256-matches-sha256sums',
      'blockmap-present',
      'blockmap-matches-release-report',
      'blockmap-sha256-matches-sha256sums'
    ) `
    -Evidence $good

  [System.IO.File]::AppendAllText($installerPath, 'tampered')
  $tampered = Get-InstallerEvidence -InstallerPath $installerPath
  Assert-Scenario -Name 'tampered-installer' -ExpectedStatus 'FAIL' `
    -ExpectedFailedChecks @(
      'installer-sha256-matches-release-report',
      'installer-size-matches-release-report',
      'installer-sha256-matches-sha256sums'
    ) `
    -ExpectedPassedChecks @('installer-sha256') `
    -Evidence $tampered

  [System.IO.File]::WriteAllBytes($installerPath, [byte[]](0..63))
  Write-Fixture -InstallerPath $installerPath -BlockmapPath $blockmapPath -ReportPath $reportPath -SumsPath $sumsPath
  $reportText = [System.IO.File]::ReadAllText($reportPath, [System.Text.Encoding]::UTF8)
  $reportObject = $reportText | ConvertFrom-Json
  $reportObject.status = 'FAIL'
  [System.IO.File]::WriteAllText(
    $reportPath,
    ($reportObject | ConvertTo-Json -Depth 5),
    (New-Object System.Text.UTF8Encoding($false))
  )
  $failedStatus = Get-InstallerEvidence -InstallerPath $installerPath
  Assert-Scenario -Name 'release-report-status-fail' -ExpectedStatus 'FAIL' `
    -ExpectedFailedChecks @('release-report-status-pass') `
    -ExpectedPassedChecks @('installer-sha256-matches-release-report') `
    -Evidence $failedStatus

  Write-Fixture -InstallerPath $installerPath -BlockmapPath $blockmapPath -ReportPath $reportPath -SumsPath $sumsPath
  Remove-Item -LiteralPath $blockmapPath -Force
  $missingBlockmap = Get-InstallerEvidence -InstallerPath $installerPath
  Assert-Scenario -Name 'missing-blockmap' -ExpectedStatus 'FAIL' `
    -ExpectedFailedChecks @('blockmap-present', 'blockmap-matches-release-report', 'blockmap-sha256-matches-sha256sums') `
    -ExpectedPassedChecks @('installer-sha256-matches-release-report') `
    -Evidence $missingBlockmap

  Write-Host '=== Installer evidence chain regression ==='
  foreach ($scenario in $scenarios) {
    $state = if ($scenario.passed) { 'PASS' } else { 'FAIL' }
    Write-Host ("[{0}] {1}: expected={2} actual={3} failed={4}" -f `
      $state, $scenario.name, $scenario.expectedStatus, $scenario.actualStatus, ($scenario.failedChecks -join ','))
  }
  Write-Host ("Installer evidence regression: {0} ({1} failures)" -f `
    $(if ($failures.Count -eq 0) { 'PASS' } else { 'FAIL' }), $failures.Count)

  $summary = [pscustomobject]@{
    status = $(if ($failures.Count -eq 0) { 'PASS' } else { 'FAIL' })
    scenarios = $scenarios.ToArray()
    failures = $failures.ToArray()
    generatedAt = (Get-Date).ToUniversalTime().ToString('o')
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

