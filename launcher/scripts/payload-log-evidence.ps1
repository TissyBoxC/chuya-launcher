function Get-LauncherLogSnapshot {
  param(
    [Parameter(Mandatory = $true)][string]$UserData
  )

  $logPath = Join-Path $UserData 'logs\launcher.log'
  $offset = 0L
  if (Test-Path -LiteralPath $logPath -PathType Leaf) {
    $offset = [long](Get-Item -LiteralPath $logPath).Length
  }
  return [pscustomobject]@{
    path = $logPath
    offset = $offset
  }
}

function Read-LauncherLogAppend {
  param(
    [Parameter(Mandatory = $true)][string]$LogPath,
    [Parameter(Mandatory = $true)][long]$Offset
  )

  if (-not (Test-Path -LiteralPath $LogPath -PathType Leaf)) {
    return ''
  }

  $stream = [System.IO.File]::Open(
    $LogPath,
    [System.IO.FileMode]::Open,
    [System.IO.FileAccess]::Read,
    [System.IO.FileShare]::ReadWrite
  )
  try {
    if ($Offset -lt 0 -or $Offset -gt $stream.Length) {
      $Offset = 0L
    }
    $null = $stream.Seek($Offset, [System.IO.SeekOrigin]::Begin)
    $reader = New-Object System.IO.StreamReader(
      $stream,
      (New-Object System.Text.UTF8Encoding($false)),
      $true
    )
    try {
      return $reader.ReadToEnd()
    } finally {
      $reader.Dispose()
    }
  } finally {
    $stream.Dispose()
  }
}

function Get-PayloadReadyLine {
  param(
    [Parameter(Mandatory = $false)][string]$LogText
  )

  if ([string]::IsNullOrEmpty($LogText)) {
    return $null
  }

  $matches = @(
    ($LogText -split "\r?\n") |
      Where-Object { $_ -match '\[bootstrap\] Payload ready: ' }
  )
  if ($matches.Count -eq 0) {
    return $null
  }

  $raw = [string]$matches[$matches.Count - 1]
  $pattern = 'Payload ready: repaired=(?<repaired>true|false) copied=(?<copied>\d+) skipped=(?<skipped>\d+) protected=(?<protected>\d+)'
  $match = [regex]::Match($raw, $pattern)
  if (-not $match.Success) {
    return [pscustomobject]@{
      parsed = $false
      raw = $raw
      timestampUtc = $null
      repaired = $null
      copied = $null
      skipped = $null
      protected = $null
    }
  }

  $timestampUtc = $null
  $timestampMatch = [regex]::Match($raw, '^\[(?<timestamp>[^\]]+)\]')
  if ($timestampMatch.Success) {
    $parsedTimestamp = [System.DateTimeOffset]::MinValue
    if (
      [System.DateTimeOffset]::TryParse(
        $timestampMatch.Groups['timestamp'].Value,
        [System.Globalization.CultureInfo]::InvariantCulture,
        [System.Globalization.DateTimeStyles]::AssumeUniversal,
        [ref]$parsedTimestamp
      )
    ) {
      $timestampUtc = $parsedTimestamp.ToUniversalTime()
    }
  }

  return [pscustomobject]@{
    parsed = $true
    raw = $raw
    timestampUtc = $timestampUtc
    repaired = [string]$match.Groups['repaired'].Value
    copied = [int]$match.Groups['copied'].Value
    skipped = [int]$match.Groups['skipped'].Value
    protected = [int]$match.Groups['protected'].Value
  }
}

function Test-PayloadLogInjectionFailure {
  param(
    [Parameter(Mandatory = $false)][string]$LogText
  )

  if ([string]::IsNullOrEmpty($LogText)) {
    return $false
  }
  return $LogText -match '\[bootstrap\] Game payload injection failed:'
}

function Test-PayloadReadyBeforeScreenshot {
  param(
    [Parameter(Mandatory = $false)]$PayloadReady,
    [Parameter(Mandatory = $false)]$ScreenshotWrittenUtc
  )

  if (
    $null -eq $PayloadReady -or
    $PayloadReady.parsed -ne $true -or
    $null -eq $PayloadReady.timestampUtc -or
    $null -eq $ScreenshotWrittenUtc
  ) {
    return $false
  }

  $screenshotUtc = ([datetime]$ScreenshotWrittenUtc).ToUniversalTime()
  return $screenshotUtc -gt $PayloadReady.timestampUtc.UtcDateTime
}
