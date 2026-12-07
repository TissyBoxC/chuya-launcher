import dns from "node:dns/promises";
import net from "node:net";
import { env } from "../env";
import {
  isLocalOrInternalHostname,
  isPrivateOrReservedAddress
} from "../lib/url-policy";

export interface ServerStatus {
  online: boolean;
  host: string;
  port: number;
  playersOnline: number | null;
  playersMax: number | null;
  latencyMs: number | null;
  version: string | null;
  motd: string | null;
  favicon: string | null;
  checkedAt: string;
  error: string | null;
}

export interface StatusProvider {
  getStatus(host: string, port: number): Promise<ServerStatus>;
  invalidate?(): void;
}

interface CacheEntry {
  expiresAt: number;
  value: ServerStatus;
}

interface ResolvedTarget {
  connectHost: string;
  connectPort: number;
  handshakeHost: string;
}

export interface StatusTargetPolicy {
  isProduction: boolean;
  allowPrivateNetwork: boolean;
}

export interface StatusDnsResolver {
  resolveSrv(hostname: string): Promise<Array<{ name: string; port: number }>>;
  lookup(hostname: string): Promise<Array<{ address: string; family: 4 | 6 }>>;
}

const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;

const defaultDnsResolver: StatusDnsResolver = {
  async resolveSrv(hostname) {
    return dns.resolveSrv(`_minecraft._tcp.${hostname}`);
  },
  async lookup(hostname) {
    const records = await dns.lookup(hostname, { all: true, verbatim: true });
    return records
      .filter(
        (record): record is { address: string; family: 4 | 6 } =>
          record.family === 4 || record.family === 6
      )
      .map((record) => ({ address: record.address, family: record.family }));
  }
};

function runtimeStatusPolicy(): StatusTargetPolicy {
  return {
    isProduction: env.isProduction,
    allowPrivateNetwork: env.statusAllowPrivateNetwork
  };
}

function normalizeHostname(hostname: string): string {
  return hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
}

function assertHostnameAllowed(
  hostname: string,
  policy: StatusTargetPolicy,
  fieldLabel: string
): void {
  if (policy.allowPrivateNetwork) {
    return;
  }
  const normalized = normalizeHostname(hostname);
  if (isLocalOrInternalHostname(normalized)) {
    throw new Error(`${fieldLabel}不允许指向本机或内网域名`);
  }
  if (net.isIP(normalized) !== 0 && isPrivateOrReservedAddress(normalized)) {
    throw new Error(`${fieldLabel}不允许指向回环、内网或保留地址`);
  }
}

function assertAddressesAllowed(
  addresses: Array<{ address: string; family: 4 | 6 }>,
  policy: StatusTargetPolicy,
  fieldLabel: string
): void {
  if (addresses.length === 0) {
    throw new Error(`${fieldLabel}无法解析`);
  }
  if (
    !policy.allowPrivateNetwork &&
    addresses.some((record) => isPrivateOrReservedAddress(record.address))
  ) {
    throw new Error(`${fieldLabel}解析到回环、内网或保留地址`);
  }
}

function encodeVarInt(value: number): Buffer {
  const bytes: number[] = [];
  let remaining = value >>> 0;
  do {
    let byte = remaining & 0x7f;
    remaining >>>= 7;
    if (remaining !== 0) {
      byte |= 0x80;
    }
    bytes.push(byte);
  } while (remaining !== 0);
  return Buffer.from(bytes);
}

function decodeVarInt(
  buffer: Buffer,
  offset = 0
): { value: number; bytes: number } | null {
  let value = 0;
  let position = 0;
  let current = 0;
  do {
    if (offset + position >= buffer.length || position > 5) {
      return null;
    }
    current = buffer[offset + position]!;
    value |= (current & 0x7f) << (7 * position);
    position += 1;
  } while ((current & 0x80) !== 0);
  return { value: value >>> 0, bytes: position };
}

function encodeString(value: string): Buffer {
  const data = Buffer.from(value, "utf8");
  return Buffer.concat([encodeVarInt(data.length), data]);
}

function packet(payload: Buffer): Buffer {
  return Buffer.concat([encodeVarInt(payload.length), payload]);
}

