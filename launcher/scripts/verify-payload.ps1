param(
  [string]$PayloadRoot = (Join-Path $PSScriptRoot '..\resources\game'),
  [string]$ExpectedGuardSha256 = '',
  [string]$OutputJson = ''
)

$ErrorActionPreference = 'Stop'
if ($PSVersionTable.PSEdition -eq 'Desktop') {
  $userModules = Join-Path $HOME 'Documents\WindowsPowerShell\Modules'
  $machineModules = Join-Path $env:ProgramFiles 'WindowsPowerShell\Modules'
  $systemModules = Join-Path $env:SystemRoot 'system32\WindowsPowerShell\v1.0\Modules'
  $env:PSModulePath = "$userModules;$machineModules;$systemModules"
}
$PayloadRoot = [System.IO.Path]::GetFullPath($PayloadRoot)
$GameRoot = Join-Path $PayloadRoot '.minecraft'
$MarkerPath = Join-Path $PayloadRoot 'payload.json'
$AuthlibPath = Join-Path $PSScriptRoot '..\resources\authlib-injector.jar'
$script:Failures = New-Object 'System.Collections.Generic.List[string]'
$script:Checks = New-Object 'System.Collections.Generic.List[object]'
. (Join-Path $PSScriptRoot 'xmp-cleanup.ps1')

function Write-Check {
  param(
    [Parameter(Mandatory = $true)][string]$Name,
    [Parameter(Mandatory = $true)][bool]$Passed,
    [Parameter(Mandatory = $true)][string]$Evidence
  )

  $state = if ($Passed) { 'PASS' } else { 'FAIL' }
  Write-Host ("[{0}] {1}: {2}" -f $state, $Name, $Evidence)
  $script:Checks.Add([pscustomobject]@{
    name = $Name
    status = $state
    evidence = $Evidence
  })
  if (-not $Passed) {
    $script:Failures.Add("$Name`: $Evidence")
  }
}

function Test-File {
  param([string]$Name, [string]$Path)
  $exists = Test-Path -LiteralPath $Path -PathType Leaf
  $length = if ($exists) { (Get-Item -LiteralPath $Path).Length } else { 0 }
  Write-Check -Name $Name -Passed ($exists -and $length -gt 0) -Evidence "$Path ($length bytes)"
  return $exists
}

function Test-Directory {
  param([string]$Name, [string]$Path)
  $exists = Test-Path -LiteralPath $Path -PathType Container
  Write-Check -Name $Name -Passed $exists -Evidence $Path
  return $exists
}

function Assert-Jar {
  param([string]$Name, [string]$Path)
  if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) {
    Write-Check -Name $Name -Passed $false -Evidence "missing: $Path"
    return
  }
  try {
    $archive = [System.IO.Compression.ZipFile]::OpenRead($Path)
    try {
      $count = @($archive.Entries).Count
    } finally {
      $archive.Dispose()
    }
    Write-Check -Name $Name -Passed ($count -gt 0) -Evidence "$Path ($count ZIP entries)"
  } catch {
    Write-Check -Name $Name -Passed $false -Evidence "$Path is not a readable JAR/ZIP: $($_.Exception.Message)"
  }
}

function Read-ZipEntryText {
  param([string]$Path, [string]$EntryName)
  $archive = [System.IO.Compression.ZipFile]::OpenRead($Path)
  try {
    $entry = $archive.GetEntry($EntryName)
    if ($null -eq $entry) {
      return $null
    }
    $reader = New-Object System.IO.StreamReader($entry.Open())
    try {
      return $reader.ReadToEnd()
    } finally {
      $reader.Dispose()
    }
  } finally {
    $archive.Dispose()
  }
}

Add-Type -AssemblyName System.IO.Compression.FileSystem

Write-Host '=== Chuya payload verification ==='
Write-Host "Payload root: $PayloadRoot"
Write-Host "Game root:    $GameRoot"
Write-Host ''

$rootExists = Test-Directory -Name 'payload-root' -Path $PayloadRoot
$gameExists = Test-Directory -Name 'game-root' -Path $GameRoot
if (-not $rootExists -or -not $gameExists) {
  Write-Host 'Payload layout is missing; stopping before content checks.'
  exit 1
}

