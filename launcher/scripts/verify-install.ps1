param(
  [string]$InstallerPath = (Join-Path $PSScriptRoot '..\release\ChuyaLauncher-Setup-1.0.0.exe'),
  [string]$TestRoot = (Join-Path $env:TEMP 'chuya-install-verify'),
  [string]$ReportPath = '',
  [string]$ExpectedBackendUrl = '',
  [int]$CopyTimeoutSeconds = 900,
  [int]$LaunchTimeoutSeconds = 900,
  [int]$LoginSurfaceTimeoutSeconds = 420,
  [int]$SecondRunCaptureDelaySeconds = 180,
  [switch]$SkipUninstall
)

$ErrorActionPreference = 'Stop'
if ($PSVersionTable.PSEdition -eq 'Desktop') {
  $userModules = Join-Path $HOME 'Documents\WindowsPowerShell\Modules'
  $machineModules = Join-Path $env:ProgramFiles 'WindowsPowerShell\Modules'
  $systemModules = Join-Path $env:SystemRoot 'system32\WindowsPowerShell\v1.0\Modules'
  $env:PSModulePath = "$userModules;$machineModules;$systemModules"
}
$LauncherRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$InstallerPath = [System.IO.Path]::GetFullPath($InstallerPath)
$TestRoot = [System.IO.Path]::GetFullPath($TestRoot)
$InstallDir = Join-Path $TestRoot 'app'
$UserData = Join-Path $TestRoot 'user-data'
$EvidenceDir = Join-Path $LauncherRoot '.packaging\install-verify-evidence'
$ExpectedPayloadBytes = 0L
$ExpectedPayloadFiles = 0
$ExpectedGuardSha256 = ''
$script:Failures = New-Object 'System.Collections.Generic.List[string]'
$script:Checks = New-Object 'System.Collections.Generic.List[object]'
$script:Evidence = New-Object 'System.Collections.Generic.List[object]'
. (Join-Path $PSScriptRoot 'host-policy.ps1')
. (Join-Path $PSScriptRoot 'installer-evidence.ps1')
. (Join-Path $PSScriptRoot 'payload-log-evidence.ps1')

function Write-Check {
  param(
    [Parameter(Mandatory = $true)][string]$Name,
    [Parameter(Mandatory = $true)][bool]$Passed,
    [Parameter(Mandatory = $true)][string]$Evidence
  )
  $status = if ($Passed) { 'PASS' } else { 'FAIL' }
  Write-Host ("[{0}] {1}: {2}" -f $status, $Name, $Evidence)
  $script:Checks.Add([pscustomobject]@{ name = $Name; status = $status; evidence = $Evidence })
  if (-not $Passed) {
    $script:Failures.Add("$Name`: $Evidence")
  }
}

function Assert-Path {
  param([string]$Name, [string]$Path, [switch]$Directory)
  if ($Directory) {
    $exists = Test-Path -LiteralPath $Path -PathType Container
  } else {
    $exists = Test-Path -LiteralPath $Path -PathType Leaf
  }
  $size = if (-not $Directory -and $exists) { (Get-Item -LiteralPath $Path).Length } else { 0 }
  Write-Check -Name $Name -Passed $exists -Evidence "$Path ($size bytes)"
  return $exists
}

function Remove-ManagedTree {
  param([string]$Path)
  $resolved = [System.IO.Path]::GetFullPath($Path)
  $prefix = $TestRoot.TrimEnd('\') + '\'
  if (-not $resolved.StartsWith($prefix, [System.StringComparison]::OrdinalIgnoreCase)) {
    throw "Refusing to modify path outside test root ${TestRoot}: $resolved"
  }
  if (Test-Path -LiteralPath $resolved) {
    Remove-Item -LiteralPath $resolved -Recurse -Force
  }
}

function Get-TreeFingerprint {
  param([string]$Path)
  if (-not (Test-Path -LiteralPath $Path -PathType Container)) {
    return $null
  }
  $files = @(Get-ChildItem -LiteralPath $Path -Recurse -File)
  $sum = ($files | Measure-Object -Property Length -Sum).Sum
  return [pscustomobject]@{
    files = $files.Count
    bytes = [long]$sum
  }
}

function Test-PngFile {
  param([string]$Path)
  if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) {
    return $false
  }
  $stream = [System.IO.File]::OpenRead($Path)
  try {
    if ($stream.Length -lt 8) {
      return $false
    }
    $buffer = New-Object byte[] 8
    $read = $stream.Read($buffer, 0, 8)
    if ($read -ne 8) {
      return $false
    }
    $magic = [byte[]](0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A)
    for ($i = 0; $i -lt 8; $i++) {
      if ($buffer[$i] -ne $magic[$i]) {
        return $false
      }
    }
    return $true
  } finally {
    $stream.Dispose()
  }
}

function Invoke-WaitProcess {
  param(
    [Parameter(Mandatory = $true)][string]$FilePath,
    [Parameter(Mandatory = $true)][string[]]$Arguments,
    [Parameter(Mandatory = $true)][int]$TimeoutSeconds
  )
  $process = Start-Process -FilePath $FilePath -ArgumentList $Arguments -PassThru -WindowStyle Hidden
  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  while (-not $process.HasExited -and (Get-Date) -lt $deadline) {
    Start-Sleep -Milliseconds 500
    $process.Refresh()
  }
  if (-not $process.HasExited) {
    try { $process.Kill() } catch {}
    return [pscustomobject]@{ timedOut = $true; exitCode = $null }
  }
  $exitCode = $null
  try { $exitCode = $process.ExitCode } catch {}
  return [pscustomobject]@{ timedOut = $false; exitCode = $exitCode }
}

