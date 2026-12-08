param(
  [string]$FixturePath = (Join-Path $PSScriptRoot '..\tests\host-policy-cases.json'),
  [string]$OutputJson = ''
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'host-policy.ps1')

$FixturePath = [System.IO.Path]::GetFullPath($FixturePath)
if (-not (Test-Path -LiteralPath $FixturePath -PathType Leaf)) {
  throw "Host policy fixture is missing: $FixturePath"
}

$fixtureText = [System.IO.File]::ReadAllText($FixturePath, [System.Text.Encoding]::UTF8)
$parsedFixture = $fixtureText | ConvertFrom-Json
$cases = @($parsedFixture)
if ($cases.Count -eq 1 -and $cases[0] -is [System.Array]) {
  # Windows PowerShell 5.1 returns a top-level JSON array as one object.
  $cases = @($cases[0])
}
if ($cases.Count -lt 1) {
  throw "Host policy fixture is empty: $FixturePath"
}

$failures = New-Object 'System.Collections.Generic.List[string]'
$counts = @{
  loopback = 0
  unspecified = 0
  other = 0
}
foreach ($case in $cases) {
  $hostName = [string]$case.host
  $expected = [string]$case.expect
  $actual = Get-HostPolicyClassification -HostName $hostName
  if ($counts.ContainsKey($actual)) {
    $counts[$actual] += 1
  }
  $state = if ($actual -eq $expected) { 'PASS' } else { 'FAIL' }
  Write-Host ("[{0}] host={1} expected={2} actual={3} note={4}" -f $state, $hostName, $expected, $actual, [string]$case.note)
  if ($actual -ne $expected) {
    $failures.Add("host=$hostName expected=$expected actual=$actual")
  }
}

$psVersion = $PSVersionTable.PSVersion.ToString()
$edition = [string]$PSVersionTable.PSEdition
Write-Host ''
Write-Host ("PowerShell: {0} ({1})" -f $psVersion, $edition)
Write-Host ("Host policy cases: {0} (loopback={1}, unspecified={2}, other={3})" -f $cases.Count, $counts.loopback, $counts.unspecified, $counts.other)
Write-Host ("Host policy result: {0} ({1} failures)" -f $(if ($failures.Count -eq 0) { 'PASS' } else { 'FAIL' }), $failures.Count)

if ($OutputJson) {
  $resolved = [System.IO.Path]::GetFullPath($OutputJson)
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $resolved) | Out-Null
  $summary = [pscustomobject]@{
    status = $(if ($failures.Count -eq 0) { 'PASS' } else { 'FAIL' })
    powershellVersion = $psVersion
    powershellEdition = $edition
    cases = $cases.Count
    counts = [pscustomobject]$counts
    failures = @($failures)
    fixture = $FixturePath
    generatedAt = (Get-Date).ToUniversalTime().ToString('o')
  }
  [System.IO.File]::WriteAllText(
    $resolved,
    ($summary | ConvertTo-Json -Depth 4),
    (New-Object System.Text.UTF8Encoding($false))
  )
  Write-Host "Report: $resolved"
}

if ($failures.Count -gt 0) {
  exit 1
}
exit 0