$marker = $null
if (Test-File -Name 'payload-marker' -Path $MarkerPath) {
  $markerBytes = [System.IO.File]::ReadAllBytes($MarkerPath)
  $markerHasBom = (
    $markerBytes.Length -ge 3 -and
    $markerBytes[0] -eq 0xEF -and
    $markerBytes[1] -eq 0xBB -and
    $markerBytes[2] -eq 0xBF
  )
  Write-Check -Name 'payload-marker-utf8-no-bom' -Passed (-not $markerHasBom) -Evidence (
    "bytes=$($markerBytes.Length), first3=$(if ($markerBytes.Length -ge 3) { ($markerBytes[0..2] | ForEach-Object { $_.ToString('X2') }) -join ' ' } else { 'short' }), hasBom=$markerHasBom"
  )
  $markerRaw = Get-Content -LiteralPath $MarkerPath -Raw
  try {
    $marker = $markerRaw | ConvertFrom-Json
    Write-Check -Name 'payload-marker-json' -Passed $true -Evidence $MarkerPath
  } catch {
    Write-Check -Name 'payload-marker-json' -Passed $false -Evidence $_.Exception.Message
  }
}

$requiredFiles = @(
  'versions\Clark\Clark.json',
  'versions\Clark\Clark.jar',
  'versions\Clark\mods\chuyaguard-1.0.0.jar',
  'assets\indexes\17.json'
)
foreach ($relative in $requiredFiles) {
  Test-File -Name "required-file:$relative" -Path (Join-Path $GameRoot $relative) | Out-Null
}
Test-Directory -Name 'required-directory:libraries' -Path (Join-Path $GameRoot 'libraries') | Out-Null
Test-Directory -Name 'required-directory:assets' -Path (Join-Path $GameRoot 'assets') | Out-Null

$clarkJsonPath = Join-Path $GameRoot 'versions\Clark\Clark.json'
$clark = $null
if (Test-Path -LiteralPath $clarkJsonPath -PathType Leaf) {
  try {
    $clark = Get-Content -LiteralPath $clarkJsonPath -Raw | ConvertFrom-Json
    $clarkId = [string]$clark.id
    $mainClass = [string]$clark.mainClass
    $assetId = [string]$clark.assetIndex.id
    $libraryCount = @($clark.libraries).Count
    Write-Check -Name 'clark-json-contract' -Passed (
      $clarkId -eq 'Clark' -and
      -not [string]::IsNullOrWhiteSpace($mainClass) -and
      -not [string]::IsNullOrWhiteSpace($assetId) -and
      $libraryCount -gt 0
    ) -Evidence "id=$clarkId mainClass=$mainClass assetIndex=$assetId libraries=$libraryCount"
    Write-Check -Name 'clark-asset-index' -Passed (
      Test-Path -LiteralPath (Join-Path $GameRoot ("assets\indexes\{0}.json" -f $assetId)) -PathType Leaf
    ) -Evidence "assets/indexes/$assetId.json"
  } catch {
    Write-Check -Name 'clark-json-contract' -Passed $false -Evidence $_.Exception.Message
  }
}

Assert-Jar -Name 'clark-client-jar' -Path (Join-Path $GameRoot 'versions\Clark\Clark.jar')
Assert-Jar -Name 'authlib-injector-jar' -Path ([System.IO.Path]::GetFullPath($AuthlibPath))

$authlibManifest = $null
$authlibFullPath = [System.IO.Path]::GetFullPath($AuthlibPath)
if (Test-Path -LiteralPath $authlibFullPath -PathType Leaf) {
  try {
    $authlibManifest = Read-ZipEntryText -Path $authlibFullPath -EntryName 'META-INF/MANIFEST.MF'
  } catch {
    $authlibManifest = $null
  }
}
Write-Check -Name 'authlib-injector-contract' -Passed (
  $null -ne $authlibManifest -and
  $authlibManifest -match '(?m)^Implementation-Title:\s*authlib-injector\s*$' -and
  $authlibManifest -match '(?m)^Premain-Class:\s*moe\.yushi\.authlibinjector\.Premain\s*$'
) -Evidence 'META-INF/MANIFEST.MF Premain-Class and Implementation-Title'