function Invoke-InstalledApp {
  param(
    [string]$Label,
    [int]$CaptureDelaySeconds,
    [switch]$CheckLoginSurface,
    [int]$RemoteDebuggingPort = 0
  )
  $exe = Join-Path $InstallDir 'ChuyaLauncher.exe'
  if (-not (Test-Path -LiteralPath $exe -PathType Leaf)) {
    throw "Installed executable is missing: $exe"
  }
  $capture = Join-Path $EvidenceDir "$Label.png"
  $loginSurfaceJsonPath = Join-Path $EvidenceDir "$Label-login-surface.json"
  $loginSurfaceScreenshotPath = Join-Path $EvidenceDir "$Label-login-surface.png"
  foreach ($stalePath in @(
    $capture,
    $loginSurfaceJsonPath,
    "$loginSurfaceJsonPath.body.txt",
    $loginSurfaceScreenshotPath
  )) {
    if (Test-Path -LiteralPath $stalePath -PathType Leaf) {
      Remove-Item -LiteralPath $stalePath -Force
    }
  }
  $logSnapshot = Get-LauncherLogSnapshot -UserData $UserData
  $previousCapturePath = $env:CHUYA_CAPTURE_PATH
  $previousCaptureDelay = $env:CHUYA_CAPTURE_DELAY
  try {
    $env:CHUYA_CAPTURE_PATH = $capture
    $env:CHUYA_CAPTURE_DELAY = [string]($CaptureDelaySeconds * 1000)
    $launchArguments = @("--user-data-dir=$UserData")
    if ($CheckLoginSurface) {
      if ($RemoteDebuggingPort -le 0) {
        throw 'A positive RemoteDebuggingPort is required when CheckLoginSurface is set.'
      }
      $launchArguments += "--remote-debugging-port=$RemoteDebuggingPort"
    }
    $startedUtc = (Get-Date).ToUniversalTime()
    $process = Start-Process -FilePath $exe -ArgumentList $launchArguments -PassThru
    $loginSurface = $null
    if ($CheckLoginSurface) {
      $checkScript = Join-Path $PSScriptRoot 'check-login-surface.mjs'
      if (-not (Test-Path -LiteralPath $checkScript -PathType Leaf)) {
        throw "Login surface check script is missing: $checkScript"
      }
      $checkJson = $loginSurfaceJsonPath
      $checkScreenshot = $loginSurfaceScreenshotPath
      & node.exe $checkScript --port $RemoteDebuggingPort --out $checkJson --screenshot $checkScreenshot --timeout-seconds $LoginSurfaceTimeoutSeconds
      $checkExitCode = $LASTEXITCODE
      $checkData = $null
      if (Test-Path -LiteralPath $checkJson -PathType Leaf) {
        $checkData = [System.IO.File]::ReadAllText($checkJson, [System.Text.Encoding]::UTF8) | ConvertFrom-Json
      }
      $loginSurface = [pscustomobject]@{
        exitCode = $checkExitCode
        json = $checkJson
        screenshot = $checkScreenshot
        screenshotBytes = if (Test-Path -LiteralPath $checkScreenshot -PathType Leaf) { (Get-Item -LiteralPath $checkScreenshot).Length } else { 0 }
        screenshotWrittenUtc = if (Test-Path -LiteralPath $checkScreenshot -PathType Leaf) { (Get-Item -LiteralPath $checkScreenshot).LastWriteTimeUtc } else { $null }
        data = $checkData
      }
    }
    if (-not $process.WaitForExit($LaunchTimeoutSeconds * 1000)) {
      try { $process.Kill() } catch {}
      throw "$Label did not exit within $LaunchTimeoutSeconds seconds"
    }
    $payloadLogText = Read-LauncherLogAppend -LogPath $logSnapshot.path -Offset $logSnapshot.offset
    $payloadReady = Get-PayloadReadyLine -LogText $payloadLogText
    $payloadFailure = Test-PayloadLogInjectionFailure -LogText $payloadLogText
    $payloadLogPath = Join-Path $EvidenceDir "$Label-payload-log.txt"
    [System.IO.File]::WriteAllText(
      $payloadLogPath,
      $payloadLogText,
      (New-Object System.Text.UTF8Encoding($false))
    )
    Write-Host ("[{0}] exit code {1}, screenshot {2}" -f $Label, $process.ExitCode, $capture)
    if ($null -ne $payloadReady) {
      Write-Host ("[{0}] payload log: {1}" -f $Label, $payloadReady.raw)
    } else {
      Write-Host ("[{0}] payload log: missing 'Payload ready' line" -f $Label)
    }
    if ($process.ExitCode -ne 0) {
      throw "$Label exited with code $($process.ExitCode)"
    }
  } finally {
    if ($null -eq $previousCapturePath) {
      Remove-Item Env:\CHUYA_CAPTURE_PATH -ErrorAction SilentlyContinue
    } else {
      $env:CHUYA_CAPTURE_PATH = $previousCapturePath
    }
    if ($null -eq $previousCaptureDelay) {
      Remove-Item Env:\CHUYA_CAPTURE_DELAY -ErrorAction SilentlyContinue
    } else {
      $env:CHUYA_CAPTURE_DELAY = $previousCaptureDelay
    }
  }
  $captureItem = if (Test-Path -LiteralPath $capture -PathType Leaf) { Get-Item -LiteralPath $capture } else { $null }
  return [pscustomobject]@{
    label = $Label
    startedUtc = $startedUtc
    screenshot = $capture
    screenshotBytes = if ($null -ne $captureItem) { $captureItem.Length } else { 0 }
    screenshotWrittenUtc = if ($null -ne $captureItem) { $captureItem.LastWriteTimeUtc } else { $null }
    screenshotFresh = ($null -ne $captureItem -and $captureItem.LastWriteTimeUtc -gt $startedUtc)
    screenshotIsPng = Test-PngFile -Path $capture
    exitCode = $process.ExitCode
    logPath = $logSnapshot.path
    logOffset = [long]$logSnapshot.offset
    payloadLogPath = $payloadLogPath
    payloadReady = $payloadReady
    payloadFailure = $payloadFailure
    loginSurface = $loginSurface
  }
}

function Write-ScreenshotChecks {
  param(
    [Parameter(Mandatory = $true)][string]$Label,
    [Parameter(Mandatory = $true)]$Run
  )
  Write-Check -Name "$Label-screenshot" -Passed ($Run.screenshotBytes -gt 1000) -Evidence (
    "$($Run.screenshot), bytes=$($Run.screenshotBytes), png=$($Run.screenshotIsPng)"
  )
  Write-Check -Name "$Label-screenshot-fresh" -Passed $Run.screenshotFresh -Evidence (
    "startedUtc=$($Run.startedUtc.ToString('o')), screenshotUtc=$(if ($null -ne $Run.screenshotWrittenUtc) { $Run.screenshotWrittenUtc.ToString('o') } else { 'missing' }), bytes=$($Run.screenshotBytes)"
  )
  Write-Check -Name "$Label-screenshot-png" -Passed $Run.screenshotIsPng -Evidence (
    "$($Run.screenshot), bytes=$($Run.screenshotBytes), pngMagic=$($Run.screenshotIsPng)"
  )
}

