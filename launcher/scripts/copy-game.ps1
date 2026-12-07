param(
  [string]$Source = (Join-Path (Split-Path (Split-Path $PSScriptRoot -Parent) -Parent) '..\Clark\.minecraft'),
  [string]$Destination = (Join-Path $PSScriptRoot '..\resources\game\.minecraft'),
  [string]$CompanionMod = (Join-Path $PSScriptRoot '..\..\companion-mod\build\libs\chuyaguard-1.0.0.jar'),
  [switch]$Force
)

$ErrorActionPreference = 'Stop'
if ($PSVersionTable.PSEdition -eq 'Desktop') {
  $userModules = Join-Path $HOME 'Documents\WindowsPowerShell\Modules'
  $machineModules = Join-Path $env:ProgramFiles 'WindowsPowerShell\Modules'
  $systemModules = Join-Path $env:SystemRoot 'system32\WindowsPowerShell\v1.0\Modules'
  $env:PSModulePath = "$userModules;$machineModules;$systemModules"
}
$Source = [System.IO.Path]::GetFullPath($Source)
$Destination = [System.IO.Path]::GetFullPath($Destination)
$CompanionMod = [System.IO.Path]::GetFullPath($CompanionMod)
$payloadRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\resources\game'))
$authlib = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\resources\authlib-injector.jar'))
. (Join-Path $PSScriptRoot 'xmp-cleanup.ps1')

if (-not (Test-Path -LiteralPath (Join-Path $Source 'versions') -PathType Container)) {
  throw "Source is not a .minecraft directory (missing versions): $Source"
}

if (-not $Destination.StartsWith($payloadRoot, [System.StringComparison]::OrdinalIgnoreCase)) {
  throw "Destination must stay inside the launcher payload directory: $payloadRoot"
}

if ($Source.Equals($Destination, [System.StringComparison]::OrdinalIgnoreCase)) {
  throw 'Source and destination must be different directories.'
}

if ((Test-Path -LiteralPath $Destination) -and -not $Force) {
  throw "Destination already exists: $Destination. Pass -Force to refresh it."
}

$requiredFiles = @(
  'versions\Clark\Clark.json',
  'versions\Clark\Clark.jar',
  'assets\indexes\17.json'
)
foreach ($relative in $requiredFiles) {
  $required = Join-Path $Source $relative
  if (-not (Test-Path -LiteralPath $required -PathType Leaf)) {
    throw "Required Minecraft file is missing: $required"
  }
}
if (-not (Test-Path -LiteralPath (Join-Path $Source 'libraries') -PathType Container)) {
  throw "Required Minecraft libraries directory is missing: $(Join-Path $Source 'libraries')"
}
if (-not (Test-Path -LiteralPath $CompanionMod -PathType Leaf)) {
  throw "Companion mod JAR is missing: $CompanionMod. Build companion-mod first."
}
if (-not (Test-Path -LiteralPath $authlib -PathType Leaf)) {
  throw "authlib-injector.jar is missing: $authlib"
}

Add-Type -AssemblyName System.IO.Compression.FileSystem
$modArchive = [System.IO.Compression.ZipFile]::OpenRead($CompanionMod)
try {
  if (-not ($modArchive.Entries.FullName -contains 'META-INF/neoforge.mods.toml')) {
    throw "Companion mod JAR is not a NeoForge mod: $CompanionMod"
  }
} finally {
  $modArchive.Dispose()
}

$sourceBytes = (Get-ChildItem -LiteralPath $Source -Recurse -File | Measure-Object -Property Length -Sum).Sum
$versions = Get-ChildItem -LiteralPath (Join-Path $Source 'versions') -Directory | Select-Object -ExpandProperty Name
$sourceMods = (Get-ChildItem -LiteralPath (Join-Path $Source 'versions\Clark\mods') -File -Filter *.jar -ErrorAction SilentlyContinue | Measure-Object).Count
if ($sourceMods -lt 200) {
  throw "Clark mods directory looks incomplete: expected at least 200 JARs, found $sourceMods."
}

Write-Host "[copy-game] Source:      $Source"
Write-Host "[copy-game] Destination: $Destination"
Write-Host ("[copy-game] Size:        {0:N2} GB" -f ($sourceBytes / 1GB))
Write-Host "[copy-game] Versions:    $($versions -join ', ')"
Write-Host "[copy-game] Clark mods:  $sourceMods JARs"
Write-Host "[copy-game] Guard mod:   $CompanionMod"

New-Item -ItemType Directory -Force -Path (Split-Path -Parent $Destination) | Out-Null
if ((Test-Path -LiteralPath $Destination) -and $Force) {
  Write-Host "[copy-game] Refreshing the managed payload directory."
  Remove-Item -LiteralPath $Destination -Recurse -Force
}