$guardPath = Join-Path $GameRoot 'versions\Clark\mods\chuyaguard-1.0.0.jar'
Assert-Jar -Name 'guard-jar' -Path $guardPath
if (Test-Path -LiteralPath $guardPath -PathType Leaf) {
  $guardHash = (Get-FileHash -LiteralPath $guardPath -Algorithm SHA256).Hash.ToUpperInvariant()
  $expected = if ($ExpectedGuardSha256) {
    $ExpectedGuardSha256.ToUpperInvariant()
  } elseif ($null -ne $marker -and $marker.guardSha256) {
    ([string]$marker.guardSha256).ToUpperInvariant()
  } else {
    ''
  }
  Write-Check -Name 'guard-sha256' -Passed ($guardHash -eq $expected) -Evidence "actual=$guardHash expected=$expected"
  $companionGuardPath = Join-Path (Split-Path (Split-Path $PSScriptRoot -Parent) -Parent) 'companion-mod\build\libs\chuyaguard-1.0.0.jar'
  if (Test-Path -LiteralPath $companionGuardPath -PathType Leaf) {
    $companionGuardHash = (Get-FileHash -LiteralPath $companionGuardPath -Algorithm SHA256).Hash.ToUpperInvariant()
    Write-Check -Name 'guard-matches-companion-build' -Passed ($companionGuardHash -eq $guardHash) -Evidence (
      "payload=$guardHash companion=$companionGuardHash path=$companionGuardPath"
    )
  } else {
    Write-Check -Name 'guard-matches-companion-build' -Passed $false -Evidence "missing: $companionGuardPath"
  }

  try {
    $modsToml = Read-ZipEntryText -Path $guardPath -EntryName 'META-INF/neoforge.mods.toml'
    $packMeta = Read-ZipEntryText -Path $guardPath -EntryName 'pack.mcmeta'
    Write-Check -Name 'guard-neoforge-metadata' -Passed (
      $null -ne $modsToml -and
      $modsToml -match 'modId\s*=\s*"chuyaguard"' -and
      $modsToml -match 'versionRange\s*=\s*"\[1\.21\.1\]"' -and
      $null -ne $packMeta
    ) -Evidence 'neoforge.mods.toml modId/versionRange and pack.mcmeta'
  } catch {
    Write-Check -Name 'guard-neoforge-metadata' -Passed $false -Evidence $_.Exception.Message
  }
}

$guardCopies = @(Get-ChildItem -LiteralPath $GameRoot -Recurse -File -Filter 'chuyaguard*.jar')
Write-Check -Name 'guard-single-copy' -Passed ($guardCopies.Count -eq 1) -Evidence ($guardCopies.FullName -join '; ')

$modsDir = Join-Path $GameRoot 'versions\Clark\mods'
$modJars = @()
if (Test-Path -LiteralPath $modsDir -PathType Container) {
  $modJars = @(Get-ChildItem -LiteralPath $modsDir -File -Filter '*.jar')
}
Write-Check -Name 'clark-mod-count' -Passed ($modJars.Count -ge 200) -Evidence "$($modJars.Count) JARs (minimum 200)"

$invalidJars = New-Object 'System.Collections.Generic.List[string]'
foreach ($jar in $modJars) {
  try {
    $archive = [System.IO.Compression.ZipFile]::OpenRead($jar.FullName)
    try {
      if (@($archive.Entries).Count -eq 0) {
        $invalidJars.Add("$($jar.Name): empty ZIP")
      }
    } finally {
      $archive.Dispose()
    }
  } catch {
    $invalidJars.Add("$($jar.Name): $($_.Exception.Message)")
  }
}
Write-Check -Name 'clark-mod-jars-readable' -Passed ($invalidJars.Count -eq 0) -Evidence (
  $(if ($invalidJars.Count -eq 0) { "all $($modJars.Count) JARs readable" } else { $invalidJars -join '; ' })
)

$files = @(Get-ChildItem -LiteralPath $GameRoot -Recurse -File)
$bytes = ($files | Measure-Object -Property Length -Sum).Sum
Write-Check -Name 'payload-file-count' -Passed ($files.Count -ge 14000) -Evidence "$($files.Count) files (minimum 14000)"
Write-Check -Name 'payload-byte-count' -Passed ($bytes -ge 2000000000) -Evidence "$bytes bytes (minimum 2,000,000,000)"