function Write-LoginSurfaceChecks {
  param(
    [Parameter(Mandatory = $true)][string]$Label,
    [Parameter(Mandatory = $true)]$Run
  )

  $surface = $Run.loginSurface
  $jsonWrittenUtc = if ($null -ne $surface -and (Test-Path -LiteralPath $surface.json -PathType Leaf)) {
    (Get-Item -LiteralPath $surface.json).LastWriteTimeUtc
  } else {
    $null
  }
  $jsonFresh = (
    $null -ne $jsonWrittenUtc -and
    $null -ne $Run.startedUtc -and
    $jsonWrittenUtc -gt $Run.startedUtc
  )
  $pngValid = ($null -ne $surface -and (Test-PngFile -Path $surface.screenshot))
  $checkPassed = (
    $null -ne $surface -and
    $surface.exitCode -eq 0 -and
    $null -ne $surface.data -and
    [string]$surface.data.status -eq 'PASS' -and
    $jsonFresh -and
    $pngValid
  )
  $markerCount = if ($null -ne $surface -and $null -ne $surface.data) { @($surface.data.matchedMarkers).Count } else { -1 }
  $tokenCount = if ($null -ne $surface -and $null -ne $surface.data) { @($surface.data.foundTokens).Count } else { -1 }
  $fresh = (
    $null -ne $surface -and
    $null -ne $surface.screenshotWrittenUtc -and
    $null -ne $Run.startedUtc -and
    $surface.screenshotWrittenUtc -gt $Run.startedUtc -and
    $jsonFresh
  )

  Write-Check -Name "$Label-login-surface-check" -Passed $checkPassed -Evidence (
    "exit=$($surface.exitCode), status=$($surface.data.status), json=$($surface.json), jsonFresh=$jsonFresh, screenshot=$($surface.screenshot), png=$pngValid"
  )
  Write-Check -Name "$Label-login-surface-markers" -Passed ($checkPassed -and $markerCount -ge 1) -Evidence (
    "matchedMarkers=${markerCount}: $(@($surface.data.matchedMarkers) -join ',')"
  )
  Write-Check -Name "$Label-login-surface-fresh" -Passed ($checkPassed -and $fresh) -Evidence (
    "startedUtc=$($Run.startedUtc.ToString('o')), screenshotUtc=$(if ($null -ne $surface.screenshotWrittenUtc) { $surface.screenshotWrittenUtc.ToString('o') } else { 'missing' }), bytes=$($surface.screenshotBytes)"
  )
  Write-Check -Name "$Label-login-surface-no-localhost" -Passed ($checkPassed -and $tokenCount -eq 0) -Evidence (
    "foundTokens=$tokenCount, tokens=$(@($surface.data.foundTokens) -join ',')"
  )
  Write-Check -Name "$Label-login-surface-screenshot-png" -Passed ($checkPassed -and $pngValid) -Evidence (
    "screenshot=$($surface.screenshot), bytes=$($surface.screenshotBytes), png=$pngValid"
  )
}

function Get-FreeTcpPort {
  $listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, 0)
  try {
    $listener.Start()
    return [int]$listener.LocalEndpoint.Port
  } finally {
    $listener.Stop()
  }
}

