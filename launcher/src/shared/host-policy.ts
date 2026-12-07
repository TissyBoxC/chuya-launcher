export type HostClassification = 'loopback' | 'unspecified' | 'other'

function stripHostDecorations(hostname: string): string {
  let normalized = hostname.trim()
  if (normalized.startsWith('[') && normalized.endsWith(']')) {
    normalized = normalized.slice(1, -1)
  }
  const zoneIndex = normalized.indexOf('%')
  if (zoneIndex >= 0) {
    normalized = normalized.slice(0, zoneIndex)
  }
  normalized = normalized.replace(/\.+$/, '')
  return normalized.toLowerCase()
}

function parseIpv4Part(part: string): number | null {
  if (!part) {
    return null
  }
  let value: number
  if (/^0x[0-9a-f]+$/i.test(part)) {
    value = Number.parseInt(part.slice(2), 16)
  } else if (/^0[0-7]+$/.test(part)) {
    value = Number.parseInt(part.slice(1) || '0', 8)
  } else if (/^\d+$/.test(part)) {
    value = Number.parseInt(part, 10)
  } else {
    return null
  }
  if (!Number.isSafeInteger(value) || value < 0 || value > 0xffffffff) {
    return null
  }
  return value
}

/**
 * Parses IPv4 in the legacy inet_aton forms accepted by browsers and .NET:
 * dotted decimal, 1-4 parts, decimal/octal/hex components, and single
 * 32-bit decimal/hex numbers.
 */
export function parseIpv4Number(value: string): number | null {
  const parts = value.split('.')
  if (parts.length < 1 || parts.length > 4) {
    return null
  }
  const numbers: number[] = []
  for (const part of parts) {
    const parsed = parseIpv4Part(part)
    if (parsed === null) {
      return null
    }
    numbers.push(parsed)
  }
  const a = numbers[0]
  if (a === undefined) {
    return null
  }
  switch (numbers.length) {
    case 1:
      return a
    case 2: {
      const b = numbers[1]
      if (b === undefined || a > 0xff || b > 0xffffff) {
        return null
      }
      return a * 0x1000000 + b
    }
    case 3: {
      const b = numbers[1]
      const c = numbers[2]
      if (b === undefined || c === undefined || a > 0xff || b > 0xff || c > 0xffff) {
        return null
      }
      return a * 0x1000000 + b * 0x10000 + c
    }
    case 4: {
      const b = numbers[1]
      const c = numbers[2]
      const d = numbers[3]
      if (
        b === undefined ||
        c === undefined ||
        d === undefined ||
        a > 0xff ||
        b > 0xff ||
        c > 0xff ||
        d > 0xff
      ) {
        return null
      }
      return a * 0x1000000 + b * 0x10000 + c * 0x100 + d
    }
    default:
      return null
  }
}

function classifyIpv4Number(value: number): HostClassification {
  if (value === 0) {
    return 'unspecified'
  }
  if (Math.floor(value / 0x1000000) === 0x7f) {
    return 'loopback'
  }
  return 'other'
}

function parseIpv6Hextets(value: string): number[] | null {
  let input = value
  const zoneIndex = input.indexOf('%')
  if (zoneIndex >= 0) {
    input = input.slice(0, zoneIndex)
  }
  if (!input.includes(':')) {
    return null
  }

  if (input.includes('.')) {
    const lastColon = input.lastIndexOf(':')
    if (lastColon < 0) {
      return null
    }
    const tailText = input.slice(lastColon + 1)
    const ipv4 = parseIpv4Number(tailText)
    if (ipv4 === null) {
      return null
    }
    const high = ((ipv4 >>> 16) & 0xffff).toString(16)
    const low = (ipv4 & 0xffff).toString(16)
    input = `${input.slice(0, lastColon + 1)}${high}:${low}`
  }

  const doubleColonIndex = input.indexOf('::')
  let groups: string[]
  if (doubleColonIndex >= 0) {
    if (input.indexOf('::', doubleColonIndex + 2) >= 0) {
      return null
    }
    const left = input.slice(0, doubleColonIndex)
    const right = input.slice(doubleColonIndex + 2)
    const leftGroups = left ? left.split(':') : []
    const rightGroups = right ? right.split(':') : []
    if ([...leftGroups, ...rightGroups].some((group) => group.length === 0)) {
      return null
    }
    const missing = 8 - leftGroups.length - rightGroups.length
    if (missing < 1) {
      return null
    }
    groups = [...leftGroups, ...Array<string>(missing).fill('0'), ...rightGroups]
  } else {
    groups = input.split(':')
    if (groups.length !== 8) {
      return null
    }
  }

  const hextets: number[] = []
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/i.test(group)) {
      return null
    }
    hextets.push(Number.parseInt(group, 16))
  }
  return hextets
}