$nativeJars = @($files | Where-Object { $_.Name -match 'natives-windows.*\.jar$' })
$nativeDllEntries = 0
$invalidNativeJars = New-Object 'System.Collections.Generic.List[string]'
foreach ($jar in $nativeJars) {
  try {
    $archive = [System.IO.Compression.ZipFile]::OpenRead($jar.FullName)
    try {
      $nativeDllEntries += @($archive.Entries | Where-Object { $_.FullName -match '\.dll$' }).Count
    } finally {
      $archive.Dispose()
    }
  } catch {
    $invalidNativeJars.Add("$($jar.FullName): $($_.Exception.Message)")
  }
}
Write-Check -Name 'native-windows-artifacts' -Passed (
  $nativeJars.Count -ge 1 -and $nativeDllEntries -ge 1 -and $invalidNativeJars.Count -eq 0
) -Evidence "$($nativeJars.Count) native JARs, $nativeDllEntries DLL entries, $($invalidNativeJars.Count) invalid"

$forbiddenNames = @(
  'PCL.ini',
  'launcher_profiles.json',
  'servers.dat',
  'Clark betav0.1.jar',
  'Clark betav0.1.json'
)
$forbiddenFound = New-Object 'System.Collections.Generic.List[string]'
foreach ($name in $forbiddenNames) {
  $matches = @($files | Where-Object { $_.Name -ieq $name })
  foreach ($match in $matches) {
    $forbiddenFound.Add($match.FullName)
  }
}
$pclDirs = @(Get-ChildItem -LiteralPath $GameRoot -Recurse -Directory | Where-Object { $_.Name -ieq 'PCL' })
foreach ($dir in $pclDirs) {
  $forbiddenFound.Add($dir.FullName)
}
Write-Check -Name 'no-pcl-private-artifacts' -Passed ($forbiddenFound.Count -eq 0) -Evidence (
  $(if ($forbiddenFound.Count -eq 0) { 'none' } else { $forbiddenFound -join '; ' })
)

$xmpFiles = @(Get-ChildItem -LiteralPath $GameRoot -Recurse -File -Filter '*.xmp' -ErrorAction SilentlyContinue)
$creatorPathHits = @(Get-PayloadCreatorPathHits -GameRoot $GameRoot)
Write-Check -Name 'payload-xmp-no-creator-absolute-paths' -Passed ($creatorPathHits.Count -eq 0) -Evidence (
  $(if ($creatorPathHits.Count -eq 0) {
    "$($xmpFiles.Count) XMP files scanned; 0 creator absolute paths"
  } else {
    ($creatorPathHits | ForEach-Object { "$($_.path) :: $($_.sample)" }) -join '; '
  })
)