if (-not (Test-Path -LiteralPath $InstallerPath -PathType Leaf)) {
  throw "Installer is missing: $InstallerPath"
}
$tempRoot = [System.IO.Path]::GetFullPath($env:TEMP).TrimEnd('\') + '\'
$resolvedTestRoot = [System.IO.Path]::GetFullPath($TestRoot)
if (-not $resolvedTestRoot.StartsWith($tempRoot, [System.StringComparison]::OrdinalIgnoreCase)) {
  throw "TestRoot must be under the system temp directory: $TestRoot"
}

New-Item -ItemType Directory -Force -Path $TestRoot | Out-Null
New-Item -ItemType Directory -Force -Path $EvidenceDir | Out-Null
Remove-ManagedTree -Path $InstallDir
Remove-ManagedTree -Path $UserData
New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
New-Item -ItemType Directory -Force -Path $UserData | Out-Null

Write-Host '=== Chuya installed-package verification ==='
Write-Host "Installer: $InstallerPath"
Write-Host "Install:   $InstallDir"
Write-Host "UserData:  $UserData"

$installerEvidence = Get-InstallerEvidence -InstallerPath $InstallerPath
foreach ($evidenceCheck in $installerEvidence.checks) {
  Write-Check -Name $evidenceCheck.name -Passed $evidenceCheck.passed -Evidence $evidenceCheck.evidence
}
$installerHash = $installerEvidence.installer.sha256
$reportData = $installerEvidence.report
$releaseReport = $installerEvidence.releaseReportPath
$releaseReportExists = $installerEvidence.releaseReportExists
if (-not $ExpectedBackendUrl -and $null -ne $reportData) {
  $ExpectedBackendUrl = [string]$reportData.backendUrl
}

$mainExe = Join-Path $InstallDir 'ChuyaLauncher.exe'
$authlib = Join-Path $InstallDir 'resources\authlib-injector.jar'
$game = Join-Path $InstallDir 'resources\game\.minecraft'
$payloadMarker = Join-Path $InstallDir 'resources\game\payload.json'
$clarkJson = Join-Path $game 'versions\Clark\Clark.json'
$clarkJar = Join-Path $game 'versions\Clark\Clark.jar'
$guard = Join-Path $game 'versions\Clark\mods\chuyaguard-1.0.0.jar'
$appAsar = Join-Path $InstallDir 'resources\app.asar'
$runtimeConfigPath = Join-Path $InstallDir 'resources\config\launcher.json'

$installStarted = Get-Date
$installResult = Invoke-WaitProcess -FilePath $InstallerPath -Arguments @('/S', "/D=$InstallDir") -TimeoutSeconds $CopyTimeoutSeconds
if ($installResult.timedOut) {
  throw "Silent installation did not finish within $CopyTimeoutSeconds seconds"
}
$installReadyDeadline = (Get-Date).AddSeconds($CopyTimeoutSeconds)
while (
  -not (
    (Test-Path -LiteralPath $mainExe -PathType Leaf) -and
    (Test-Path -LiteralPath $payloadMarker -PathType Leaf)
  ) -and
  (Get-Date) -lt $installReadyDeadline
) {
  Start-Sleep -Milliseconds 500
}
$installArtifactsReady = (
  (Test-Path -LiteralPath $mainExe -PathType Leaf) -and
  (Test-Path -LiteralPath $payloadMarker -PathType Leaf)
)
Write-Check -Name 'silent-install-exit-code' -Passed (
  ($installResult.exitCode -eq 0) -or $installArtifactsReady
) -Evidence (
  "exit=$($installResult.exitCode), artifactsReady=$installArtifactsReady, elapsed=$([math]::Round(((Get-Date) - $installStarted).TotalSeconds, 1))s"
)
Write-Check -Name 'silent-install-artifacts-ready' -Passed $installArtifactsReady -Evidence "exe=$mainExe, payload=$payloadMarker"

Assert-Path -Name 'installed-main-exe' -Path $mainExe | Out-Null
Assert-Path -Name 'installed-authlib-injector' -Path $authlib | Out-Null
Assert-Path -Name 'installed-app-asar' -Path $appAsar | Out-Null
Assert-Path -Name 'installed-payload-marker' -Path $payloadMarker | Out-Null
Assert-Path -Name 'installed-clark-json' -Path $clarkJson | Out-Null
Assert-Path -Name 'installed-clark-jar' -Path $clarkJar | Out-Null
Assert-Path -Name 'installed-guard-jar' -Path $guard | Out-Null
Assert-Path -Name 'installed-runtime-config' -Path $runtimeConfigPath | Out-Null

$bundledRuntimeRoot = Join-Path $InstallDir 'resources\runtime\win32-x64'
$bundledJava = $null
$bundledReleaseFile = $null
if (Test-Path -LiteralPath $bundledRuntimeRoot -PathType Container) {
  $bundledJava = Get-ChildItem -LiteralPath $bundledRuntimeRoot -Recurse -File -Filter 'java.exe' |
    Select-Object -First 1
  $bundledReleaseFile = Get-ChildItem -LiteralPath $bundledRuntimeRoot -Recurse -File -Filter 'release' |
    Select-Object -First 1
}
$bundledJavaVersion = ''
if ($null -ne $bundledReleaseFile) {
  $releaseMatch = [regex]::Match(
    (Get-Content -LiteralPath $bundledReleaseFile.FullName -Raw),
    'JAVA_VERSION="([^"]+)"'
  )
  if ($releaseMatch.Success) {
    $bundledJavaVersion = $releaseMatch.Groups[1].Value
  }
}
$bundledJavaReady = (
  $null -ne $bundledJava -and
  (Get-Item -LiteralPath $bundledJava.FullName).Length -gt 0 -and
  $bundledJavaVersion.StartsWith('21.')
)
Write-Check -Name 'installed-bundled-java-runtime' -Passed $bundledJavaReady -Evidence (
  "java=$(if ($null -ne $bundledJava) { $bundledJava.FullName } else { 'missing' }), version=$bundledJavaVersion"
)

if (Test-Path -LiteralPath $payloadMarker -PathType Leaf) {
  $payloadMarkerBytes = [System.IO.File]::ReadAllBytes($payloadMarker)
  $payloadMarkerHasBom = (
    $payloadMarkerBytes.Length -ge 3 -and
    $payloadMarkerBytes[0] -eq 0xEF -and
    $payloadMarkerBytes[1] -eq 0xBB -and
    $payloadMarkerBytes[2] -eq 0xBF
  )
  Write-Check -Name 'installed-payload-marker-no-bom' -Passed (-not $payloadMarkerHasBom) -Evidence (
    "bytes=$($payloadMarkerBytes.Length), first3=$(if ($payloadMarkerBytes.Length -ge 3) { ($payloadMarkerBytes[0..2] | ForEach-Object { $_.ToString('X2') }) -join ' ' } else { 'short' }), hasBom=$payloadMarkerHasBom"
  )
  $payloadMarkerRaw = Get-Content -LiteralPath $payloadMarker -Raw
  $payloadMarkerDrivePath = $payloadMarkerRaw -match '[A-Za-z]:\\\\'
  $payloadMarkerFileUri = $payloadMarkerRaw -match '(?i)file://'
  $payloadMarkerUncPath = $payloadMarkerRaw -match '\\\\\\\\[^\\\\]'
  Write-Check -Name 'installed-payload-marker-no-absolute-paths' -Passed (
    -not $payloadMarkerDrivePath -and -not $payloadMarkerFileUri -and -not $payloadMarkerUncPath
  ) -Evidence "rawDrive=$payloadMarkerDrivePath rawFileUri=$payloadMarkerFileUri rawUnc=$payloadMarkerUncPath"
  $payloadMarkerData = $null
  try {
    $payloadMarkerData = $payloadMarkerRaw | ConvertFrom-Json
    $ExpectedPayloadFiles = [int]$payloadMarkerData.files
    $ExpectedPayloadBytes = [long]$payloadMarkerData.payloadBytes
    $ExpectedGuardSha256 = ([string]$payloadMarkerData.guardSha256).ToUpperInvariant()
    Write-Check -Name 'installed-payload-marker-contract' -Passed (
      $ExpectedPayloadFiles -gt 0 -and
      $ExpectedPayloadBytes -gt 0 -and
      $ExpectedGuardSha256 -match '^[0-9A-F]{64}$' -and
      [int]$payloadMarkerData.clarkMods -gt 0
    ) -Evidence "files=$ExpectedPayloadFiles bytes=$ExpectedPayloadBytes guard=$ExpectedGuardSha256 clarkMods=$($payloadMarkerData.clarkMods)"
  } catch {
    Write-Check -Name 'installed-payload-marker-contract' -Passed $false -Evidence "invalid JSON: $($_.Exception.Message)"
  }
}

if ($null -eq $reportData -or $null -eq $reportData.payload -or $null -eq $payloadMarkerData) {
  Write-Check -Name 'installed-payload-marker-matches-release-report' -Passed $false -Evidence (
    "releaseReport=$releaseReportExists, hasPayload=$($null -ne $reportData -and $null -ne $reportData.payload), hasMarker=$($null -ne $payloadMarkerData)"
  )
} else {
  $reportPayload = $reportData.payload
  Write-Check -Name 'installed-payload-marker-matches-release-report' -Passed (
    [int]$reportPayload.files -eq $ExpectedPayloadFiles -and
    [long]$reportPayload.payloadBytes -eq $ExpectedPayloadBytes -and
    ([string]$reportPayload.guardSha256).ToUpperInvariant() -eq $ExpectedGuardSha256
  ) -Evidence "reportFiles=$($reportPayload.files) markerFiles=$ExpectedPayloadFiles, reportBytes=$($reportPayload.payloadBytes) markerBytes=$ExpectedPayloadBytes, reportGuard=$($reportPayload.guardSha256)"
}
if (Test-Path -LiteralPath $runtimeConfigPath -PathType Leaf) {
  $runtimeConfigBytes = [System.IO.File]::ReadAllBytes($runtimeConfigPath)
  $hasUtf8Bom = (
    $runtimeConfigBytes.Length -ge 3 -and
    $runtimeConfigBytes[0] -eq 0xEF -and
    $runtimeConfigBytes[1] -eq 0xBB -and
    $runtimeConfigBytes[2] -eq 0xBF
  )
  Write-Check -Name 'installed-runtime-config-no-bom' -Passed (-not $hasUtf8Bom) -Evidence (
    "bytes=$($runtimeConfigBytes.Length), first3=$(if ($runtimeConfigBytes.Length -ge 3) { ($runtimeConfigBytes[0..2] | ForEach-Object { $_.ToString('X2') }) -join ' ' } else { 'short' }), hasBom=$hasUtf8Bom"
  )
  try {
    $runtimeConfig = [System.IO.File]::ReadAllText(
      $runtimeConfigPath,
      [System.Text.Encoding]::UTF8
    ) | ConvertFrom-Json
    $runtimeConfigUri = $null
    $runtimeConfigUrlValid = (
      [System.Uri]::TryCreate(
        [string]$runtimeConfig.backendUrl,
        [System.UriKind]::Absolute,
        [ref]$runtimeConfigUri
      ) -and
      $runtimeConfigUri.Scheme -eq 'https' -and
      -not [string]::IsNullOrEmpty($runtimeConfigUri.Host)
    )
    $runtimeConfigValid = (
      [string]$runtimeConfig.environment -eq 'production' -and
      $runtimeConfigUrlValid -and
      -not (Test-HostPolicyLoopbackOrUnspecified -HostName $runtimeConfigUri.Host)
    )
    Write-Check -Name 'installed-runtime-config-valid' -Passed $runtimeConfigValid -Evidence (
      "environment=$($runtimeConfig.environment), backendUrl=$($runtimeConfig.backendUrl)"
    )
    if ($ExpectedBackendUrl) {
      Write-Check -Name 'installed-runtime-config-matches-release' -Passed (
        [string]$runtimeConfig.backendUrl -eq $ExpectedBackendUrl.TrimEnd('/')
      ) -Evidence "expected=$($ExpectedBackendUrl.TrimEnd('/')), actual=$($runtimeConfig.backendUrl)"
    }
  } catch {
    Write-Check -Name 'installed-runtime-config-valid' -Passed $false -Evidence "invalid JSON: $($_.Exception.Message)"
  }
}

if (Test-Path -LiteralPath $guard -PathType Leaf) {
  $guardHash = (Get-FileHash -LiteralPath $guard -Algorithm SHA256).Hash
  Write-Check -Name 'installed-guard-sha256' -Passed ($guardHash -eq $ExpectedGuardSha256) -Evidence $guardHash
}
$installedTree = Get-TreeFingerprint -Path $game
Write-Check -Name 'installed-payload-file-count' -Passed ($null -ne $installedTree -and $installedTree.files -eq $ExpectedPayloadFiles) -Evidence (
  "$($installedTree.files) files (expected $ExpectedPayloadFiles)"
)
Write-Check -Name 'installed-payload-byte-count' -Passed ($null -ne $installedTree -and $installedTree.bytes -eq $ExpectedPayloadBytes) -Evidence (
  "$($installedTree.bytes) bytes (expected $ExpectedPayloadBytes)"
)
$installedModsDirectory = Join-Path $game 'versions\Clark\mods'
$installedModCount = @(Get-ChildItem -LiteralPath $installedModsDirectory -File -Filter '*.jar' -ErrorAction SilentlyContinue).Count
Write-Check -Name 'installed-clark-mod-count' -Passed (
  $null -ne $payloadMarkerData -and $installedModCount -eq [int]$payloadMarkerData.clarkMods
) -Evidence "$installedModCount JARs (expected $([int]$payloadMarkerData.clarkMods))"
$privateArtifacts = @(Get-ChildItem -LiteralPath $game -Recurse -File | Where-Object {
  $_.Name -in @('PCL.ini', 'servers.dat', 'launcher_profiles.json', 'Clark betav0.1.jar', 'Clark betav0.1.json')
})
Write-Check -Name 'installed-no-private-artifacts' -Passed ($privateArtifacts.Count -eq 0) -Evidence (
  $(if ($privateArtifacts.Count -eq 0) { 'none' } else { $privateArtifacts.FullName -join '; ' })
)

$loginSurfacePort = Get-FreeTcpPort
$secondLoginSurfacePort = Get-FreeTcpPort
$repairLoginSurfacePort = Get-FreeTcpPort
$staleLoginSurfacePort = Get-FreeTcpPort
$first = Invoke-InstalledApp -Label 'first-run' -CaptureDelaySeconds 300 -CheckLoginSurface -RemoteDebuggingPort $loginSurfacePort
$script:Evidence.Add($first)
Write-ScreenshotChecks -Label 'first-run' -Run $first
$firstPayloadLogPassed = (
  $null -ne $first.payloadReady -and
  $first.payloadReady.parsed -and
  [string]$first.payloadReady.repaired -eq 'false' -and
  [int]$first.payloadReady.copied -eq $ExpectedPayloadFiles -and
  [int]$first.payloadReady.skipped -eq 0 -and
  [int]$first.payloadReady.protected -eq 0 -and
  -not $first.payloadFailure
)
Write-Check -Name 'first-run-payload-log' -Passed $firstPayloadLogPassed -Evidence (
  $(if ($null -eq $first.payloadReady) {
    "missing Payload ready line, log=$($first.payloadLogPath), injectionFailure=$($first.payloadFailure)"
  } else {
    "$($first.payloadReady.raw), expectedCopied=$ExpectedPayloadFiles, failure=$($first.payloadFailure), log=$($first.payloadLogPath)"
  })
)
$loginSurfaceCheck = $first.loginSurface
$loginSurfacePassed = (
  $null -ne $loginSurfaceCheck -and
  $loginSurfaceCheck.exitCode -eq 0 -and
  $null -ne $loginSurfaceCheck.data -and
  [string]$loginSurfaceCheck.data.status -eq 'PASS'
)
$loginSurfaceTokenCount = if ($null -ne $loginSurfaceCheck -and $null -ne $loginSurfaceCheck.data) { @($loginSurfaceCheck.data.foundTokens).Count } else { -1 }
$loginSurfaceMarkerCount = if ($null -ne $loginSurfaceCheck -and $null -ne $loginSurfaceCheck.data) { @($loginSurfaceCheck.data.matchedMarkers).Count } else { -1 }
$loginSurfaceBodyLength = if ($null -ne $loginSurfaceCheck -and $null -ne $loginSurfaceCheck.data) { ([string]$loginSurfaceCheck.data.bodyText).Length } else { 0 }
Write-Check -Name 'first-screen-login-surface-check' -Passed $loginSurfacePassed -Evidence (
  "exit=$($loginSurfaceCheck.exitCode), status=$($loginSurfaceCheck.data.status), json=$($loginSurfaceCheck.json)"
)
Write-Check -Name 'first-screen-no-localhost' -Passed ($loginSurfacePassed -and $loginSurfaceTokenCount -eq 0) -Evidence (
  "foundTokens=$($loginSurfaceTokenCount), bodyChars=$loginSurfaceBodyLength, tokens=$(@($loginSurfaceCheck.data.foundTokens) -join ',')"
)
Write-Check -Name 'first-screen-login-markers' -Passed ($loginSurfacePassed -and $loginSurfaceMarkerCount -ge 1) -Evidence (
  "matchedMarkers=$($loginSurfaceMarkerCount): $(@($loginSurfaceCheck.data.matchedMarkers) -join ',')"
)
Write-Check -Name 'first-screen-login-surface-evidence' -Passed ($null -ne $loginSurfaceCheck -and $loginSurfaceCheck.screenshotBytes -gt 1000) -Evidence (
  "screenshot=$($loginSurfaceCheck.screenshot), bytes=$($loginSurfaceCheck.screenshotBytes), domJson=$($loginSurfaceCheck.json)"
)
Write-LoginSurfaceChecks -Label 'first-run' -Run $first

$targetGame = Join-Path $UserData 'game\.minecraft'
$targetMarker = Join-Path $UserData 'game\.payload-complete.json'
$targetGuard = Join-Path $targetGame 'versions\Clark\mods\chuyaguard-1.0.0.jar'
$targetOptions = Join-Path $targetGame 'options.txt'
$targetSave = Join-Path $targetGame 'saves\ChuyaVerify\level.dat'
$targetConfig = Join-Path $targetGame 'versions\Clark\config\chuya-verify.toml'

Assert-Path -Name 'materialized-game-root' -Path $targetGame -Directory | Out-Null
Assert-Path -Name 'materialized-completion-marker' -Path $targetMarker | Out-Null
Assert-Path -Name 'materialized-guard-jar' -Path $targetGuard | Out-Null
$materializedTree = Get-TreeFingerprint -Path $targetGame
Write-Check -Name 'materialized-payload-count' -Passed (
  $null -ne $materializedTree -and $materializedTree.files -eq $ExpectedPayloadFiles
) -Evidence "$($materializedTree.files) files (expected $ExpectedPayloadFiles)"

if (-not (Test-Path -LiteralPath $targetMarker -PathType Leaf)) {
  throw 'First launch did not create the materialization marker; subsequent checks cannot proceed.'
}
$markerBefore = Get-Item -LiteralPath $targetMarker
$markerHashBefore = (Get-FileHash -LiteralPath $targetMarker -Algorithm SHA256).Hash
$markerWriteBefore = $markerBefore.LastWriteTimeUtc

$second = Invoke-InstalledApp -Label 'second-run' -CaptureDelaySeconds $SecondRunCaptureDelaySeconds -CheckLoginSurface -RemoteDebuggingPort $secondLoginSurfacePort
$script:Evidence.Add($second)
$markerAfter = Get-Item -LiteralPath $targetMarker
$markerHashAfter = (Get-FileHash -LiteralPath $targetMarker -Algorithm SHA256).Hash
Write-Check -Name 'second-run-marker-unchanged' -Passed (
  $markerHashAfter -eq $markerHashBefore -and $markerAfter.LastWriteTimeUtc -eq $markerWriteBefore
) -Evidence "sha256=$markerHashAfter, lastWriteUtc=$($markerAfter.LastWriteTimeUtc.ToString('o'))"
Write-ScreenshotChecks -Label 'second-run' -Run $second
$secondPayloadLogPassed = (
  $null -ne $second.payloadReady -and
  $second.payloadReady.parsed -and
  [string]$second.payloadReady.repaired -eq 'false' -and
  [int]$second.payloadReady.copied -eq 0 -and
  -not $second.payloadFailure
)
Write-Check -Name 'second-run-payload-fast-path' -Passed $secondPayloadLogPassed -Evidence (
  $(if ($null -eq $second.payloadReady) {
    "missing Payload ready line, captureDelay=$SecondRunCaptureDelaySeconds, log=$($second.payloadLogPath), injectionFailure=$($second.payloadFailure)"
  } else {
    "$($second.payloadReady.raw), captureDelay=$SecondRunCaptureDelaySeconds, failure=$($second.payloadFailure), log=$($second.payloadLogPath)"
  })
)
$secondScreenshotAfterReady = Test-PayloadReadyBeforeScreenshot `
  -PayloadReady $second.payloadReady `
  -ScreenshotWrittenUtc $second.screenshotWrittenUtc
Write-Check -Name 'second-run-payload-screenshot-after-ready' -Passed $secondScreenshotAfterReady -Evidence (
  "readyUtc=$(if ($null -ne $second.payloadReady -and $null -ne $second.payloadReady.timestampUtc) { $second.payloadReady.timestampUtc.ToString('o') } else { 'missing' }), screenshotUtc=$(if ($null -ne $second.screenshotWrittenUtc) { $second.screenshotWrittenUtc.ToString('o') } else { 'missing' }), captureDelay=$SecondRunCaptureDelaySeconds"
)
$secondLoginSurfaceCheck = $second.loginSurface
$secondLoginSurfacePassed = (
  $null -ne $secondLoginSurfaceCheck -and
  $secondLoginSurfaceCheck.exitCode -eq 0 -and
  $null -ne $secondLoginSurfaceCheck.data -and
  [string]$secondLoginSurfaceCheck.data.status -eq 'PASS'
)
$secondLoginSurfaceTokenCount = if ($null -ne $secondLoginSurfaceCheck -and $null -ne $secondLoginSurfaceCheck.data) { @($secondLoginSurfaceCheck.data.foundTokens).Count } else { -1 }
$secondLoginSurfaceMarkerCount = if ($null -ne $secondLoginSurfaceCheck -and $null -ne $secondLoginSurfaceCheck.data) { @($secondLoginSurfaceCheck.data.matchedMarkers).Count } else { -1 }
$secondLoginSurfaceBodyLength = if ($null -ne $secondLoginSurfaceCheck -and $null -ne $secondLoginSurfaceCheck.data) { ([string]$secondLoginSurfaceCheck.data.bodyText).Length } else { 0 }
Write-Check -Name 'second-screen-login-surface-check' -Passed $secondLoginSurfacePassed -Evidence (
  "exit=$($secondLoginSurfaceCheck.exitCode), status=$($secondLoginSurfaceCheck.data.status), json=$($secondLoginSurfaceCheck.json)"
)
Write-Check -Name 'second-screen-no-localhost' -Passed ($secondLoginSurfacePassed -and $secondLoginSurfaceTokenCount -eq 0) -Evidence (
  "foundTokens=$($secondLoginSurfaceTokenCount), bodyChars=$secondLoginSurfaceBodyLength, tokens=$(@($secondLoginSurfaceCheck.data.foundTokens) -join ',')"
)
Write-Check -Name 'second-screen-login-markers' -Passed ($secondLoginSurfacePassed -and $secondLoginSurfaceMarkerCount -ge 1) -Evidence (
  "matchedMarkers=$($secondLoginSurfaceMarkerCount): $(@($secondLoginSurfaceCheck.data.matchedMarkers) -join ',')"
)
Write-Check -Name 'second-screen-login-surface-evidence' -Passed ($null -ne $secondLoginSurfaceCheck -and $secondLoginSurfaceCheck.screenshotBytes -gt 1000) -Evidence (
  "screenshot=$($secondLoginSurfaceCheck.screenshot), bytes=$($secondLoginSurfaceCheck.screenshotBytes), domJson=$($secondLoginSurfaceCheck.json)"
)
Write-LoginSurfaceChecks -Label 'second-run' -Run $second

New-Item -ItemType Directory -Force -Path (Split-Path -Parent $targetSave) | Out-Null
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $targetConfig) | Out-Null
Set-Content -LiteralPath $targetSave -Value 'chuya-save-sentinel' -Encoding ASCII
Set-Content -LiteralPath $targetOptions -Value 'chuya-options-sentinel' -Encoding ASCII
Set-Content -LiteralPath $targetConfig -Value 'chuya-config-sentinel' -Encoding ASCII
Remove-Item -LiteralPath $targetGuard -Force
Remove-Item -LiteralPath $targetMarker -Force
$clarkJsonTarget = Join-Path $targetGame 'versions\Clark\Clark.json'
Set-Content -LiteralPath $clarkJsonTarget -Value '{"broken":true}' -Encoding ASCII

