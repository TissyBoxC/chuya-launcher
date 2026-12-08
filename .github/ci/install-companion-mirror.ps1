param(
  [string]$CacheDirectory = (Join-Path $env:RUNNER_TEMP 'companion-mirror-cache')
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$archive = "$CacheDirectory.zip"
if (-not (Test-Path -LiteralPath $archive -PathType Leaf)) {
  throw "缺少离线镜像：$archive"
}

$target = Join-Path $env:RUNNER_TEMP 'companion-mirror'
if (Test-Path -LiteralPath $target) {
  Remove-Item -LiteralPath $target -Recurse -Force
}

Expand-Archive -LiteralPath $archive -DestinationPath $target -Force

$mirror = Join-Path $target 'm2'
if (-not (Test-Path -LiteralPath $mirror -PathType Container)) {
  throw "离线镜像解压后缺少 m2 目录：$mirror"
}

$required = @(
  'net/neoforged/moddev-gradle/2.0.149/moddev-gradle-2.0.149.jar',
  'net/neoforged/neoform-runtime/2.0.31/neoform-runtime-2.0.31.pom',
  'net/neoforged/neoforge/21.1.268/neoforge-21.1.268.pom',
  'net/neoforged/minecraft-dependencies/1.21.1/minecraft-dependencies-1.21.1.module'
)

foreach ($relative in $required) {
  $file = Join-Path $mirror $relative
  if (-not (Test-Path -LiteralPath $file -PathType Leaf)) {
    throw "离线镜像缺少构件：$relative"
  }
}

$sizeMb = [math]::Round(((Get-ChildItem -LiteralPath $mirror -Recurse -File | Measure-Object Length -Sum).Sum / 1MB), 1)
Write-Host "[companion] offline mirror ready: $mirror ($sizeMb MB)"
"CHUYA_M2_DIR=$mirror" | Out-File -FilePath $env:GITHUB_ENV -Append -Encoding utf8
