function Get-OrdinalSortedStrings {
  param(
    [Parameter(Mandatory = $true)]
    [AllowEmptyCollection()]
    [string[]]$Values
  )
  if ($null -eq $Values -or $Values.Length -eq 0) {
    return
  }
  $copy = [string[]]::new($Values.Length)
  [Array]::Copy($Values, $copy, $Values.Length)
  [Array]::Sort($copy, [System.StringComparer]::Ordinal)
  return $copy
}

function Get-Sha256HexFromText {
  param([Parameter(Mandatory = $true)][AllowEmptyString()][string]$Text)
  $algorithm = [System.Security.Cryptography.SHA256]::Create()
  try {
    $bytes = $algorithm.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($Text))
  } finally {
    $algorithm.Dispose()
  }
  return ([System.BitConverter]::ToString($bytes)).Replace('-', '').ToLowerInvariant()
}

function Get-Sha256HexFromFile {
  param([Parameter(Mandatory = $true)][string]$Path)
  return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()
}

function Get-LauncherRelativePath {
  param(
    [Parameter(Mandatory = $true)][string]$LauncherRoot,
    [Parameter(Mandatory = $true)][string]$Path
  )
  return $Path.Substring($LauncherRoot.Length + 1).Replace('\', '/')
}

