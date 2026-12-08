import dns from "node:dns/promises";
import net from "node:net";

export interface UrlSecurityPolicy {
  isProduction: boolean;
  /**
   * Explicit opt-in for self-hosted skin sites that are only reachable on a
   * private network. This never relaxes the production HTTPS requirement.
   */
  allowPrivateNetwork?: boolean;
  /** Alias matching the environment object field name. */
  serviceAllowPrivateNetwork?: boolean;
}

export interface RemoteTargetPolicy extends UrlSecurityPolicy {
  allowPrivateNetwork: boolean;
}

export interface SafeRemoteTarget {
  url: URL;
  address: string;
  family: 4 | 6;
}

function rawHostname(url: URL): string {
  return url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
}

export function isLoopbackHostname(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase().replace(/\.$/, "");
  if (
    host === "localhost" ||
    host === "localhost.localdomain" ||
    host === "ip6-localhost" ||
    host === "ip6-loopback" ||
    host.endsWith(".localhost")
  ) {
    return true;
  }
  if (net.isIP(host) === 4) {
    return host.startsWith("127.");
  }
  return net.isIP(host) === 6 && (host === "::1" || host === "0:0:0:0:0:0:0:1");
}

export function isLocalOrInternalHostname(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase().replace(/\.$/, "");
  return (
    isLoopbackHostname(host) ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  );
}

function ipv4Parts(address: string): number[] | null {
  const parts = address.split(".").map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return null;
  }
  return parts;
}

function isPrivateIpv4(address: string): boolean {
  const parts = ipv4Parts(address);
  if (!parts) {
    return true;
  }
  const [a, b, c] = parts as [number, number, number, number];
  if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  return false;
}

function parseIpv6Groups(address: string): number[] | null {
  let value = address.trim().toLowerCase();
  if (value.startsWith("[") || value.endsWith("]")) {
    if (!value.startsWith("[") || !value.endsWith("]")) {
      return null;
    }
    value = value.slice(1, -1);
  }
  const zoneIndex = value.indexOf("%");
  if (zoneIndex >= 0) {
    value = value.slice(0, zoneIndex);
  }
  if (!value.includes(":")) {
    return null;
  }

  // IPv6 can embed a dotted-quad IPv4 address in its final 32 bits. Convert it
  // to two hextets before expanding so every accepted spelling is normalized
  // to the same eight-group representation.
  const lastColon = value.lastIndexOf(":");
  const tail = value.slice(lastColon + 1);
  if (tail.includes(".")) {
    const octets = ipv4Parts(tail);
    if (!octets) {
      return null;
    }
    const high = (octets[0]! << 8) | octets[1]!;
    const low = (octets[2]! << 8) | octets[3]!;
    value = `${value.slice(0, lastColon)}:${high.toString(16)}:${low.toString(16)}`;
  }

  const doubleColons = value.split("::").length - 1;
  if (doubleColons > 1) {
    return null;
  }

  let groups: string[];
  if (doubleColons === 1) {
    const [head = "", tailPart = ""] = value.split("::");
    const headGroups = head ? head.split(":") : [];
    const tailGroups = tailPart ? tailPart.split(":") : [];
    const missing = 8 - headGroups.length - tailGroups.length;
    if (missing < 0) {
      return null;
    }
    groups = [...headGroups, ...Array<string>(missing).fill("0"), ...tailGroups];
  } else {
    groups = value.split(":");
  }

  if (groups.length !== 8) {
    return null;
  }
  const parsed: number[] = [];
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(group)) {
      return null;
    }
    parsed.push(Number.parseInt(group, 16));
  }
  return parsed;
}

function ipv4FromGroups(high: number, low: number): string {
  return `${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`;
}

function isPrivateOrReservedIpv6(groups: number[]): boolean {
  const [first = 0, second = 0, third = 0, fourth = 0, fifth = 0, sixth = 0, seventh = 0, eighth = 0] =
    groups;

  // ::/96 (unspecified, loopback, and deprecated IPv4-compatible addresses).
  if (
    first === 0 &&
    second === 0 &&
    third === 0 &&
    fourth === 0 &&
    fifth === 0 &&
    sixth === 0
  ) {
    return true;
  }

  // ::ffff:0:0/96 IPv4-mapped, including all expanded spellings such as
  // 0:0:0:0:0:ffff:7f00:1.
  if (
    first === 0 &&
    second === 0 &&
    third === 0 &&
    fourth === 0 &&
    fifth === 0 &&
    sixth === 0xffff
  ) {
    return isPrivateIpv4(ipv4FromGroups(seventh, eighth));
  }

  // 64:ff9b::/96 well-known NAT64 and 64:ff9b:1::/48 local-use NAT64. A
  // private IPv4 embedded in either form must not bypass the policy.
  if (first === 0x0064 && second === 0xff9b) {
    if (third === 0 && fourth === 0 && fifth === 0 && sixth === 0) {
      return isPrivateIpv4(ipv4FromGroups(seventh, eighth));
    }
    if (third === 0x0001) {
      return true;
    }
  }

  // fc00::/7 unique-local, fe80::/10 link-local, ff00::/8 multicast.
  if ((first & 0xfe00) === 0xfc00) return true;
  if ((first & 0xffc0) === 0xfe80) return true;
  if ((first & 0xff00) === 0xff00) return true;

  // Documentation, benchmarking, Teredo, ORCHID, discard-only, 6to4 and
  // other special-purpose ranges that must not be used as public services.
  if (first === 0x2001 && second === 0x0db8) return true;
  if (first === 0x2001 && second === 0x0002) return true;
  if (first === 0x2001 && second === 0x0000) return true;
  if (
    first === 0x2001 &&
    ((second & 0xfff0) === 0x0010 || (second & 0xfff0) === 0x0020)
  ) {
    return true;
  }
  if (first === 0x0100 && second === 0 && third === 0 && fourth === 0) return true;
  if (first === 0x2002) return true;
  if ((first & 0xfff0) === 0x3ff0) return true;

  return false;
}