function classifyIpv6Hextets(hextets: number[]): HostClassification {
  const bytes: number[] = []
  for (const hextet of hextets) {
    bytes.push((hextet >>> 8) & 0xff, hextet & 0xff)
  }

  if (bytes.every((byte) => byte === 0)) {
    return 'unspecified'
  }
  if (hextets[7] === 1 && hextets.slice(0, 7).every((hextet) => hextet === 0)) {
    return 'loopback'
  }

  const embeddedIpv4 = (offset: number): HostClassification => {
    const a = bytes[offset]
    const b = bytes[offset + 1]
    const c = bytes[offset + 2]
    const d = bytes[offset + 3]
    if (a === undefined || b === undefined || c === undefined || d === undefined) {
      return 'other'
    }
    return classifyIpv4Number(a * 0x1000000 + b * 0x10000 + c * 0x100 + d)
  }

  // ::ffff:a.b.c.d (IPv4-mapped) and ::a.b.c.d (IPv4-compatible).
  if (hextets.slice(0, 5).every((hextet) => hextet === 0)) {
    if (hextets[5] === 0xffff) {
      return embeddedIpv4(12)
    }
  }
  if (hextets.slice(0, 6).every((hextet) => hextet === 0)) {
    return embeddedIpv4(12)
  }

  // ::ffff:0:a.b.c.d (IPv4-translated).
  if (hextets.slice(0, 4).every((hextet) => hextet === 0) && hextets[4] === 0xffff && hextets[5] === 0) {
    return embeddedIpv4(12)
  }

  // 64:ff9b::a.b.c.d (NAT64 well-known prefix).
  if (
    hextets[0] === 0x64 &&
    hextets[1] === 0xff9b &&
    hextets.slice(2, 6).every((hextet) => hextet === 0)
  ) {
    return embeddedIpv4(12)
  }

  return 'other'
}

function ipv4Octets(value: number): [number, number, number, number] {
  return [
    Math.floor(value / 0x1000000) & 0xff,
    Math.floor(value / 0x10000) & 0xff,
    Math.floor(value / 0x100) & 0xff,
    value & 0xff
  ]
}

