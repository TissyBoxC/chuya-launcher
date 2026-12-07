param(
  [string]$OutputDirectory = (Join-Path $PSScriptRoot '..\release'),
  [string]$ElectronDist = '',
  [string]$BackendUrl = '',
  [switch]$InternalAcceptance,
  [switch]$AllowInsecureHttp,
  [switch]$ValidateConfigOnly,
  [switch]$ValidateFreezeOnly,
  [switch]$SkipTests,
  [switch]$SkipRealPayloadTests
)

$ErrorActionPreference = 'Stop'
if ($PSVersionTable.PSEdition -eq 'Desktop') {
  $userModules = Join-Path $HOME 'Documents\WindowsPowerShell\Modules'
  $machineModules = Join-Path $env:ProgramFiles 'WindowsPowerShell\Modules'
  $systemModules = Join-Path $env:SystemRoot 'system32\WindowsPowerShell\v1.0\Modules'
  $env:PSModulePath = "$userModules;$machineModules;$systemModules"
}
$LauncherRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$OutputDirectory = [System.IO.Path]::GetFullPath($OutputDirectory)
$PayloadRoot = Join-Path $LauncherRoot 'resources\game'
$RealPayload = Join-Path $PayloadRoot '.minecraft'
$VerifyScript = Join-Path $PSScriptRoot 'verify-payload.ps1'
$RuntimeConfigDirectory = Join-Path $LauncherRoot 'resources\config'
$RuntimeConfigPath = Join-Path $RuntimeConfigDirectory 'launcher.json'
$RuntimeConfigExisted = Test-Path -LiteralPath $RuntimeConfigPath -PathType Leaf
$RuntimeConfigPreviousBytes = if ($RuntimeConfigExisted) {
  [System.IO.File]::ReadAllBytes($RuntimeConfigPath)
} else {
  $null
}
. (Join-Path $PSScriptRoot 'host-policy.ps1')
. (Join-Path $PSScriptRoot 'freeze-common.ps1')

function Invoke-Checked {
  param(
    [Parameter(Mandatory = $true)][string]$Label,
    [Parameter(Mandatory = $true)][string]$FilePath,
    [Parameter(Mandatory = $true)][string[]]$Arguments
  )

  Write-Host ''
  Write-Host "=== $Label ==="
  Write-Host "> $FilePath $($Arguments -join ' ')"
  & $FilePath @Arguments
  if ($LASTEXITCODE -ne 0) {
    throw "$Label failed with exit code $LASTEXITCODE"
  }
}

function Test-FullJdkPath {
  param([string]$JavaPath)
  if (-not $JavaPath -or -not (Test-Path -LiteralPath $JavaPath -PathType Leaf)) {
    return $false
  }
  $javacPath = Join-Path (Split-Path -Parent $JavaPath) 'javac.exe'
  if (-not (Test-Path -LiteralPath $javacPath -PathType Leaf)) {
    return $false
  }
  $previousErrorActionPreference = $ErrorActionPreference
  try {
    # Windows PowerShell 5.1 turns redirected native stderr into ErrorRecords;
    # keep that local to this probe so the script-wide Stop policy does not reject a valid JDK.
    $ErrorActionPreference = 'Continue'
    $javaVersion = & $JavaPath -version 2>&1
    if ($LASTEXITCODE -ne 0) {
      return $false
    }
    $javacVersion = & $javacPath -version 2>&1
    if ($LASTEXITCODE -ne 0) {
      return $false
    }
    Write-Host "Real-payload JDK: $JavaPath"
    Write-Host ("  java:  {0}" -f (($javaVersion | Select-Object -First 1) -join ''))
    Write-Host ("  javac: {0}" -f (($javacVersion | Select-Object -First 1) -join ''))
    return $true
  } catch {
    return $false
  } finally {
    $ErrorActionPreference = $previousErrorActionPreference
  }
}

function Resolve-RealPayloadJavaPath {
  $explicit = $env:CHUYA_JAVA_PATH
  if ($explicit) {
    if (Test-FullJdkPath -JavaPath $explicit) {
      return $explicit
    }
    throw "CHUYA_JAVA_PATH is not a usable full JDK (java.exe and javac.exe must both run): $explicit"
  }

  $candidates = New-Object 'System.Collections.Generic.List[string]'
  if ($env:JAVA_HOME) {
    $candidates.Add((Join-Path $env:JAVA_HOME 'bin\java.exe'))
  }
  $candidates.Add('D:\service\DreamPhone1.3-UI\source\JDK21\bin\java.exe')
  foreach ($candidate in $candidates) {
    if (Test-FullJdkPath -JavaPath $candidate) {
      return $candidate
    }
  }
  throw 'No usable full JDK was found for real-payload tests. Set CHUYA_JAVA_PATH to a JDK bin\java.exe that has a sibling javac.exe (for example D:\service\DreamPhone1.3-UI\source\JDK21\bin\java.exe).'
}

