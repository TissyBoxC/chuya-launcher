Add-Type -AssemblyName System.IO.Compression.FileSystem

function Get-CleanedXmpText {
  param([string]$Text)
  if ([string]::IsNullOrEmpty($Text)) {
    return $Text
  }
  $cleaned = [regex]::Replace(
    $Text,
    '(?is)[ \t]*<creatorAtom:uncProjectPath\b[^>]*>.*?</creatorAtom:uncProjectPath>[ \t]*\r?\n?',
    ''
  )
  $cleaned = [regex]::Replace(
    $cleaned,
    '(?is)[ \t]*<creatorAtom:([A-Za-z0-9_:.\-]+)\b[^>]*>\s*(?:[A-Za-z]:[\\/]|\\\\[^<]*)[^<]*</creatorAtom:\1>[ \t]*\r?\n?',
    ''
  )
  return $cleaned
}

function Test-XmpCreatorPathText {
  param([string]$Text)
  if ([string]::IsNullOrEmpty($Text)) {
    return $false
  }
  return (
    $Text -match '(?i)creatorAtom:uncProjectPath' -or
    $Text -match '(?i)[A-Za-z]:[\\/]Users[\\/]' -or
    $Text -match '\\\\[^<"\s]+\\' -or
    $Text -match '(?i)file://'
  )
}

function Invoke-PayloadXmpCleanup {
  param([Parameter(Mandatory = $true)][string]$GameRoot)

  if (-not (Test-Path -LiteralPath $GameRoot -PathType Container)) {
    throw "Payload game root is missing: $GameRoot"
  }
  $cleanedFiles = New-Object 'System.Collections.Generic.List[string]'
  $cleanedEntries = New-Object 'System.Collections.Generic.List[string]'
  $errors = New-Object 'System.Collections.Generic.List[string]'

  $xmpFiles = @(Get-ChildItem -LiteralPath $GameRoot -Recurse -File -Filter '*.xmp' -ErrorAction SilentlyContinue)
  foreach ($file in $xmpFiles) {
    try {
      $wasReadOnly = $file.IsReadOnly
      $text = [System.IO.File]::ReadAllText($file.FullName, [System.Text.Encoding]::UTF8)
      if ($text.Length -gt 0 -and $text[0] -eq [char]0xFEFF) {
        $text = $text.Substring(1)
      }
      $cleaned = Get-CleanedXmpText -Text $text
      if ($cleaned -ne $text) {
        if ($wasReadOnly) {
          $file.IsReadOnly = $false
        }
        try {
          [System.IO.File]::WriteAllText(
            $file.FullName,
            $cleaned,
            (New-Object System.Text.UTF8Encoding($false))
          )
        } finally {
          if ($wasReadOnly) {
            $file.IsReadOnly = $true
          }
        }
        $cleanedFiles.Add($file.FullName)
      }
    } catch {
      $errors.Add("xmp file failed: $($file.FullName): $($_.Exception.Message)")
    }
  }

  $zipFiles = @(Get-ChildItem -LiteralPath $GameRoot -Recurse -File -Filter '*.zip' -ErrorAction SilentlyContinue)
  foreach ($zip in $zipFiles) {
    try {
      $archive = [System.IO.Compression.ZipFile]::Open(
        $zip.FullName,
        [System.IO.Compression.ZipArchiveMode]::Update
      )
      try {
        $entryNames = @(
          $archive.Entries |
            Where-Object { $_.FullName -match '(?i)\.xmp$' } |
            ForEach-Object { $_.FullName }
        )
        foreach ($entryName in $entryNames) {
          $entry = $archive.GetEntry($entryName)
          if ($null -eq $entry) {
            continue
          }
          $reader = New-Object System.IO.StreamReader(
            $entry.Open(),
            [System.Text.Encoding]::UTF8,
            $true
          )
          try {
            $text = $reader.ReadToEnd()
          } finally {
            $reader.Dispose()
          }
          $cleaned = Get-CleanedXmpText -Text $text
          if ($cleaned -eq $text) {
            continue
          }
          $entry.Delete()
          $newEntry = $archive.CreateEntry(
            $entryName,
            [System.IO.Compression.CompressionLevel]::Optimal
          )
          $writer = New-Object System.IO.StreamWriter(
            $newEntry.Open(),
            (New-Object System.Text.UTF8Encoding($false))
          )
          try {
            $writer.Write($cleaned)
          } finally {
            $writer.Dispose()
          }
          $cleanedEntries.Add("$($zip.FullName)::$entryName")
        }
      } finally {
        $archive.Dispose()
      }

      $verification = [System.IO.Compression.ZipFile]::OpenRead($zip.FullName)
      try {
        $entryCount = @($verification.Entries).Count
      } finally {
        $verification.Dispose()
      }
      if ($entryCount -lt 1) {
        throw "archive has no entries after cleanup"
      }
    } catch {
      $errors.Add("zip file failed: $($zip.FullName): $($_.Exception.Message)")
    }
  }

  return [pscustomobject]@{
    cleanedFiles = $cleanedFiles.ToArray()
    cleanedZipEntries = $cleanedEntries.ToArray()
    errors = $errors.ToArray()
    scannedXmpFiles = $xmpFiles.Count
    scannedZipFiles = $zipFiles.Count
  }
}