$repair = Invoke-InstalledApp -Label 'repair-run' -CaptureDelaySeconds 180 -CheckLoginSurface -RemoteDebuggingPort $repairLoginSurfacePort
$script:Evidence.Add($repair)
Write-ScreenshotChecks -Label 'repair-run' -Run $repair
$repairPayloadLogPassed = (
  $null -ne $repair.payloadReady -and
  $repair.payloadReady.parsed -and
  [string]$repair.payloadReady.repaired -eq 'true' -and
  [int]$repair.payloadReady.copied -ge 1 -and
  -not $repair.payloadFailure
)
Write-Check -Name 'repair-run-payload-log' -Passed $repairPayloadLogPassed -Evidence (
  $(if ($null -eq $repair.payloadReady) {
    "missing Payload ready line, log=$($repair.payloadLogPath), injectionFailure=$($repair.payloadFailure)"
  } else {
    "$($repair.payloadReady.raw), failure=$($repair.payloadFailure), log=$($repair.payloadLogPath)"
  })
)
Write-Check -Name 'repair-recreated-marker' -Passed (Test-Path -LiteralPath $targetMarker -PathType Leaf) -Evidence $targetMarker
Write-Check -Name 'repair-recreated-guard' -Passed (Test-Path -LiteralPath $targetGuard -PathType Leaf) -Evidence $targetGuard
if (Test-Path -LiteralPath $targetGuard -PathType Leaf) {
  $repairGuardHash = (Get-FileHash -LiteralPath $targetGuard -Algorithm SHA256).Hash
  Write-Check -Name 'repair-guard-sha256' -Passed ($repairGuardHash -eq $ExpectedGuardSha256) -Evidence $repairGuardHash
}
$repairSize = if (Test-Path -LiteralPath $clarkJsonTarget -PathType Leaf) { (Get-Item -LiteralPath $clarkJsonTarget).Length } else { 0 }
Write-Check -Name 'repair-restored-clark-json' -Passed ($repairSize -gt 1000) -Evidence "$clarkJsonTarget ($repairSize bytes)"
Write-Check -Name 'repair-preserved-save' -Passed (
  (Test-Path -LiteralPath $targetSave -PathType Leaf) -and
  ((Get-Content -LiteralPath $targetSave -Raw).Trim() -eq 'chuya-save-sentinel')
) -Evidence $targetSave
Write-Check -Name 'repair-preserved-options' -Passed (
  (Test-Path -LiteralPath $targetOptions -PathType Leaf) -and
  ((Get-Content -LiteralPath $targetOptions -Raw).Trim() -eq 'chuya-options-sentinel')
) -Evidence $targetOptions
Write-Check -Name 'repair-preserved-version-config' -Passed (
  (Test-Path -LiteralPath $targetConfig -PathType Leaf) -and
  ((Get-Content -LiteralPath $targetConfig -Raw).Trim() -eq 'chuya-config-sentinel')
) -Evidence $targetConfig
Write-LoginSurfaceChecks -Label 'repair-run' -Run $repair