$excludedDirectories = @(
  'PCL',
  'versions\Clark\PCL',
  'logs',
  'crash-reports',
  'screenshots',
  'backups',
  'saves',
  'versions\Clark\logs',
  'versions\Clark\crash-reports',
  'versions\Clark\screenshots',
  'versions\Clark\backups',
  'versions\Clark\saves'
) | ForEach-Object { Join-Path $Source $_ } | Where-Object {
  Test-Path -LiteralPath $_ -PathType Container
}

$excludedFiles = @(
  'PCL.ini',
  'launcher_profiles.json',
  'servers.dat',
  'Clark betav0.1.jar',
  'Clark betav0.1.json'
)

$arguments = @(
  $Source,
  $Destination,
  '/E',
  '/R:2',
  '/W:2',
  '/NFL',
  '/NDL',
  '/NJH',
  '/NJS',
  '/NP',
  '/MT:8'
)

if ($excludedDirectories.Count -gt 0) {
  $arguments += '/XD'
  $arguments += $excludedDirectories
}
$arguments += '/XF'
$arguments += $excludedFiles

& robocopy.exe @arguments
$robocopyCode = $LASTEXITCODE
if ($robocopyCode -ge 8) {
  throw "robocopy failed with exit code $robocopyCode"
}

$destinationMods = Join-Path $Destination 'versions\Clark\mods'
New-Item -ItemType Directory -Force -Path $destinationMods | Out-Null
$destinationMod = Join-Path $destinationMods 'chuyaguard-1.0.0.jar'
Copy-Item -LiteralPath $CompanionMod -Destination $destinationMod -Force

$guardCopies = @(Get-ChildItem -LiteralPath $Destination -Recurse -File -Filter 'chuyaguard*.jar')
if ($guardCopies.Count -ne 1) {
  throw "Expected exactly one chuyaguard JAR in the payload, found $($guardCopies.Count)."
}

$requiredDestinationFiles = @(
  'versions\Clark\Clark.json',
  'versions\Clark\Clark.jar',
  'versions\Clark\mods\chuyaguard-1.0.0.jar',
  'assets\indexes\17.json'
)
foreach ($relative in $requiredDestinationFiles) {
  $required = Join-Path $Destination $relative
  if (-not (Test-Path -LiteralPath $required -PathType Leaf)) {
    throw "Payload verification failed; missing $required"
  }
}

$xmpCleanup = Invoke-PayloadXmpCleanup -GameRoot $Destination
Write-Host ("[copy-game] XMP cleanup: {0} file(s), {1} zip entr(ies), {2} error(s)" -f `
  $xmpCleanup.cleanedFiles.Count, $xmpCleanup.cleanedZipEntries.Count, $xmpCleanup.errors.Count)
if ($xmpCleanup.errors.Count -gt 0) {
  throw "XMP creator-path cleanup failed: $($xmpCleanup.errors -join '; ')"
}
$remainingCreatorPaths = @(Get-PayloadCreatorPathHits -GameRoot $Destination)
if ($remainingCreatorPaths.Count -gt 0) {
  throw "Payload still contains creator absolute paths after cleanup: $(($remainingCreatorPaths | ForEach-Object { $_.path }) -join '; ')"
}

$payloadFiles = @(Get-ChildItem -LiteralPath $Destination -Recurse -File)
$payloadBytes = ($payloadFiles | Measure-Object -Property Length -Sum).Sum
$payloadMods = (Get-ChildItem -LiteralPath $destinationMods -File -Filter *.jar | Measure-Object).Count
$guardHash = (Get-FileHash -LiteralPath $destinationMod -Algorithm SHA256).Hash

$marker = Join-Path (Split-Path -Parent $Destination) 'payload.json'
$relativeExcludedDirectories = @($excludedDirectories | ForEach-Object {
  $_.Substring($Source.Length).TrimStart('\')
})
$markerData = [ordered]@{
  source = 'Clark/.minecraft'
  copiedAt = (Get-Date).ToUniversalTime().ToString('o')
  sourceBytes = $sourceBytes
  payloadBytes = $payloadBytes
  files = $payloadFiles.Count
  versions = @($versions)
  clarkMods = $payloadMods
  guardJar = 'versions/Clark/mods/chuyaguard-1.0.0.jar'
  guardSha256 = $guardHash
  authlibInjector = 'resources/authlib-injector.jar'
  excluded = @{
    directories = @($relativeExcludedDirectories)
    files = @($excludedFiles)
  }
}
$markerJson = $markerData | ConvertTo-Json -Depth 4
[System.IO.File]::WriteAllText($marker, $markerJson, (New-Object System.Text.UTF8Encoding($false)))

Write-Host ("[copy-game] Payload:     {0:N2} GB, {1:N0} files" -f ($payloadBytes / 1GB), $payloadFiles.Count)
Write-Host "[copy-game] Clark mods:  $payloadMods JARs"
Write-Host "[copy-game] Guard SHA256: $guardHash"
Write-Host "[copy-game] Completed. Marker: $marker"
