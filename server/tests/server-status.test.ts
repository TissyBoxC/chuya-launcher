import net, { type AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  MinecraftStatusService,
  resolveServerStatusTarget,
  type StatusDnsResolver,
  type StatusTargetPolicy
} from "../src/services/server-status";

function encodeVarInt(value: number): Buffer {
  const bytes: number[] = [];
  let remaining = value;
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

function encodeString(value: string): Buffer {
  const bytes = Buffer.from(value, "utf8");
  return Buffer.concat([encodeVarInt(bytes.length), bytes]);
}

let server: net.Server;
let port: number;

beforeAll(async () => {
  server = net.createServer((socket) => {
    socket.once("data", () => {
      const status = JSON.stringify({
        version: { name: "NeoForge 21.1.268", protocol: 767 },
        players: { online: 7, max: 60 },
        description: { text: "初芽 · 科技冒险" },
        favicon: "data:image/png;base64,AA=="
      });
      const body = Buffer.concat([Buffer.from([0x00]), encodeString(status)]);
      socket.write(Buffer.concat([encodeVarInt(body.length), body]));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve()))
  );
});

describe("原生 Minecraft Server List Ping", () => {
  it("解析在线人数、版本、MOTD 和图标", async () => {
    const service = new MinecraftStatusService();
    const status = await service.getStatus("127.0.0.1", port);
    expect(status.online).toBe(true);
    expect(status.playersOnline).toBe(7);
    expect(status.playersMax).toBe(60);
    expect(status.version).toBe("NeoForge 21.1.268");
    expect(status.motd).toBe("初芽 · 科技冒险");
    expect(status.favicon).toContain("data:image/png");
    expect(status.error).toBeNull();
  });

  it("连接失败时优雅返回离线状态而不是抛异常", async () => {
    const service = new MinecraftStatusService();
    const status = await service.getStatus("127.0.0.1", 1);
    expect(status.online).toBe(false);
    expect(status.playersOnline).toBeNull();
    expect(status.error).toBeTruthy();
  });
});

const productionPolicy: StatusTargetPolicy = {
  isProduction: true,
  allowPrivateNetwork: false
};

function fakeResolver(
  records: Record<string, Array<{ address: string; family: 4 | 6 }>>,
  srv: Record<string, Array<{ name: string; port: number }>> = {}
): StatusDnsResolver {
  return {
    async resolveSrv(hostname) {
      if (srv[hostname]) {
        return srv[hostname]!;
      }
      throw new Error("ENOTFOUND");
    },
    async lookup(hostname) {
      if (records[hostname]) {
        return records[hostname]!;
      }
      throw new Error("ENOTFOUND");
    }
  };
}

describe("服务器状态查询 SSRF 防护", () => {
  it.each([
    "127.0.0.1",
    "10.0.0.1",
    "172.16.0.1",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "::1",
    "[::1]",
    "[::ffff:127.0.0.1]",
    "fd00::1",
    "fe80::1",
    "localhost",
    "mc.internal",
    "server.local"
  ])("生产环境拒绝私网/本机目标 %s", async (host) => {
    await expect(
      resolveServerStatusTarget(host, 25565, productionPolicy)
    ).rejects.toThrow(/不允许|回环|内网/);
  });

  it("生产环境允许公网地址并固定使用已解析 IP", async () => {
    const resolver = fakeResolver({
      "mc.example.com": [{ address: "1.1.1.1", family: 4 }]
    });
    const target = await resolveServerStatusTarget(
      "mc.example.com",
      25565,
      productionPolicy,
      resolver
    );
    expect(target).toEqual({
      connectHost: "1.1.1.1",
      connectPort: 25565,
      handshakeHost: "mc.example.com"
    });
  });

  it("开发/测试环境接受方括号 IPv6 字面量并规范化", async () => {
    const target = await resolveServerStatusTarget("[::1]", 25565, {
      isProduction: false,
      allowPrivateNetwork: true
    });
    expect(target).toEqual({
      connectHost: "::1",
      connectPort: 25565,
      handshakeHost: "::1"
    });
  });

  it("生产环境拒绝解析到私网的公网域名", async () => {
    const resolver = fakeResolver({
      "evil.example.com": [{ address: "10.10.10.10", family: 4 }]
    });
    await expect(
      resolveServerStatusTarget("evil.example.com", 25565, productionPolicy, resolver)
    ).rejects.toThrow(/解析到回环、内网或保留地址/);
  });

  it("生产环境拒绝指向私网的 SRV 目标", async () => {
    const resolver = fakeResolver(
      {
        "internal-mc.example.com": [{ address: "192.168.10.20", family: 4 }]
      },
      {
        "mc.example.com": [{ name: "internal-mc.example.com.", port: 25566 }]
      }
    );
    await expect(
      resolveServerStatusTarget("mc.example.com", 25565, productionPolicy, resolver)
    ).rejects.toThrow(/解析到回环、内网或保留地址/);
  });

  it("开发/测试环境仍允许本机联调地址", async () => {
    const service = new MinecraftStatusService({
      policy: { isProduction: false, allowPrivateNetwork: true }
    });
    const status = await service.getStatus("127.0.0.1", port);
    expect(status.online).toBe(true);
  });

  it("生产策略下状态服务对私网目标返回离线而不是抛异常", async () => {
    const service = new MinecraftStatusService({ policy: productionPolicy });
    const status = await service.getStatus("127.0.0.1", port);
    expect(status.online).toBe(false);
    expect(status.error).toMatch(/不允许|回环|内网/);
  });
});