Set-Content -LiteralPath $targetMarker -Value '{"version":2,"fingerprint":"stale","fileCount":1,"totalBytes":1}' -Encoding ASCII
Remove-Item -LiteralPath $targetGuard -Force
$stale = Invoke-InstalledApp -Label 'stale-marker-run' -CaptureDelaySeconds 180 -CheckLoginSurface -RemoteDebuggingPort $staleLoginSurfacePort
$script:Evidence.Add($stale)
Write-ScreenshotChecks -Label 'stale-marker-run' -Run $stale
$stalePayloadLogPassed = (
  $null -ne $stale.payloadReady -and
  $stale.payloadReady.parsed -and
  [string]$stale.payloadReady.repaired -eq 'true' -and
  [int]$stale.payloadReady.copied -ge 1 -and
  -not $stale.payloadFailure
)
Write-Check -Name 'stale-marker-run-payload-log' -Passed $stalePayloadLogPassed -Evidence (
  $(if ($null -eq $stale.payloadReady) {
    "missing Payload ready line, log=$($stale.payloadLogPath), injectionFailure=$($stale.payloadFailure)"
  } else {
    "$($stale.payloadReady.raw), failure=$($stale.payloadFailure), log=$($stale.payloadLogPath)"
  })
)
Write-Check -Name 'stale-marker-repaired-guard' -Passed (Test-Path -LiteralPath $targetGuard -PathType Leaf) -Evidence $targetGuard
$staleMarkerRaw = Get-Content -LiteralPath $targetMarker -Raw | ConvertFrom-Json
Write-Check -Name 'stale-marker-replaced' -Passed ($staleMarkerRaw.fingerprint -ne 'stale') -Evidence (
  "fingerprint=$($staleMarkerRaw.fingerprint), fileCount=$($staleMarkerRaw.fileCount), totalBytes=$($staleMarkerRaw.totalBytes)"
)
Write-Check -Name 'stale-marker-preserved-save' -Passed (
  (Get-Content -LiteralPath $targetSave -Raw).Trim() -eq 'chuya-save-sentinel'
) -Evidence $targetSave
Write-LoginSurfaceChecks -Label 'stale-marker-run' -Run $stale