if ($null -ne $marker) {
  $markerFailures = New-Object 'System.Collections.Generic.List[string]'
  if ([int]$marker.files -ne $files.Count) {
    $markerFailures.Add("files marker=$($marker.files) actual=$($files.Count)")
  }
  if ([long]$marker.payloadBytes -ne [long]$bytes) {
    $markerFailures.Add("payloadBytes marker=$($marker.payloadBytes) actual=$bytes")
  }
  if ([int]$marker.clarkMods -ne $modJars.Count) {
    $markerFailures.Add("clarkMods marker=$($marker.clarkMods) actual=$($modJars.Count)")
  }
  if ([string]$marker.guardSha256 -ne $expected) {
    $markerFailures.Add("guardSha256 marker=$($marker.guardSha256) expected=$expected")
  }
  if ($null -eq $marker.excluded -or $null -eq $marker.excluded.directories -or -not ($marker.excluded.directories -is [System.Array])) {
    $markerFailures.Add('excluded.directories must be a JSON array')
  }
  if ($null -eq $marker.versions -or -not (@($marker.versions) -contains 'Clark')) {
    $markerFailures.Add('versions must include Clark')
  }
  Write-Check -Name 'payload-marker-matches-content' -Passed ($markerFailures.Count -eq 0) -Evidence (
    $(if ($markerFailures.Count -eq 0) { "files=$($files.Count) bytes=$bytes mods=$($modJars.Count)" } else { $markerFailures -join '; ' })
  )

  $markerRaw = Get-Content -LiteralPath $MarkerPath -Raw
  $rawDrivePath = $markerRaw -match '[A-Za-z]:\\\\'
  $rawFileUri = $markerRaw -match '(?i)file://'
  $rawUncPath = $markerRaw -match '\\\\\\\\[^\\\\]'
  $markerStringLeaves = New-Object 'System.Collections.Generic.List[string]'
  $collectStrings = {
    param($value)
    if ($null -eq $value) { return }
    if ($value -is [string]) {
      $markerStringLeaves.Add($value)
      return
    }
    if ($value -is [System.Collections.IEnumerable] -and -not ($value -is [string])) {
      foreach ($item in $value) { & $collectStrings $item }
      return
    }
    if ($value -is [pscustomobject]) {
      foreach ($property in $value.PSObject.Properties) { & $collectStrings $property.Value }
    }
  }
  & $collectStrings $marker
  $absoluteValueHits = New-Object 'System.Collections.Generic.List[string]'
  foreach ($leaf in $markerStringLeaves) {
    if ($leaf -match '[A-Za-z]:[\\/]' -or $leaf -match '(?i)file://' -or $leaf -match '^\\\\[^\\]+\\') {
      $absoluteValueHits.Add($leaf)
    }
  }
  Write-Check -Name 'payload-marker-no-absolute-paths' -Passed (
    -not $rawDrivePath -and -not $rawFileUri -and -not $rawUncPath -and $absoluteValueHits.Count -eq 0
  ) -Evidence (
    "rawDrive=$rawDrivePath rawFileUri=$rawFileUri rawUnc=$rawUncPath valueHits=$($absoluteValueHits -join '; ')"
  )
  $legacyFieldFailures = New-Object 'System.Collections.Generic.List[string]'
  foreach ($fieldName in @('source', 'guardJar', 'authlibInjector')) {
    $fieldValue = [string]$marker.$fieldName
    if ($fieldValue -and ($fieldValue -match '[A-Za-z]:[\\/]' -or $fieldValue -match '^\\\\[^\\]+\\' -or $fieldValue -match '(?i)file://')) {
      $legacyFieldFailures.Add("$fieldName=$fieldValue")
    }
  }
  Write-Check -Name 'payload-marker-relative-provenance' -Passed ($legacyFieldFailures.Count -eq 0) -Evidence (
    $(if ($legacyFieldFailures.Count -eq 0) { "source=$($marker.source) guardJar=$($marker.guardJar) authlibInjector=$($marker.authlibInjector)" } else { $legacyFieldFailures -join '; ' })
  )
}

$summary = [pscustomobject]@{
  payloadRoot = $PayloadRoot
  gameRoot = $GameRoot
  files = $files.Count
  bytes = [long]$bytes
  mods = $modJars.Count
  guardSha256 = $(if (Test-Path -LiteralPath $guardPath -PathType Leaf) { (Get-FileHash -LiteralPath $guardPath -Algorithm SHA256).Hash } else { $null })
  checks = $script:Checks.Count
  failures = $script:Failures.Count
  generatedAt = (Get-Date).ToUniversalTime().ToString('o')
  status = $(if ($script:Failures.Count -eq 0) { 'PASS' } else { 'FAIL' })
}

Write-Host ''
Write-Host ("Verification result: {0} ({1} checks, {2} failures)" -f $summary.status, $summary.checks, $summary.failures)
if ($OutputJson) {
  $resolvedOutput = [System.IO.Path]::GetFullPath($OutputJson)
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $resolvedOutput) | Out-Null
  $summaryJson = $summary | ConvertTo-Json -Depth 5
  [System.IO.File]::WriteAllText($resolvedOutput, $summaryJson, (New-Object System.Text.UTF8Encoding($false)))
  Write-Host "Report: $resolvedOutput"
}

if ($script:Failures.Count -gt 0) {
  Write-Host ''
  Write-Host 'Failures:'
  foreach ($failure in $script:Failures) {
    Write-Host " - $failure"
  }
  exit 1
}

exit 0