function Remove-FileInside {
  param([string]$Path, [string]$Root)
  $resolvedRoot = [System.IO.Path]::GetFullPath($Root).TrimEnd('\') + '\'
  $resolvedPath = [System.IO.Path]::GetFullPath($Path)
  if (-not $resolvedPath.StartsWith($resolvedRoot, [System.StringComparison]::OrdinalIgnoreCase)) {
    throw "Refusing to remove a file outside $resolvedRoot`: $resolvedPath"
  }
  if (Test-Path -LiteralPath $resolvedPath -PathType Leaf) {
    Remove-Item -LiteralPath $resolvedPath -Force
  }
}

function Remove-DirectoryInside {
  param([string]$Path, [string]$Root)
  $resolvedRoot = [System.IO.Path]::GetFullPath($Root).TrimEnd('\') + '\'
  $resolvedPath = [System.IO.Path]::GetFullPath($Path)
  if (-not $resolvedPath.StartsWith($resolvedRoot, [System.StringComparison]::OrdinalIgnoreCase)) {
    throw "Refusing to remove a directory outside $resolvedRoot`: $resolvedPath"
  }
  if (Test-Path -LiteralPath $resolvedPath -PathType Container) {
    [System.IO.Directory]::Delete($resolvedPath, $true)
  }
}

function Clear-ReleaseArtifacts {
  param([string]$Root)
  Get-ChildItem -LiteralPath $Root -File -ErrorAction SilentlyContinue |
    Where-Object {
      $_.Name -match '^ChuyaLauncher-.*\.exe$' -or
      $_.Name -match '^ChuyaLauncher-.*\.exe\.blockmap$' -or
      $_.Name -match '^.*\.nsis\.7z$'
    } |
    ForEach-Object { Remove-FileInside -Path $_.FullName -Root $Root }
  Remove-FileInside -Path (Join-Path $Root 'builder-debug.yml') -Root $Root
  Remove-FileInside -Path (Join-Path $Root 'install-verification.json') -Root $Root
  Remove-DirectoryInside -Path (Join-Path $Root 'win-unpacked') -Root $Root
}

function Get-SourceFreezeInfo {
  param([string]$ManifestPath)
  if (-not (Test-Path -LiteralPath $ManifestPath -PathType Leaf)) {
    throw "Source freeze manifest is missing: $ManifestPath"
  }
  $manifest = Get-Content -LiteralPath $ManifestPath -Raw | ConvertFrom-Json
  $files = @($manifest.files)
  if ($files.Count -lt 1 -or [int]$manifest.fileCount -ne $files.Count) {
    throw "Source freeze manifest file count is invalid: $ManifestPath"
  }
  if ([string]$manifest.scope -ne 'src/** + tests/**') {
    throw "Source freeze manifest scope must be 'src/** + tests/**': $ManifestPath"
  }
  $actualSourceFiles = @(
    Get-ChildItem -LiteralPath (Join-Path $LauncherRoot 'src') -Recurse -File
    Get-ChildItem -LiteralPath (Join-Path $LauncherRoot 'tests') -Recurse -File
  )
  $actualRelativePaths = @(
    Get-OrdinalSortedStrings -Values ([string[]]@(
      $actualSourceFiles |
        ForEach-Object { $_.FullName.Substring($LauncherRoot.Length + 1).Replace('\', '/') }
    ))
  )
  $manifestRelativePaths = @(
    Get-OrdinalSortedStrings -Values ([string[]]@(
      $files | ForEach-Object { ([string]$_.path).Replace('\', '/') }
    ))
  )
  $extraActualFiles = @($actualRelativePaths | Where-Object { $manifestRelativePaths -notcontains $_ })
  $missingManifestFiles = @($manifestRelativePaths | Where-Object { $actualRelativePaths -notcontains $_ })
  if ($extraActualFiles.Count -gt 0 -or $missingManifestFiles.Count -gt 0) {
    throw "Source freeze file set mismatch. extra=$($extraActualFiles -join ', ') missing=$($missingManifestFiles -join ', ')"
  }
  if ($actualRelativePaths.Count -ne [int]$manifest.fileCount) {
    throw "Source freeze file count mismatch: manifest=$($manifest.fileCount) actual=$($actualRelativePaths.Count)"
  }
  $lines = New-Object 'System.Collections.Generic.List[string]'
  foreach ($relativePath in $manifestRelativePaths) {
    $file = @($files | Where-Object { ([string]$_.path).Replace('\', '/') -eq $relativePath }) | Select-Object -First 1
    if ($null -eq $file) {
      throw "Source freeze manifest entry is missing during ordered verification: $relativePath"
    }
    $absolute = Join-Path $LauncherRoot ([string]$file.path)
    if (-not (Test-Path -LiteralPath $absolute -PathType Leaf)) {
      throw "Frozen source file is missing: $($file.path)"
    }
    $actualSize = (Get-Item -LiteralPath $absolute).Length
    if ($actualSize -ne [long]$file.size) {
      throw "Frozen source size mismatch: $($file.path) expected=$($file.size) actual=$actualSize"
    }
    $actualHash = (Get-FileHash -LiteralPath $absolute -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($actualHash -ne [string]$file.sha256) {
      throw "Frozen source hash mismatch: $($file.path) expected=$($file.sha256) actual=$actualHash"
    }
    $lines.Add("$($file.path):$($file.sha256)")
  }
  $text = [string]::Join("`n", $lines)
  $aggregate = Get-Sha256HexFromText -Text $text
  if ($manifest.aggregateSha256 -and $aggregate -ne [string]$manifest.aggregateSha256) {
    throw "Source freeze aggregate mismatch: expected=$($manifest.aggregateSha256) actual=$aggregate"
  }
  return [pscustomobject]@{
    manifest = $ManifestPath
    fileCount = $files.Count
    scope = 'src/** + tests/**'
    sort = 'System.StringComparer.Ordinal'
    aggregateSha256 = $aggregate
    verifiedAt = (Get-Date).ToUniversalTime().ToString('o')
  }
}

function Get-BuildFreezeInfo {
  param([string]$ManifestPath)
  if (-not (Test-Path -LiteralPath $ManifestPath -PathType Leaf)) {
    throw "Build freeze manifest is missing: $ManifestPath"
  }
  $manifest = Get-Content -LiteralPath $ManifestPath -Raw | ConvertFrom-Json
  $files = @($manifest.files)
  if ($files.Count -lt 1 -or [int]$manifest.fileCount -ne $files.Count) {
    throw "Build freeze manifest file count is invalid: $ManifestPath"
  }
  $manifestPaths = @(
    Get-OrdinalSortedStrings -Values ([string[]]@(
      $files | ForEach-Object { ([string]$_.path).Replace('\', '/') }
    ))
  )
  if (@($manifestPaths | Select-Object -Unique).Count -ne $manifestPaths.Count) {
    throw "Build freeze manifest contains duplicate paths: $ManifestPath"
  }
  $requiredBuildInputs = @(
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
  foreach ($requiredInput in $requiredBuildInputs) {
    if ($manifestPaths -notcontains $requiredInput) {
      throw "Build freeze manifest is missing required input: $requiredInput"
    }
  }
  $bundledJavaEntries = @(
    $manifestPaths | Where-Object { $_ -match '^resources/runtime/.+/bin/java\.exe$' }
  )
  if ($bundledJavaEntries.Count -lt 1) {
    throw 'Build freeze manifest is missing the bundled Java runtime executable.'
  }
  $lines = New-Object 'System.Collections.Generic.List[string]'
  foreach ($relative in $manifestPaths) {
    $file = @($files | Where-Object { ([string]$_.path).Replace('\', '/') -eq $relative }) |
      Select-Object -First 1
    if ($null -eq $file) {
      throw "Build freeze manifest entry is missing during ordered verification: $relative"
    }
    if ($relative -match '^[A-Za-z]:' -or $relative -match '^/' -or $relative -match '(^|/)\.\.(/|$)') {
      throw "Build freeze contains a non-relative path: $relative"
    }
    $absolute = Join-Path $LauncherRoot $relative
    if (-not (Test-Path -LiteralPath $absolute -PathType Leaf)) {
      throw "Frozen build input is missing: $relative"
    }
    $actualSize = (Get-Item -LiteralPath $absolute).Length
    if ($actualSize -ne [long]$file.size) {
      throw "Frozen build input size mismatch: $relative expected=$($file.size) actual=$actualSize"
    }
    $actualHash = (Get-FileHash -LiteralPath $absolute -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($actualHash -ne [string]$file.sha256) {
      throw "Frozen build input hash mismatch: $relative expected=$($file.sha256) actual=$actualHash"
    }
    $lines.Add("$relative`:$($file.sha256)")
  }
  $text = [string]::Join("`n", $lines)
  $aggregate = Get-Sha256HexFromText -Text $text
  if ($manifest.aggregateSha256 -and $aggregate -ne [string]$manifest.aggregateSha256) {
    throw "Build freeze aggregate mismatch: expected=$($manifest.aggregateSha256) actual=$aggregate"
  }

  $externalFiles = @($manifest.externalFiles)
  if ($externalFiles.Count -lt 1) {
    throw "Build freeze manifest has no externalFiles entry for the companion mod artifact."
  }
  foreach ($externalFile in $externalFiles) {
    $externalRelative = ([string]$externalFile.path).Replace('\', '/')
    if ($externalRelative -notmatch '^\.\./companion-mod/build/libs/[^/]+\.jar$') {
      throw "Build freeze contains an unsupported external path: $externalRelative"
    }
    $externalAbsolute = [System.IO.Path]::GetFullPath((Join-Path $LauncherRoot $externalRelative))
    if (-not (Test-Path -LiteralPath $externalAbsolute -PathType Leaf)) {
      throw "External frozen build input is missing: $externalRelative"
    }
    $externalSize = (Get-Item -LiteralPath $externalAbsolute).Length
    if ($externalSize -ne [long]$externalFile.size) {
      throw "External frozen build input size mismatch: $externalRelative expected=$($externalFile.size) actual=$externalSize"
    }
    $externalHash = (Get-FileHash -LiteralPath $externalAbsolute -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($externalHash -ne [string]$externalFile.sha256) {
      throw "External frozen build input hash mismatch: $externalRelative expected=$($externalFile.sha256) actual=$externalHash"
    }
  }

  $payloadMarker = Join-Path $LauncherRoot 'resources\game\payload.json'
  if (-not (Test-Path -LiteralPath $payloadMarker -PathType Leaf)) {
    throw "Payload marker is missing: $payloadMarker"
  }
  $payload = Get-Content -LiteralPath $payloadMarker -Raw | ConvertFrom-Json
  $markerHash = (Get-FileHash -LiteralPath $payloadMarker -Algorithm SHA256).Hash.ToLowerInvariant()
  $payloadGameRoot = Join-Path $LauncherRoot 'resources\game\.minecraft'
  $payloadEntries = @(
    Get-ChildItem -LiteralPath $payloadGameRoot -Recurse -File |
      ForEach-Object {
        [pscustomobject]@{
          file = $_
          relative = $_.FullName.Substring($LauncherRoot.Length + 1).Replace('\', '/')
        }
      }
  )
  $payloadByPath = New-Object 'System.Collections.Generic.Dictionary[string,object]' ([System.StringComparer]::Ordinal)
  foreach ($payloadEntry in $payloadEntries) {
    if ($payloadByPath.ContainsKey($payloadEntry.relative)) {
      throw "Payload contains a duplicate relative path: $($payloadEntry.relative)"
    }
    $payloadByPath[$payloadEntry.relative] = $payloadEntry.file
  }
  $payloadOrderedPaths = @(
    Get-OrdinalSortedStrings -Values ([string[]]@(
      $payloadEntries | ForEach-Object { $_.relative }
    ))
  )
  $payloadActualBytes = [long](($payloadEntries | ForEach-Object { $_.file.Length } | Measure-Object -Sum).Sum)
  if ([int]$payload.files -ne $payloadEntries.Count) {
    throw "Payload marker file count does not match payload content: marker=$($payload.files) actual=$($payloadEntries.Count)"
  }
  if ([long]$payload.payloadBytes -ne $payloadActualBytes) {
    throw "Payload marker byte count does not match payload content: marker=$($payload.payloadBytes) actual=$payloadActualBytes"
  }
  $payloadGuardPath = Join-Path $payloadGameRoot 'versions\Clark\mods\chuyaguard-1.0.0.jar'
  if (-not (Test-Path -LiteralPath $payloadGuardPath -PathType Leaf)) {
    throw "Payload guard JAR is missing: $payloadGuardPath"
  }
  $payloadGuardHash = (Get-FileHash -LiteralPath $payloadGuardPath -Algorithm SHA256).Hash.ToLowerInvariant()
  if (([string]$payload.guardSha256).ToLowerInvariant() -ne $payloadGuardHash) {
    throw "Payload marker guard hash does not match payload guard JAR: marker=$($payload.guardSha256) actual=$payloadGuardHash"
  }
  $payloadFileSetLines = New-Object 'System.Collections.Generic.List[string]'
  foreach ($payloadRelative in $payloadOrderedPaths) {
    $payloadFile = $payloadByPath[$payloadRelative]
    if ($null -eq $payloadFile) {
      throw "Payload ordered verification lost a file: $payloadRelative"
    }
    $payloadFileHash = (Get-FileHash -LiteralPath $payloadFile.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    $payloadFileSetLines.Add("$payloadRelative`:$($payloadFile.Length)`:$payloadFileHash")
  }
  $payloadFileSetText = [string]::Join("`n", $payloadFileSetLines)
  $payloadFileSetSha256 = Get-Sha256HexFromText -Text $payloadFileSetText
  $payloadDigestText = "files=$([int]$payload.files)`nbytes=$([long]$payload.payloadBytes)`nmarkerSha256=$markerHash"
  $payloadDigestSha256 = Get-Sha256HexFromText -Text $payloadDigestText
  if ($null -ne $manifest.payloadDigest) {
    if ([int]$manifest.payloadDigest.files -ne [int]$payload.files) {
      throw "Build freeze payload file count mismatch: manifest=$($manifest.payloadDigest.files) marker=$($payload.files)"
    }
    if ([long]$manifest.payloadDigest.bytes -ne [long]$payload.payloadBytes) {
      throw "Build freeze payload byte count mismatch: manifest=$($manifest.payloadDigest.bytes) marker=$($payload.payloadBytes)"
    }
    if ([string]$manifest.payloadDigest.markerSha256 -ne $markerHash) {
      throw "Build freeze payload marker hash mismatch: manifest=$($manifest.payloadDigest.markerSha256) actual=$markerHash"
    }
    if ([string]$manifest.payloadDigest.guardSha256 -and [string]$manifest.payloadDigest.guardSha256 -ne $payloadGuardHash) {
      throw "Build freeze payload guard hash mismatch: manifest=$($manifest.payloadDigest.guardSha256) actual=$payloadGuardHash"
    }
    if ([string]$manifest.payloadDigest.fileSetSha256 -and [string]$manifest.payloadDigest.fileSetSha256 -ne $payloadFileSetSha256) {
      throw "Build freeze payload fileset hash mismatch: manifest=$($manifest.payloadDigest.fileSetSha256) actual=$payloadFileSetSha256"
    }
    if ([string]$manifest.payloadDigest.digestSha256 -and [string]$manifest.payloadDigest.digestSha256 -ne $payloadDigestSha256) {
      throw "Build freeze payload digest mismatch: manifest=$($manifest.payloadDigest.digestSha256) actual=$payloadDigestSha256"
    }
  }

  return [pscustomobject]@{
    manifest = $ManifestPath
    fileCount = $files.Count
    aggregateSha256 = $aggregate
    payloadDigest = [pscustomobject]@{
      files = [int]$payload.files
      bytes = [long]$payload.payloadBytes
      guardSha256 = $payloadGuardHash
      markerSha256 = $markerHash
      fileSetSha256 = $payloadFileSetSha256
      digestSha256 = $payloadDigestSha256
    }
    verifiedAt = (Get-Date).ToUniversalTime().ToString('o')
  }
}

function Resolve-ReleaseBackendUrl {
  param([string]$Value)
  $candidate = $Value.Trim()
  if (-not $candidate) {
    throw 'A production backend URL is required. Pass -BackendUrl https://your-real-backend.example.com. There is no default and no environment fallback.'
  }
  if ($candidate.EndsWith('/')) {
    $candidate = $candidate.TrimEnd('/')
  }
  $uri = $null
  if (-not [System.Uri]::TryCreate($candidate, [System.UriKind]::Absolute, [ref]$uri)) {
    throw "Backend URL is not an absolute URL: $candidate"
  }
  if ($uri.Scheme -notin @('http', 'https')) {
    throw "Backend URL must use http:// or https://: $candidate"
  }
  if ($uri.UserInfo -or $uri.Query -or $uri.Fragment) {
    throw "Backend URL must not contain credentials, query string, or fragment: $candidate"
  }
  if ($uri.Scheme -ne 'https') {
    if ($InternalAcceptance) {
      throw "Internal acceptance builds must use an https:// backend URL: $candidate"
    }
    if (-not $AllowInsecureHttp) {
      throw "Production builds require an https:// backend URL. http:// is blocked; use -AllowInsecureHttp only for an explicitly marked non-production test build: $candidate"
    }
  }
  if (Test-HostPolicyLoopbackOrUnspecified -HostName $uri.Host) {
    throw "Release backend URL must not point to localhost or a loopback address: $candidate"
  }
  if (-not $InternalAcceptance -and -not $AllowInsecureHttp -and $uri.Host -match '(^|\.)example\.(com|net|org)$') {
    throw "Release backend URL uses a placeholder example domain: $candidate. Use -InternalAcceptance only for a clearly marked non-production test build."
  }
  return $candidate
}

Push-Location $LauncherRoot
try {
  if (-not (Test-Path -LiteralPath $VerifyScript -PathType Leaf)) {
    throw "Missing payload verification script: $VerifyScript"
  }
  if (-not (Test-Path -LiteralPath (Join-Path $LauncherRoot 'package.json') -PathType Leaf)) {
    throw "Not a launcher project root: $LauncherRoot"
  }

  if (-not $ElectronDist) {
    $candidate = Join-Path $LauncherRoot 'node_modules\electron\dist'
    if (Test-Path -LiteralPath (Join-Path $candidate 'electron.exe') -PathType Leaf) {
      $ElectronDist = $candidate
    }
  }
  if (-not $ElectronDist -or -not (Test-Path -LiteralPath (Join-Path $ElectronDist 'electron.exe') -PathType Leaf)) {
    throw 'A complete local Electron distribution is required. Use -ElectronDist <directory containing electron.exe>.'
  }
  $ElectronDist = [System.IO.Path]::GetFullPath($ElectronDist)
  Write-Host "Electron distribution: $ElectronDist"
  Write-Host 'Network Electron downloads are intentionally avoided; the local electron.exe distribution is used.'

  if (-not $env:ELECTRON_BUILDER_BINARIES_MIRROR) {
    $env:ELECTRON_BUILDER_BINARIES_MIRROR = 'https://npmmirror.com/mirrors/electron-builder-binaries/'
  }
  Write-Host "electron-builder binaries mirror: $env:ELECTRON_BUILDER_BINARIES_MIRROR"

  if (-not $PSBoundParameters.ContainsKey('BackendUrl')) {
    throw 'Missing mandatory -BackendUrl parameter. Example: npm run build-release -- -BackendUrl https://launcher.example.com'
  }
  if ($InternalAcceptance -and $AllowInsecureHttp) {
    throw '-InternalAcceptance and -AllowInsecureHttp are mutually exclusive.'
  }
  $resolvedBackendUrl = Resolve-ReleaseBackendUrl -Value $BackendUrl
  $releaseChannel = if ($InternalAcceptance) {
    'internal-acceptance'
  } elseif ($AllowInsecureHttp) {
    'insecure-http-test'
  } else {
    'production'
  }
  $artifactName = if ($InternalAcceptance) {
    'ChuyaLauncher-INTERNAL-ACCEPTANCE-ROUND11-Setup-1.0.0.exe'
  } elseif ($AllowInsecureHttp) {
    'ChuyaLauncher-INSECURE-HTTP-ROUND11-Setup-1.0.0.exe'
  } else {
    'ChuyaLauncher-ROUND11-Setup-1.0.0.exe'
  }
  New-Item -ItemType Directory -Force -Path $RuntimeConfigDirectory | Out-Null
  $runtimeConfig = [ordered]@{
    backendUrl = $resolvedBackendUrl
    environment = 'production'
  }
  $runtimeConfigJson = $runtimeConfig | ConvertTo-Json
  [System.IO.File]::WriteAllText(
    $RuntimeConfigPath,
    $runtimeConfigJson,
    (New-Object System.Text.UTF8Encoding($false))
  )
  Write-Host "Managed backend URL: $resolvedBackendUrl"
  Write-Host "Runtime config: $RuntimeConfigPath"

  if ($ValidateConfigOnly) {
    Write-Host "Config validation: PASS (channel=$releaseChannel, backendUrl=$resolvedBackendUrl)"
    return
  }

  $sourceFreeze = Get-SourceFreezeInfo -ManifestPath (Join-Path $LauncherRoot 'test-results\src-freeze-manifest.json')
  Write-Host "Source freeze: $($sourceFreeze.fileCount) files, aggregate=$($sourceFreeze.aggregateSha256)"
  $buildFreeze = Get-BuildFreezeInfo -ManifestPath (Join-Path $LauncherRoot 'test-results\build-freeze-manifest.json')
  Write-Host "Build freeze: $($buildFreeze.fileCount) files, aggregate=$($buildFreeze.aggregateSha256), payload=$($buildFreeze.payloadDigest.files) files/$($buildFreeze.payloadDigest.bytes) bytes"
  if ($ValidateFreezeOnly) {
    Write-Host "Freeze validation: PASS (source=$($sourceFreeze.fileCount) files, build=$($buildFreeze.fileCount) files)"
    return
  }

  New-Item -ItemType Directory -Force -Path $OutputDirectory | Out-Null
  Clear-ReleaseArtifacts -Root $OutputDirectory
  $payloadReport = Join-Path $OutputDirectory 'payload-verification.json'
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $VerifyScript `
    -PayloadRoot $PayloadRoot `
    -OutputJson $payloadReport
  if ($LASTEXITCODE -ne 0) {
    throw "Payload verification failed with exit code $LASTEXITCODE"
  }

  if (-not $SkipTests) {
    $temporaryRoot = Join-Path $LauncherRoot '.packaging\test-temp'
    New-Item -ItemType Directory -Force -Path $temporaryRoot | Out-Null
    $previousTemp = $env:TEMP
    $previousTmp = $env:TMP
    $previousRealPayload = $env:CHUYA_REAL_PAYLOAD
    $previousJavaPath = $env:CHUYA_JAVA_PATH
    try {
      $env:TEMP = $temporaryRoot
      $env:TMP = $temporaryRoot
      if (-not $SkipRealPayloadTests -and (Test-Path -LiteralPath $RealPayload -PathType Container)) {
        $env:CHUYA_REAL_PAYLOAD = $RealPayload
        $env:CHUYA_JAVA_PATH = Resolve-RealPayloadJavaPath
        Write-Host "Real payload tests enabled: $RealPayload"
        Write-Host "Real payload Java: $env:CHUYA_JAVA_PATH"
      } else {
        Remove-Item Env:\CHUYA_REAL_PAYLOAD -ErrorAction SilentlyContinue
        Write-Host 'Real payload tests are not enabled for this build.'
      }
      Invoke-Checked -Label 'Unit and integration tests' -FilePath 'npm.cmd' -Arguments @('test')
    } finally {
      $env:TEMP = $previousTemp
      $env:TMP = $previousTmp
      if ($null -eq $previousRealPayload) {
        Remove-Item Env:\CHUYA_REAL_PAYLOAD -ErrorAction SilentlyContinue
      } else {
        $env:CHUYA_REAL_PAYLOAD = $previousRealPayload
      }
      if ($null -eq $previousJavaPath) {
        Remove-Item Env:\CHUYA_JAVA_PATH -ErrorAction SilentlyContinue
      } else {
        $env:CHUYA_JAVA_PATH = $previousJavaPath
      }
    }
  } else {
    Write-Host 'Tests skipped by explicit -SkipTests switch.'
  }

  Invoke-Checked -Label 'TypeScript typecheck' -FilePath 'npm.cmd' -Arguments @('run', 'typecheck')
  Invoke-Checked -Label 'Application build' -FilePath 'npm.cmd' -Arguments @('run', 'build')

  $rendererIndexPath = Join-Path $LauncherRoot 'out\renderer\index.html'
  if (-not (Test-Path -LiteralPath $rendererIndexPath -PathType Leaf)) {
    throw "Built renderer index.html is missing: $rendererIndexPath"
  }
  $rendererHtml = [System.IO.File]::ReadAllText(
    $rendererIndexPath,
    [System.Text.Encoding]::UTF8
  )
  $cspMetaMatch = [regex]::Match(
    $rendererHtml,
    '<meta[^>]+http-equiv="Content-Security-Policy"[^>]+>',
    [System.Text.RegularExpressions.RegexOptions]::IgnoreCase
  )
  if (-not $cspMetaMatch.Success) {
    throw "Built renderer is missing its Content-Security-Policy meta tag: $rendererIndexPath"
  }
  $cspContentMatch = [regex]::Match(
    $cspMetaMatch.Value,
    'content="([^"]*)"',
    [System.Text.RegularExpressions.RegexOptions]::IgnoreCase
  )
  if (-not $cspContentMatch.Success) {
    throw "Built renderer CSP meta tag has no readable content attribute: $($cspMetaMatch.Value)"
  }
  $cspContent = $cspContentMatch.Groups[1].Value
  if ($cspContent -match '(?i)localhost|127\.0\.0\.1|ws://|wss://|\[::1?\]') {
    throw "Built renderer CSP still permits a local development origin: $cspContent"
  }
  Write-Host "Renderer CSP: $cspContent"

  $expectedInstaller = Join-Path $OutputDirectory $artifactName

  $env:CSC_IDENTITY_AUTO_DISCOVERY = 'false'
  $builderCli = Join-Path $LauncherRoot 'node_modules\electron-builder\cli.js'
  if (-not (Test-Path -LiteralPath $builderCli -PathType Leaf)) {
    throw "electron-builder CLI is missing: $builderCli"
  }
  Invoke-Checked -Label 'Windows NSIS installer' -FilePath 'node.exe' -Arguments @(
    $builderCli,
    '--win',
    'nsis',
    '--x64',
    '--publish',
    'never',
    "--config.electronDist=$ElectronDist",
    "--config.win.artifactName=$artifactName",
    "--config.directories.output=$OutputDirectory"
  )

  if (-not (Test-Path -LiteralPath $expectedInstaller -PathType Leaf)) {
    throw "Installer was not produced at the expected path: $expectedInstaller"
  }
  $installer = Get-Item -LiteralPath $expectedInstaller
  if ($installer.Length -le 0) {
    throw "Installer has zero bytes: $expectedInstaller"
  }
  $installerHash = (Get-FileHash -LiteralPath $expectedInstaller -Algorithm SHA256).Hash

  $blockmap = $expectedInstaller + '.blockmap'
  $artifactFiles = @(
    $installer
    $(if (Test-Path -LiteralPath $blockmap -PathType Leaf) { Get-Item -LiteralPath $blockmap })
  )
  $checksumLines = foreach ($artifact in $artifactFiles) {
    $hash = (Get-FileHash -LiteralPath $artifact.FullName -Algorithm SHA256).Hash
    "$hash *$($artifact.Name)"
  }
  $checksums = Join-Path $OutputDirectory 'SHA256SUMS.txt'
  $checksumLines | Set-Content -LiteralPath $checksums -Encoding ASCII
  $artifactInventory = foreach ($artifact in $artifactFiles) {
    [pscustomobject]@{
      name = $artifact.Name
      path = $artifact.FullName
      bytes = $artifact.Length
      sha256 = (Get-FileHash -LiteralPath $artifact.FullName -Algorithm SHA256).Hash
      kind = $(if ($artifact.Extension -eq '.exe') { 'installer' } else { 'blockmap' })
    }
  }

  $payloadManifest = Join-Path $PayloadRoot 'payload.json'
  $payloadInfo = $(if (Test-Path -LiteralPath $payloadManifest -PathType Leaf) {
    Get-Content -LiteralPath $payloadManifest -Raw | ConvertFrom-Json
  } else {
    $null
  })
  $report = [pscustomobject]@{
    status = 'PASS'
    product = 'Chuya Launcher'
    version = '1.0.0'
    releaseChannel = $releaseChannel
    productionReady = (-not ($InternalAcceptance -or $AllowInsecureHttp))
    warning = $(if ($InternalAcceptance) {
      'NOT FOR PRODUCTION: internal acceptance build with a placeholder backend URL. Do not distribute to players.'
    } elseif ($AllowInsecureHttp) {
      'NOT FOR PRODUCTION: explicit insecure HTTP test build. Do not distribute to players.'
    } else {
      $null
    })
    builtAt = (Get-Date).ToUniversalTime().ToString('o')
    installer = [pscustomobject]@{
      path = $installer.FullName
      bytes = $installer.Length
      sha256 = $installerHash
    }
    payload = $payloadInfo
    backendUrl = $resolvedBackendUrl
    checksums = $checksums
    artifacts = $artifactInventory
    sourceFreeze = $sourceFreeze
    buildFreeze = $buildFreeze
    electronDist = $ElectronDist
    codeSigning = 'not configured; unsigned private build'
  }
  $reportPath = Join-Path $OutputDirectory 'release-report.json'
  $reportJson = $report | ConvertTo-Json -Depth 8
  [System.IO.File]::WriteAllText($reportPath, $reportJson, (New-Object System.Text.UTF8Encoding($false)))

  if ($InternalAcceptance -or $AllowInsecureHttp) {
    $warningPath = Join-Path $OutputDirectory 'NOT-FOR-PRODUCTION.txt'
    $warningText = @(
      'NOT FOR PRODUCTION'
      ''
      $(if ($InternalAcceptance) {
        'This is an internal acceptance build of the Chuya Launcher with a placeholder backend URL.'
      } else {
        'This is an explicit insecure HTTP test build of the Chuya Launcher.'
      })
      'It must not be distributed to players.'
      ''
      "Installer: $($installer.FullName)"
      "SHA256:    $installerHash"
      "Backend:   $resolvedBackendUrl"
      ''
      'Rebuild a production installer with a real HTTPS backend URL and without -InternalAcceptance.'
    ) -join "`r`n"
    [System.IO.File]::WriteAllText($warningPath, $warningText, (New-Object System.Text.UTF8Encoding($false)))
  }

  Remove-DirectoryInside -Path (Join-Path $OutputDirectory 'win-unpacked') -Root $OutputDirectory
  Remove-FileInside -Path (Join-Path $OutputDirectory 'builder-debug.yml') -Root $OutputDirectory
  Get-ChildItem -LiteralPath $OutputDirectory -File -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -match '^.*\.nsis\.7z$' } |
    ForEach-Object { Remove-FileInside -Path $_.FullName -Root $OutputDirectory }

  Write-Host ''
  Write-Host '=== Release complete ==='
  Write-Host "Installer: $($installer.FullName)"
  Write-Host ("Size:      {0:N0} bytes ({1:N2} GiB)" -f $installer.Length, ($installer.Length / 1GB))
  Write-Host "SHA256:    $installerHash"
  Write-Host "Checksums: $checksums"
  Write-Host "Report:    $reportPath"
  Write-Host "Channel:   $releaseChannel"
  if ($InternalAcceptance -or $AllowInsecureHttp) {
    Write-Host 'WARNING:   NOT FOR PRODUCTION - placeholder backend URL'
  }
} finally {
  if ($null -ne $RuntimeConfigPreviousBytes) {
    [System.IO.File]::WriteAllBytes($RuntimeConfigPath, [byte[]]$RuntimeConfigPreviousBytes)
  } elseif (Test-Path -LiteralPath $RuntimeConfigPath -PathType Leaf) {
    Remove-Item -LiteralPath $RuntimeConfigPath -Force -ErrorAction SilentlyContinue
  }
  Pop-Location
}