export async function resolveServerStatusTarget(
  host: string,
  port: number,
  policy: StatusTargetPolicy = runtimeStatusPolicy(),
  resolver: StatusDnsResolver = defaultDnsResolver
): Promise<ResolvedTarget> {
  const normalizedHost = host
    .trim()
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "");
  if (!normalizedHost) {
    throw new Error("服务器地址为空");
  }
  assertHostnameAllowed(normalizedHost, policy, "服务器状态查询目标");

  if (net.isIP(normalizedHost)) {
    return {
      connectHost: normalizedHost,
      connectPort: port,
      handshakeHost: normalizedHost
    };
  }

  let srvRecords: Array<{ name: string; port: number }> = [];
  let srvTimer: ReturnType<typeof setTimeout> | undefined;
  try {
    srvRecords = await Promise.race([
      resolver.resolveSrv(normalizedHost),
      new Promise<never>((_, reject) => {
        srvTimer = setTimeout(() => reject(new Error("SRV timeout")), 2_000);
      })
    ]);
  } catch {
    // A missing SRV record is normal; connect directly.
  } finally {
    if (srvTimer) {
      clearTimeout(srvTimer);
    }
  }

  const srvRecord = srvRecords.find(
    (record) => record.name && record.name.replace(/\.$/, "") !== ""
  );
  if (srvRecord) {
    const srvHost = normalizeHostname(srvRecord.name);
    assertHostnameAllowed(srvHost, policy, "服务器状态 SRV 目标");
    const addresses = await resolver.lookup(srvHost);
    assertAddressesAllowed(addresses, policy, "服务器状态 SRV 目标");
    return {
      connectHost: addresses[0]!.address,
      connectPort: srvRecord.port,
      handshakeHost: normalizedHost
    };
  }

  const addresses = await resolver.lookup(normalizedHost);
  assertAddressesAllowed(addresses, policy, "服务器状态查询目标");
  return {
    connectHost: addresses[0]!.address,
    connectPort: port,
    handshakeHost: normalizedHost
  };
}

async function queryJavaStatus(
  host: string,
  port: number,
  timeoutMs: number,
  policy: StatusTargetPolicy,
  resolver: StatusDnsResolver
): Promise<Record<string, unknown>> {
  const target = await resolveServerStatusTarget(host, port, policy, resolver);
  return new Promise<Record<string, unknown>>((resolve, reject) => {
    let settled = false;
    let received = Buffer.alloc(0);
    const socket = net.createConnection({
      host: target.connectHost,
      port: target.connectPort
    });
    const finish = (error: Error | null, value?: Record<string, unknown>): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      if (error) {
        reject(error);
      } else {
        resolve(value ?? {});
      }
    };
    const timer = setTimeout(
      () => finish(new Error("服务器状态查询超时")),
      timeoutMs
    );

    socket.setNoDelay(true);
    socket.once("error", (error) => finish(error));
    socket.once("connect", () => {
      try {
        const handshakePayload = Buffer.concat([
          Buffer.from([0x00]),
          encodeVarInt(767),
          encodeString(target.handshakeHost),
          Buffer.from([(target.connectPort >> 8) & 0xff, target.connectPort & 0xff]),
          Buffer.from([0x01])
        ]);
        socket.write(packet(handshakePayload));
        socket.write(Buffer.from([0x01, 0x00]));
      } catch (error) {
        finish(error instanceof Error ? error : new Error("无法构造状态查询"));
      }
    });

    socket.on("data", (chunk) => {
      received = Buffer.concat([received, chunk]);
      if (received.length > MAX_RESPONSE_BYTES) {
        finish(new Error("服务器状态响应过大"));
        return;
      }
      const lengthHeader = decodeVarInt(received, 0);
      if (!lengthHeader) {
        return;
      }
      const expectedLength = lengthHeader.bytes + lengthHeader.value;
      if (received.length < expectedLength) {
        return;
      }
      try {
        const body = received.subarray(lengthHeader.bytes, expectedLength);
        const packetId = decodeVarInt(body, 0);
        if (!packetId || packetId.value !== 0x00) {
          throw new Error("服务器返回了非状态响应");
        }
        const stringLength = decodeVarInt(body, packetId.bytes);
        if (!stringLength) {
          throw new Error("服务器状态响应缺少 JSON 长度");
        }
        const start = packetId.bytes + stringLength.bytes;
        const end = start + stringLength.value;
        if (end > body.length) {
          throw new Error("服务器状态 JSON 长度越界");
        }
        const parsed = JSON.parse(body.subarray(start, end).toString("utf8")) as unknown;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          throw new Error("服务器状态 JSON 格式错误");
        }
        finish(null, parsed as Record<string, unknown>);
      } catch (error) {
        finish(error instanceof Error ? error : new Error("服务器状态解析失败"));
      }
    });

    socket.once("close", () => {
      if (!settled) {
        finish(new Error("服务器在返回状态前关闭了连接"));
      }
    });
  });
}