function Get-PayloadCreatorPathHits {
  param([Parameter(Mandatory = $true)][string]$GameRoot)
  $hits = New-Object 'System.Collections.Generic.List[object]'
  if (-not (Test-Path -LiteralPath $GameRoot -PathType Container)) {
    throw "Payload game root is missing: $GameRoot"
  }

  $xmpFiles = @(Get-ChildItem -LiteralPath $GameRoot -Recurse -File -Filter '*.xmp' -ErrorAction SilentlyContinue)
  foreach ($file in $xmpFiles) {
    try {
      $text = [System.IO.File]::ReadAllText($file.FullName, [System.Text.Encoding]::UTF8)
      if (Test-XmpCreatorPathText -Text $text) {
        $hits.Add([pscustomobject]@{
          path = $file.FullName
          kind = 'xmp-file'
          sample = (($text -split "\r?\n") | Where-Object { Test-XmpCreatorPathText -Text $_ } | Select-Object -First 1)
        })
      }
    } catch {
      $hits.Add([pscustomobject]@{
        path = $file.FullName
        kind = 'xmp-file-error'
        sample = $_.Exception.Message
      })
    }
  }

  $zipFiles = @(Get-ChildItem -LiteralPath $GameRoot -Recurse -File -Filter '*.zip' -ErrorAction SilentlyContinue)
  foreach ($zip in $zipFiles) {
    try {
      $archive = [System.IO.Compression.ZipFile]::OpenRead($zip.FullName)
      try {
        foreach ($entry in $archive.Entries) {
          if ($entry.FullName -notmatch '(?i)\.xmp$') {
            continue
          }
          $reader = New-Object System.IO.StreamReader(
            $entry.Open(),
            [System.Text.Encoding]::UTF8,
            $true
          )
          try {
            $text = $reader.ReadToEnd()
          } finally {
            $reader.Dispose()
          }
          if (Test-XmpCreatorPathText -Text $text) {
            $hits.Add([pscustomobject]@{
              path = "$($zip.FullName)::$($entry.FullName)"
              kind = 'zip-xmp-entry'
              sample = (($text -split "\r?\n") | Where-Object { Test-XmpCreatorPathText -Text $_ } | Select-Object -First 1)
            })
          }
        }
      } finally {
        $archive.Dispose()
      }
    } catch {
      $hits.Add([pscustomobject]@{
        path = $zip.FullName
        kind = 'zip-file-error'
        sample = $_.Exception.Message
      })
    }
  }

  return $hits.ToArray()
}