$markerSnapshot = Join-Path $EvidenceDir 'materialization-marker.json'
Copy-Item -LiteralPath $targetMarker -Destination $markerSnapshot -Force
Write-Check -Name 'evidence-marker-snapshot' -Passed ((Get-Item -LiteralPath $markerSnapshot).Length -gt 0) -Evidence $markerSnapshot

$payloadReadyLines = @(
  foreach ($run in @($first, $second, $repair, $stale)) {
    [pscustomobject]@{
      label = $run.label
      logPath = $run.logPath
      logOffset = [long]$run.logOffset
      excerptPath = $run.payloadLogPath
      payloadReadyRaw = $(if ($null -ne $run.payloadReady) { [string]$run.payloadReady.raw } else { $null })
      parsed = $(if ($null -ne $run.payloadReady) { [bool]$run.payloadReady.parsed } else { $false })
      repaired = $(if ($null -ne $run.payloadReady) { $run.payloadReady.repaired } else { $null })
      copied = $(if ($null -ne $run.payloadReady) { $run.payloadReady.copied } else { $null })
      skipped = $(if ($null -ne $run.payloadReady) { $run.payloadReady.skipped } else { $null })
      protected = $(if ($null -ne $run.payloadReady) { $run.payloadReady.protected } else { $null })
      readyUtc = $(if ($null -ne $run.payloadReady -and $null -ne $run.payloadReady.timestampUtc) { $run.payloadReady.timestampUtc.ToString('o') } else { $null })
      screenshotUtc = $(if ($null -ne $run.screenshotWrittenUtc) { $run.screenshotWrittenUtc.ToString('o') } else { $null })
      screenshotFresh = [bool]$run.screenshotFresh
      injectionFailure = [bool]$run.payloadFailure
      loginSurfaceStatus = $(if ($null -ne $run.loginSurface -and $null -ne $run.loginSurface.data) { [string]$run.loginSurface.data.status } else { $null })
      loginSurfaceCheckedAt = $(if ($null -ne $run.loginSurface -and $null -ne $run.loginSurface.data) { [string]$run.loginSurface.data.checkedAt } else { $null })
      loginSurfaceScreenshot = $(if ($null -ne $run.loginSurface) { [string]$run.loginSurface.screenshot } else { $null })
      loginSurfaceScreenshotUtc = $(if ($null -ne $run.loginSurface -and $null -ne $run.loginSurface.screenshotWrittenUtc) { $run.loginSurface.screenshotWrittenUtc.ToString('o') } else { $null })
    }
  }
)
$payloadReadyEvidencePath = Join-Path $EvidenceDir 'payload-ready-lines.json'
[System.IO.File]::WriteAllText(
  $payloadReadyEvidencePath,
  ($payloadReadyLines | ConvertTo-Json -Depth 6),
  (New-Object System.Text.UTF8Encoding($false))
)
Write-Check -Name 'payload-ready-lines-evidence' -Passed (
  (Test-Path -LiteralPath $payloadReadyEvidencePath -PathType Leaf) -and
  (Get-Item -LiteralPath $payloadReadyEvidencePath).Length -gt 0
) -Evidence $payloadReadyEvidencePath