function isPrivateOrReservedIpv4Number(value: number): boolean {
  const [a, b, c] = ipv4Octets(value)
  if (a === 0 || a === 10 || a === 127 || a >= 224) {
    return true
  }
  if (a === 100 && b >= 64 && b <= 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true
  if (a === 198 && (b === 18 || b === 19)) return true
  if (a === 198 && b === 51 && c === 100) return true
  if (a === 203 && b === 0 && c === 113) return true
  return false
}

function isPrivateOrReservedIpv6Hextets(hextets: number[]): boolean {
  const first = hextets[0] ?? 0
  const second = hextets[1] ?? 0
  const third = hextets[2] ?? 0
  const fourth = hextets[3] ?? 0
  const sixth = hextets[5] ?? 0
  const bytes: number[] = []
  for (const hextet of hextets) {
    bytes.push((hextet >>> 8) & 0xff, hextet & 0xff)
  }
  const embeddedIpv4 = (offset: number): number =>
    (bytes[offset] ?? 0) * 0x1000000 +
    (bytes[offset + 1] ?? 0) * 0x10000 +
    (bytes[offset + 2] ?? 0) * 0x100 +
    (bytes[offset + 3] ?? 0)

  // IPv4-mapped and IPv4-compatible addresses inherit the IPv4 policy.
  if (hextets.slice(0, 5).every((hextet) => hextet === 0) && sixth === 0xffff) {
    return isPrivateOrReservedIpv4Number(embeddedIpv4(12))
  }
  if (hextets.slice(0, 6).every((hextet) => hextet === 0)) {
    return isPrivateOrReservedIpv4Number(embeddedIpv4(12))
  }

  // ::ffff:0:a.b.c.d (IPv4-translated) inherits the IPv4 policy.
  if (
    hextets.slice(0, 4).every((hextet) => hextet === 0) &&
    hextets[4] === 0xffff &&
    hextets[5] === 0
  ) {
    return isPrivateOrReservedIpv4Number(embeddedIpv4(12))
  }

  // NAT64 can embed an IPv4 target; treat the well-known prefixes conservatively.
  if (first === 0x0064 && second === 0xff9b) {
    return true
  }

  // Unique-local, link-local and multicast ranges.
  if ((first & 0xfe00) === 0xfc00) return true
  if ((first & 0xffc0) === 0xfe80) return true
  if ((first & 0xff00) === 0xff00) return true

  // Documentation, benchmarking, Teredo, ORCHID, discard and 6to4 ranges.
  if (first === 0x2001 && second === 0x0db8) return true
  if (first === 0x2001 && second === 0x0002) return true
  if (first === 0x2001 && second === 0x0000) return true
  if (first === 0x2001 && (second & 0xfff0) === 0x0010) return true
  if (first === 0x2001 && (second & 0xfff0) === 0x0020) return true
  if (first === 0x0100 && second === 0 && third === 0 && fourth === 0) return true
  if (first === 0x2002) return true
  if ((first & 0xfff0) === 0x3ff0) return true
  return false
}

export function classifyHost(hostname: string | null | undefined): HostClassification {
  if (!hostname) {
    return 'other'
  }
  const normalized = stripHostDecorations(hostname)
  if (!normalized) {
    return 'other'
  }
  if (
    normalized === 'localhost' ||
    normalized === 'localhost.localdomain' ||
    normalized.endsWith('.localhost')
  ) {
    return 'loopback'
  }
  if (normalized.includes(':')) {
    const hextets = parseIpv6Hextets(normalized)
    return hextets ? classifyIpv6Hextets(hextets) : 'other'
  }
  const ipv4 = parseIpv4Number(normalized)
  if (ipv4 !== null) {
    return classifyIpv4Number(ipv4)
  }
  return 'other'
}

export function isLoopbackOrUnspecifiedHost(hostname: string | null | undefined): boolean {
  return classifyHost(hostname) !== 'other'
}

/**
 * Returns true for loopback, unspecified, private, link-local and other
 * non-public targets. This is intentionally stricter than the UI's
 * loopback-only masking and is shared by the main process validation.
 */
export function isPrivateOrReservedHost(hostname: string | null | undefined): boolean {
  if (!hostname) {
    return true
  }
  const normalized = stripHostDecorations(hostname)
  if (!normalized) {
    return true
  }
  if (classifyHost(normalized) !== 'other') {
    return true
  }
  if (normalized.endsWith('.local') || normalized.endsWith('.internal')) {
    return true
  }
  if (normalized.includes(':')) {
    const hextets = parseIpv6Hextets(normalized)
    return hextets ? isPrivateOrReservedIpv6Hextets(hextets) : true
  }
  const ipv4 = parseIpv4Number(normalized)
  if (ipv4 !== null) {
    return isPrivateOrReservedIpv4Number(ipv4)
  }
  return false
}

