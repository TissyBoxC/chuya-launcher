function Add-InstallerEvidenceCheck {
  param(
    [Parameter(Mandatory = $true)]$Checks,
    [Parameter(Mandatory = $true)][string]$Name,
    [Parameter(Mandatory = $true)][bool]$Passed,
    [Parameter(Mandatory = $true)][string]$Evidence
  )
  $status = if ($Passed) { 'PASS' } else { 'FAIL' }
  $Checks.Add([pscustomobject]@{
    name = $Name
    status = $status
    passed = $Passed
    evidence = $Evidence
  })
}

function Get-InstallerEvidence {
  param([Parameter(Mandatory = $true)][string]$InstallerPath)

  $InstallerPath = [System.IO.Path]::GetFullPath($InstallerPath)
  $checks = New-Object 'System.Collections.Generic.List[object]'
  $installerExists = Test-Path -LiteralPath $InstallerPath -PathType Leaf
  $installerItem = if ($installerExists) {
    Get-Item -LiteralPath $InstallerPath
  } else {
    $null
  }
  $installerName = if ($null -ne $installerItem) {
    $installerItem.Name
  } else {
    [System.IO.Path]::GetFileName($InstallerPath)
  }
  $installerHash = if ($installerExists) {
    (Get-FileHash -LiteralPath $InstallerPath -Algorithm SHA256).Hash
  } else {
    ''
  }
  Add-InstallerEvidenceCheck -Checks $checks -Name 'installer-present' -Passed $installerExists -Evidence (
    "$InstallerPath (exists=$installerExists)"
  )
  Add-InstallerEvidenceCheck -Checks $checks -Name 'installer-sha256' -Passed (
    $installerHash.Length -eq 64
  ) -Evidence $installerHash

  $releaseReportPath = Join-Path (Split-Path -Parent $InstallerPath) 'release-report.json'
  $releaseReportExists = Test-Path -LiteralPath $releaseReportPath -PathType Leaf
  $reportData = $null
  Add-InstallerEvidenceCheck -Checks $checks -Name 'release-report-present' -Passed $releaseReportExists -Evidence $releaseReportPath
  if ($releaseReportExists) {
    try {
      $reportText = [System.IO.File]::ReadAllText($releaseReportPath, [System.Text.Encoding]::UTF8)
      $reportData = $reportText | ConvertFrom-Json
      Add-InstallerEvidenceCheck -Checks $checks -Name 'release-report-json' -Passed $true -Evidence $releaseReportPath
    } catch {
      Add-InstallerEvidenceCheck -Checks $checks -Name 'release-report-json' -Passed $false -Evidence (
        "invalid JSON: $($_.Exception.Message)"
      )
    }
  } else {
    Add-InstallerEvidenceCheck -Checks $checks -Name 'release-report-json' -Passed $false -Evidence 'report missing'
  }
  Add-InstallerEvidenceCheck -Checks $checks -Name 'release-report-status-pass' -Passed (
    $null -ne $reportData -and [string]$reportData.status -eq 'PASS'
  ) -Evidence $(if ($null -eq $reportData) { 'release report unavailable' } else { "status=$($reportData.status)" })

  $reportInstallerHash = if ($null -ne $reportData -and $null -ne $reportData.installer) {
    ([string]$reportData.installer.sha256).ToUpperInvariant()
  } else {
    ''
  }
  $reportInstallerBytes = if ($null -ne $reportData -and $null -ne $reportData.installer) {
    [long]$reportData.installer.bytes
  } else {
    -1L
  }
  Add-InstallerEvidenceCheck -Checks $checks -Name 'installer-sha256-matches-release-report' -Passed (
    $reportInstallerHash.Length -eq 64 -and $reportInstallerHash -eq $installerHash.ToUpperInvariant()
  ) -Evidence "actual=$installerHash report=$reportInstallerHash"
  Add-InstallerEvidenceCheck -Checks $checks -Name 'installer-size-matches-release-report' -Passed (
    $null -ne $installerItem -and $reportInstallerBytes -eq [long]$installerItem.Length
  ) -Evidence (
    "actual=$(if ($null -ne $installerItem) { $installerItem.Length } else { 'missing' }) report=$reportInstallerBytes"
  )

  $sha256SumsPath = Join-Path (Split-Path -Parent $InstallerPath) 'SHA256SUMS.txt'
  $sha256Sums = @{}
  $sha256SumsExists = Test-Path -LiteralPath $sha256SumsPath -PathType Leaf
  if ($sha256SumsExists) {
    try {
      $sha256SumsText = [System.IO.File]::ReadAllText($sha256SumsPath, [System.Text.Encoding]::UTF8)
      foreach ($sumLine in ($sha256SumsText -split "\r?\n")) {
        if ($sumLine -match '^([0-9A-Fa-f]{64})\s+\*?(.+?)\s*$') {
          $sha256Sums[$Matches[2]] = $Matches[1].ToUpperInvariant()
        }
      }
    } catch {
      $sha256SumsExists = $false
    }
  }
  Add-InstallerEvidenceCheck -Checks $checks -Name 'installer-sha256-matches-sha256sums' -Passed (
    $sha256SumsExists -and
    $sha256Sums.ContainsKey($installerName) -and
    $sha256Sums[$installerName] -eq $installerHash.ToUpperInvariant()
  ) -Evidence (
    "sums=$sha256SumsPath entries=$($sha256Sums.Count) installer=$installerName expected=$($sha256Sums[$installerName]) actual=$installerHash"
  )

  $blockmapPath = $InstallerPath + '.blockmap'
  $blockmapItem = if (Test-Path -LiteralPath $blockmapPath -PathType Leaf) {
    Get-Item -LiteralPath $blockmapPath
  } else {
    $null
  }
  $blockmapHash = if ($null -ne $blockmapItem) {
    (Get-FileHash -LiteralPath $blockmapItem.FullName -Algorithm SHA256).Hash
  } else {
    ''
  }
  $reportBlockmap = if ($null -ne $reportData -and $null -ne $reportData.artifacts) {
    @($reportData.artifacts) |
      Where-Object { [string]$_.name -eq "$installerName.blockmap" } |
      Select-Object -First 1
  } else {
    $null
  }
  Add-InstallerEvidenceCheck -Checks $checks -Name 'blockmap-present' -Passed ($null -ne $blockmapItem) -Evidence $blockmapPath
  Add-InstallerEvidenceCheck -Checks $checks -Name 'blockmap-matches-release-report' -Passed (
    $null -ne $blockmapItem -and
    $null -ne $reportBlockmap -and
    ([string]$reportBlockmap.sha256).ToUpperInvariant() -eq $blockmapHash.ToUpperInvariant() -and
    [long]$reportBlockmap.bytes -eq [long]$blockmapItem.Length
  ) -Evidence (
    "actualHash=$blockmapHash actualBytes=$(if ($null -ne $blockmapItem) { $blockmapItem.Length } else { 'missing' }) reportHash=$(if ($null -ne $reportBlockmap) { $reportBlockmap.sha256 } else { 'missing' })"
  )
  Add-InstallerEvidenceCheck -Checks $checks -Name 'blockmap-sha256-matches-sha256sums' -Passed (
    $null -ne $blockmapItem -and
    $sha256SumsExists -and
    $sha256Sums.ContainsKey($blockmapItem.Name) -and
    $sha256Sums[$blockmapItem.Name] -eq $blockmapHash.ToUpperInvariant()
  ) -Evidence "blockmap=$installerName.blockmap expected=$($sha256Sums["$installerName.blockmap"]) actual=$blockmapHash"

  $failed = @($checks | Where-Object { -not $_.passed })
  return [pscustomobject]@{
    status = $(if ($failed.Count -eq 0) { 'PASS' } else { 'FAIL' })
    installerPath = $InstallerPath
    installer = [pscustomobject]@{
      exists = $installerExists
      bytes = $(if ($null -ne $installerItem) { [long]$installerItem.Length } else { 0L })
      sha256 = $installerHash
    }
    releaseReportPath = $releaseReportPath
    releaseReportExists = $releaseReportExists
    report = $reportData
    checks = $checks.ToArray()
    failures = @($failed | ForEach-Object { "$($_.name): $($_.evidence)" })
  }
}

