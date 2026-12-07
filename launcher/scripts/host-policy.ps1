# Shared host classification used by build-release.ps1 and the PowerShell
# regression test. This file must stay behaviourally aligned with
# src/shared/host-policy.ts; both are driven by tests/host-policy-cases.json.

function Get-HostPolicyIpv4NumberClassification {
  param([long]$Value)
  if ($Value -eq 0) {
    return 'unspecified'
  }
  if ([math]::Floor($Value / 16777216) -eq 127) {
    return 'loopback'
  }
  return 'other'
}

function Get-HostPolicyIpv4Classification {
  param([System.Net.IPAddress]$Address)
  $bytes = $Address.GetAddressBytes()
  if ($bytes.Length -ne 4) {
    return 'other'
  }
  $value = [long]$bytes[0] * 16777216 + [long]$bytes[1] * 65536 + [long]$bytes[2] * 256 + [long]$bytes[3]
  return Get-HostPolicyIpv4NumberClassification -Value $value
}

function ConvertFrom-HostPolicyIpv4Text {
  param([string]$Value)
  $parts = $Value.Split('.')
  if ($parts.Count -lt 1 -or $parts.Count -gt 4) {
    return $null
  }
  $numbers = New-Object 'System.Collections.Generic.List[long]'
  foreach ($part in $parts) {
    if ([string]::IsNullOrEmpty($part)) {
      return $null
    }
    $number = $null
    if ($part -match '^0[xX][0-9a-fA-F]+$') {
      try {
        $number = [Convert]::ToInt64($part.Substring(2), 16)
      } catch {
        return $null
      }
    } elseif ($part -match '^0[0-7]+$') {
      try {
        $number = [Convert]::ToInt64($part.Substring(1), 8)
      } catch {
        return $null
      }
    } elseif ($part -match '^\d+$') {
      $parsed = [long]0
      if (-not [long]::TryParse(
        $part,
        [System.Globalization.NumberStyles]::None,
        [System.Globalization.CultureInfo]::InvariantCulture,
        [ref]$parsed
      )) {
        return $null
      }
      $number = $parsed
    } else {
      return $null
    }
    if ($number -lt 0 -or $number -gt 4294967295) {
      return $null
    }
    $numbers.Add([long]$number)
  }

  $a = $numbers[0]
  switch ($numbers.Count) {
    1 {
      return [long]$a
    }
    2 {
      $b = $numbers[1]
      if ($a -gt 255 -or $b -gt 16777215) {
        return $null
      }
      return [long]$a * 16777216 + [long]$b
    }
    3 {
      $b = $numbers[1]
      $c = $numbers[2]
      if ($a -gt 255 -or $b -gt 255 -or $c -gt 65535) {
        return $null
      }
      return [long]$a * 16777216 + [long]$b * 65536 + [long]$c
    }
    4 {
      $b = $numbers[1]
      $c = $numbers[2]
      $d = $numbers[3]
      if ($a -gt 255 -or $b -gt 255 -or $c -gt 255 -or $d -gt 255) {
        return $null
      }
      return [long]$a * 16777216 + [long]$b * 65536 + [long]$c * 256 + [long]$d
    }
    default {
      return $null
    }
  }
}

