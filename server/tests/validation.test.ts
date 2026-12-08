import { describe, expect, it } from "vitest";
import { configPatchSchema } from "../src/lib/validation";

function parseServerHost(serverHost: string) {
  return configPatchSchema.safeParse({ serverHost });
}

describe("管理台服务器地址校验", () => {
  it.each([
    "mc.example.com",
    "mc.chuya.test",
    "127.0.0.1",
    "::1",
    "::",
    "0:0:0:0:0:ffff:127.0.0.1",
    "2001:4860:4860::8888",
    "[::1]",
    "[0:0:0:0:0:ffff:127.0.0.1]",
    "[2001:db8::1]"
  ])("接受域名、IPv4 与 IPv6 字面量 %s", (serverHost) => {
    const result = parseServerHost(serverHost);
    expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
  });

  it.each([
    "mc.example.com:25565",
    "[::1]:25565",
    "::1/64",
    "[::1",
    "::1]",
    "[127.0.0.1]",
    "mc example.com",
    "https://mc.example.com",
    "::gggg"
  ])("拒绝端口、斜杠、空格或非法 IPv6 %s", (serverHost) => {
    const result = parseServerHost(serverHost);
    expect(result.success, serverHost).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toContain("合法 IPv6");
    }
  });

  it("拒绝空服务器地址", () => {
    expect(parseServerHost("").success).toBe(false);
  });

  it("接受 OAuth 授权服务地址与客户端 ID", () => {
    const result = configPatchSchema.safeParse({
      oauthIssuerUrl: "https://auth.chuya.103-79-184-61.sslip.io",
      oauthClientId: "launcher.prod_1"
    });
    expect(result.success).toBe(true);
  });

  it.each(["", "含空格 client", "a".repeat(65), "client/id"])(
    "拒绝非法 OAuth 客户端 ID：%s",
    (oauthClientId) => {
      const result = configPatchSchema.safeParse({ oauthClientId });
      expect(result.success).toBe(false);
    }
  );
});