$appLogs = Join-Path $UserData 'logs'
if (Test-Path -LiteralPath $appLogs -PathType Container) {
  $appLogsEvidence = Join-Path $EvidenceDir 'app-logs'
  if (Test-Path -LiteralPath $appLogsEvidence) {
    Remove-Item -LiteralPath $appLogsEvidence -Recurse -Force
  }
  Copy-Item -LiteralPath $appLogs -Destination $appLogsEvidence -Recurse -Force
  Write-Check -Name 'application-logs-captured' -Passed $true -Evidence $appLogsEvidence
  $logText = (@(Get-ChildItem -LiteralPath $appLogs -Recurse -File -Filter '*.log' | ForEach-Object {
    Get-Content -LiteralPath $_.FullName -Raw -ErrorAction SilentlyContinue
  }) -join "`n")
  $configInvalid = $logText -match 'LAUNCHER_CONFIG_INVALID|安装包内置认证中心配置不是有效 JSON'
  Write-Check -Name 'no-launcher-config-invalid' -Passed (-not $configInvalid) -Evidence (
    "matched=$configInvalid, logs=$appLogs"
  )
} else {
  Write-Check -Name 'application-logs-captured' -Passed $false -Evidence "missing: $appLogs"
  Write-Check -Name 'no-launcher-config-invalid' -Passed $false -Evidence "missing logs: $appLogs"
}

if (-not $SkipUninstall) {
  $uninstaller = Get-ChildItem -LiteralPath $InstallDir -File -Filter 'Uninstall*.exe' | Select-Object -First 1
  Write-Check -Name 'uninstaller-present' -Passed ($null -ne $uninstaller) -Evidence (
    $(if ($null -eq $uninstaller) { 'missing' } else { $uninstaller.FullName })
  )
  if ($null -ne $uninstaller) {
    $uninstallResult = Invoke-WaitProcess -FilePath $uninstaller.FullName -Arguments @('/S') -TimeoutSeconds $CopyTimeoutSeconds
    if ($uninstallResult.timedOut) {
      throw "Silent uninstall did not finish within $CopyTimeoutSeconds seconds"
    }
    $uninstallDeadline = (Get-Date).AddSeconds(300)
    while ((Test-Path -LiteralPath $mainExe -PathType Leaf) -and (Get-Date) -lt $uninstallDeadline) {
      Start-Sleep -Milliseconds 500
    }
    $uninstallRemoved = -not (Test-Path -LiteralPath $mainExe -PathType Leaf)
    Write-Check -Name 'silent-uninstall-exit-code' -Passed (
      ($uninstallResult.exitCode -eq 0) -or $uninstallRemoved
    ) -Evidence "exit=$($uninstallResult.exitCode), mainExeRemoved=$uninstallRemoved"
    Write-Check -Name 'uninstall-removed-main-exe' -Passed $uninstallRemoved -Evidence $mainExe
    Write-Check -Name 'uninstall-preserved-user-data' -Passed (
      (Test-Path -LiteralPath $targetMarker -PathType Leaf) -and
      (Test-Path -LiteralPath $targetSave -PathType Leaf)
    ) -Evidence "marker=$targetMarker save=$targetSave"
  }
}

$summary = [pscustomobject]@{
  status = $(if ($script:Failures.Count -eq 0) { 'PASS' } else { 'FAIL' })
  generatedAt = (Get-Date).ToUniversalTime().ToString('o')
  release = $(
    $releaseReportPath = Join-Path (Split-Path -Parent $InstallerPath) 'release-report.json'
    if (Test-Path -LiteralPath $releaseReportPath -PathType Leaf) {
      $releaseReport = Get-Content -LiteralPath $releaseReportPath -Raw | ConvertFrom-Json
      [pscustomobject]@{
        releaseChannel = [string]$releaseReport.releaseChannel
        productionReady = $releaseReport.productionReady
        backendUrl = [string]$releaseReport.backendUrl
        warning = [string]$releaseReport.warning
      }
    } else {
      $null
    }
  )
  installer = [pscustomobject]@{
    path = $InstallerPath
    bytes = (Get-Item -LiteralPath $InstallerPath).Length
    sha256 = $installerHash
  }
  installDir = $InstallDir
  userData = $UserData
  evidenceDir = $EvidenceDir
  checks = $script:Checks
  failures = $script:Failures
  launchRuns = $script:Evidence
  payloadReadyEvidence = $payloadReadyLines
  payloadReadyEvidencePath = $payloadReadyEvidencePath
  limitations = @(
    'This install harness does not perform account login. Live Chuya backend and Yggdrasil login E2E is recorded separately in audit/BACKEND-INDEPENDENT-AUDIT.md.',
    'This install harness does not start Minecraft. Forced quick-play connection, reconnect UI, and in-game ESC behavior remain blocked until a live Minecraft server is available.',
    'Bundled Temurin JRE 21 is verified for presence and version. Clean-VM automatic Java selection and real client startup are not covered by this harness.'
  )
}

if (-not $ReportPath) {
  $ReportPath = Join-Path $LauncherRoot 'release\install-verification.json'
}
$ReportPath = [System.IO.Path]::GetFullPath($ReportPath)
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $ReportPath) | Out-Null
$summaryJson = $summary | ConvertTo-Json -Depth 8
[System.IO.File]::WriteAllText($ReportPath, $summaryJson, (New-Object System.Text.UTF8Encoding($false)))

Write-Host ''
Write-Host ("Installed-package verification: {0} ({1} checks, {2} failures)" -f $summary.status, $script:Checks.Count, $script:Failures.Count)
Write-Host "Report: $ReportPath"
Write-Host "Evidence: $EvidenceDir"
if ($script:Failures.Count -gt 0) {
  foreach ($failure in $script:Failures) {
    Write-Host " - $failure"
  }
  exit 1
}
exit 0