function Get-HostPolicyIpv6Classification {
  param([System.Net.IPAddress]$Address)
  $bytes = $Address.GetAddressBytes()
  if ($bytes.Length -ne 16) {
    return 'other'
  }

  $allZero = $true
  foreach ($byte in $bytes) {
    if ($byte -ne 0) {
      $allZero = $false
      break
    }
  }
  if ($allZero) {
    return 'unspecified'
  }

  $loopbackPrefix = $true
  for ($index = 0; $index -lt 15; $index += 1) {
    if ($bytes[$index] -ne 0) {
      $loopbackPrefix = $false
      break
    }
  }
  if ($loopbackPrefix -and $bytes[15] -eq 1) {
    return 'loopback'
  }

  if ($Address.IsIPv4MappedToIPv6) {
    return Get-HostPolicyIpv4Classification -Address $Address.MapToIPv4()
  }

  $compatiblePrefix = $true
  for ($index = 0; $index -lt 12; $index += 1) {
    if ($bytes[$index] -ne 0) {
      $compatiblePrefix = $false
      break
    }
  }
  if ($compatiblePrefix) {
    $value = [long]$bytes[12] * 16777216 + [long]$bytes[13] * 65536 + [long]$bytes[14] * 256 + [long]$bytes[15]
    return Get-HostPolicyIpv4NumberClassification -Value $value
  }

  $translatedPrefix = $true
  for ($index = 0; $index -lt 8; $index += 1) {
    if ($bytes[$index] -ne 0) {
      $translatedPrefix = $false
      break
    }
  }
  if (
    $translatedPrefix -and
    $bytes[8] -eq 255 -and
    $bytes[9] -eq 255 -and
    $bytes[10] -eq 0 -and
    $bytes[11] -eq 0
  ) {
    $value = [long]$bytes[12] * 16777216 + [long]$bytes[13] * 65536 + [long]$bytes[14] * 256 + [long]$bytes[15]
    return Get-HostPolicyIpv4NumberClassification -Value $value
  }

  $nat64Prefix = (
    $bytes[0] -eq 0 -and
    $bytes[1] -eq 100 -and
    $bytes[2] -eq 255 -and
    $bytes[3] -eq 155
  )
  if ($nat64Prefix) {
    $zeroTail = $true
    for ($index = 4; $index -lt 12; $index += 1) {
      if ($bytes[$index] -ne 0) {
        $zeroTail = $false
        break
      }
    }
    if ($zeroTail) {
      $value = [long]$bytes[12] * 16777216 + [long]$bytes[13] * 65536 + [long]$bytes[14] * 256 + [long]$bytes[15]
      return Get-HostPolicyIpv4NumberClassification -Value $value
    }
  }

  return 'other'
}

function Get-HostPolicyClassification {
  param([string]$HostName)
  if ([string]::IsNullOrWhiteSpace($HostName)) {
    return 'other'
  }
  $normalized = $HostName.Trim()
  if ($normalized.StartsWith('[') -and $normalized.EndsWith(']')) {
    $normalized = $normalized.Substring(1, $normalized.Length - 2)
  }
  $zoneIndex = $normalized.IndexOf('%')
  if ($zoneIndex -ge 0) {
    $normalized = $normalized.Substring(0, $zoneIndex)
  }
  $normalized = $normalized.TrimEnd('.').ToLowerInvariant()
  if ([string]::IsNullOrEmpty($normalized)) {
    return 'other'
  }
  if (
    $normalized -eq 'localhost' -or
    $normalized -eq 'localhost.localdomain' -or
    $normalized.EndsWith('.localhost')
  ) {
    return 'loopback'
  }

  if ($normalized.Contains(':')) {
    $address = $null
    if ([System.Net.IPAddress]::TryParse($normalized, [ref]$address)) {
      if ($address.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetworkV6) {
        return Get-HostPolicyIpv6Classification -Address $address
      }
    }
    return 'other'
  }

  $ipv4Value = ConvertFrom-HostPolicyIpv4Text -Value $normalized
  if ($null -ne $ipv4Value) {
    return Get-HostPolicyIpv4NumberClassification -Value $ipv4Value
  }

  $address = $null
  if ([System.Net.IPAddress]::TryParse($normalized, [ref]$address)) {
    if ($address.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetwork) {
      return Get-HostPolicyIpv4Classification -Address $address
    }
  }
  return 'other'
}

function Test-HostPolicyLoopbackOrUnspecified {
  param([string]$HostName)
  return (Get-HostPolicyClassification -HostName $HostName) -ne 'other'
}