function cleanMotd(value: unknown): string | null {
  if (!value) {
    return null;
  }
  if (typeof value === "string") {
    return value.replace(/\u00a7./g, "").trim() || null;
  }
  if (typeof value === "object" && value !== null && "clean" in value) {
    const clean = (value as { clean?: unknown }).clean;
    if (typeof clean === "string") {
      return clean.trim() || null;
    }
  }
  if (typeof value === "object" && value !== null) {
    const component = value as { text?: unknown; extra?: unknown };
    let text = typeof component.text === "string" ? component.text : "";
    if (Array.isArray(component.extra)) {
      text += component.extra.map((part) => cleanMotd(part) ?? "").join("");
    } else if (typeof component.extra === "string") {
      text += component.extra;
    }
    return text.replace(/\u00a7./g, "").trim() || null;
  }
  if (Array.isArray(value)) {
    return (
      value
        .map((part) => (typeof part === "string" ? part : (part as { text?: string }).text ?? ""))
        .join("")
        .replace(/\u00a7./g, "")
        .trim() || null
    );
  }
  return null;
}

export class MinecraftStatusService implements StatusProvider {
  private readonly cache = new Map<string, CacheEntry>();
  private readonly inFlight = new Map<string, Promise<ServerStatus>>();
  private readonly policy: StatusTargetPolicy;
  private readonly resolver: StatusDnsResolver;

  constructor(
    options: { policy?: StatusTargetPolicy; resolver?: StatusDnsResolver } = {}
  ) {
    this.policy = options.policy ?? runtimeStatusPolicy();
    this.resolver = options.resolver ?? defaultDnsResolver;
  }

  async getStatus(host: string, port: number): Promise<ServerStatus> {
    const key = `${host}:${port}`;
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }

    const active = this.inFlight.get(key);
    if (active) {
      return active;
    }

    const request = this.query(host, port)
      .then((value) => {
        this.cache.set(key, {
          expiresAt: Date.now() + env.statusCacheMs,
          value
        });
        return value;
      })
      .finally(() => {
        this.inFlight.delete(key);
      });

    this.inFlight.set(key, request);
    return request;
  }

  invalidate(): void {
    this.cache.clear();
  }

  private async query(host: string, port: number): Promise<ServerStatus> {
    const startedAt = Date.now();
    try {
      const result = (await queryJavaStatus(
        host,
        port,
        Math.min(env.requestTimeoutMs, 5_000),
        this.policy,
        this.resolver
      )) as {
        players?: { online?: number; max?: number };
        version?: { name?: string };
        description?: unknown;
        motd?: unknown;
        favicon?: string;
      };

      return {
        online: true,
        host,
        port,
        playersOnline:
          typeof result.players?.online === "number" ? result.players.online : null,
        playersMax: typeof result.players?.max === "number" ? result.players.max : null,
        latencyMs: Math.max(0, Date.now() - startedAt),
        version: result.version?.name ?? null,
        motd: cleanMotd(result.description ?? result.motd),
        favicon: result.favicon ?? null,
        checkedAt: new Date().toISOString(),
        error: null
      };
    } catch (error) {
      return {
        online: false,
        host,
        port,
        playersOnline: null,
        playersMax: null,
        latencyMs: null,
        version: null,
        motd: null,
        favicon: null,
        checkedAt: new Date().toISOString(),
        error: error instanceof Error ? error.message : "服务器状态查询失败"
      };
    }
  }
}