export function isPrivateOrReservedAddress(address: string): boolean {
  const normalized = address.replace(/^\[|\]$/g, "").replace(/%.*$/, "").toLowerCase();
  const family = net.isIP(normalized);
  if (family === 4) {
    return isPrivateIpv4(normalized);
  }
  if (family !== 6) {
    return true;
  }
  const groups = parseIpv6Groups(normalized);
  if (!groups) {
    return true;
  }
  return isPrivateOrReservedIpv6(groups);
}

export function validateServiceUrl(
  rawValue: string,
  policy: UrlSecurityPolicy,
  fieldLabel = "服务地址"
): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawValue);
  } catch {
    throw new Error(`${fieldLabel}不是完整 URL。`);
  }
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error(`${fieldLabel}只支持 HTTP(S)。`);
  }
  if (parsed.username || parsed.password) {
    throw new Error(`${fieldLabel}不能包含用户名或密码。`);
  }
  if (parsed.protocol === "http:") {
    if (policy.isProduction) {
      throw new Error(`${fieldLabel}在生产环境必须使用 HTTPS。`);
    }
    if (!isLoopbackHostname(rawHostname(parsed))) {
      throw new Error(`${fieldLabel}仅在开发/测试环境允许使用 localhost 的 HTTP 地址。`);
    }
  }
  const allowPrivateNetwork =
    policy.allowPrivateNetwork ?? policy.serviceAllowPrivateNetwork ?? false;
  if (policy.isProduction && !allowPrivateNetwork) {
    const host = rawHostname(parsed);
    if (net.isIP(host) !== 0) {
      if (isPrivateOrReservedAddress(host)) {
        throw new Error(
          `${fieldLabel}在生产环境不能使用回环、私网或保留地址；如确需使用自建内网服务，请显式设置 SERVICE_ALLOW_PRIVATE_NETWORK=true。`
        );
      }
    } else if (isLocalOrInternalHostname(host)) {
      throw new Error(
        `${fieldLabel}在生产环境不能使用本机、回环或内部域名；如确需使用自建内网服务，请显式设置 SERVICE_ALLOW_PRIVATE_NETWORK=true。`
      );
    }
  }
  return parsed;
}

export function validateAvatarUrlTemplate(
  rawValue: string,
  policy: UrlSecurityPolicy
): URL {
  if (!rawValue.includes("{uuid}") && !rawValue.includes("{username}")) {
    throw new Error("头像地址模板必须包含 {uuid} 或 {username} 占位符。");
  }
  const probe = rawValue
    .replaceAll("{uuid}", "0123456789abcdef0123456789abcdef")
    .replaceAll("{username}", "player");
  return validateServiceUrl(probe, policy, "头像地址模板");
}

export function normalizeForgotPasswordUrl(rawValue: string): string {
  try {
    const parsed = new URL(rawValue);
    if (/\/auth\/password\/?$/.test(parsed.pathname)) {
      parsed.pathname = parsed.pathname.replace(/\/auth\/password\/?$/, "/auth/forgot");
      return parsed.toString();
    }
  } catch {
    // The caller's schema reports malformed URLs with a user-facing message.
  }
  return rawValue;
}

async function resolveAddresses(
  hostname: string
): Promise<Array<{ address: string; family: 4 | 6 }>> {
  const bareHostname = hostname.replace(/^\[|\]$/g, "");
  const literalFamily = net.isIP(bareHostname);
  if (literalFamily === 4 || literalFamily === 6) {
    return [{ address: bareHostname, family: literalFamily }];
  }
  const records = await dns.lookup(bareHostname, { all: true, verbatim: true });
  return records
    .filter((record): record is { address: string; family: 4 | 6 } =>
      record.family === 4 || record.family === 6
    )
    .map((record) => ({ address: record.address, family: record.family }));
}

export async function resolveSafeRemoteTarget(
  rawValue: string,
  policy: RemoteTargetPolicy,
  fieldLabel = "远程地址"
): Promise<SafeRemoteTarget> {
  const url = validateServiceUrl(rawValue, policy, fieldLabel);
  const hostname = rawHostname(url);
  if (!policy.allowPrivateNetwork) {
    if (net.isIP(hostname) === 0 && isLocalOrInternalHostname(hostname)) {
      throw new Error(`${fieldLabel}不能指向本机或内网域名。`);
    }
  }

  const addresses = await resolveAddresses(hostname);
  if (addresses.length === 0) {
    throw new Error(`${fieldLabel}无法解析。`);
  }
  if (
    !policy.allowPrivateNetwork &&
    addresses.some((record) => isPrivateOrReservedAddress(record.address))
  ) {
    throw new Error(`${fieldLabel}不能指向回环、内网或保留地址。`);
  }

  return {
    url,
    address: addresses[0]!.address,
    family: addresses[0]!.family
  };
}
