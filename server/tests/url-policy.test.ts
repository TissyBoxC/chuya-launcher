import { describe, expect, it } from "vitest";
import {
  isLocalOrInternalHostname,
  isPrivateOrReservedAddress,
  normalizeForgotPasswordUrl,
  resolveSafeRemoteTarget,
  validateServiceUrl
} from "../src/lib/url-policy";

describe("服务 URL 生产安全策略", () => {
  it("生产环境只允许 HTTPS", () => {
    expect(() =>
      validateServiceUrl("http://skin.example.com/api/yggdrasil", {
        isProduction: true
      })
    ).toThrow(/必须使用 HTTPS/);
    expect(() =>
      validateServiceUrl("http://127.0.0.1:8080/api/yggdrasil", {
        isProduction: true
      })
    ).toThrow(/必须使用 HTTPS/);
    expect(
      validateServiceUrl("https://skin.example.com/api/yggdrasil", {
        isProduction: true
      }).protocol
    ).toBe("https:");
  });

  it("开发/测试只允许 localhost 使用 HTTP", () => {
    expect(
      validateServiceUrl("http://127.0.0.1:8080/api/yggdrasil", {
        isProduction: false
      }).hostname
    ).toBe("127.0.0.1");
    expect(
      validateServiceUrl("http://localhost:8080", { isProduction: false }).hostname
    ).toBe("localhost");
    expect(() =>
      validateServiceUrl("http://skin.example.com", { isProduction: false })
    ).toThrow(/localhost/);
  });

  it("拒绝 URL 内嵌凭据和非 HTTP(S) 协议", () => {
    expect(() =>
      validateServiceUrl("https://user:pass@skin.example.com", {
        isProduction: true
      })
    ).toThrow(/用户名或密码/);
    expect(() =>
      validateServiceUrl("file:///etc/passwd", { isProduction: true })
    ).toThrow(/HTTP/);
  });

  it("生产环境拒绝字面量私网、回环和保留地址", () => {
    for (const url of [
      "https://10.0.0.5",
      "https://10.0.0.5/api/yggdrasil",
      "https://192.168.1.2",
      "https://172.16.0.10",
      "https://127.0.0.1",
      "https://[::1]",
      "https://[::]",
      "https://[fc00::1]",
      "https://[fd12:3456::1]",
      "https://[fe80::1]",
      "https://[2001:db8::1]",
      "https://[::ffff:127.0.0.1]",
      "https://[0:0:0:0:0:ffff:127.0.0.1]",
      "https://[::ffff:7f00:1]",
      "https://[64:ff9b::127.0.0.1]",
      "https://localhost",
      "https://localhost.localdomain"
    ]) {
      expect(() => validateServiceUrl(url, { isProduction: true }), url).toThrow(
        /回环|私网|保留|内部域名/
      );
    }
  });

  it("生产环境允许公网 HTTPS，并可通过显式开关放行内网地址", () => {
    expect(
      validateServiceUrl("https://skin.example.com/api/yggdrasil", {
        isProduction: true
      }).hostname
    ).toBe("skin.example.com");
    expect(
      validateServiceUrl("https://[2001:4860:4860::8888]", {
        isProduction: true
      }).hostname
    ).toBe("[2001:4860:4860::8888]");
    expect(
      validateServiceUrl("https://10.0.0.5/api/yggdrasil", {
        isProduction: true,
        allowPrivateNetwork: true
      }).hostname
    ).toBe("10.0.0.5");
    expect(
      validateServiceUrl("https://[::ffff:127.0.0.1]", {
        isProduction: true,
        allowPrivateNetwork: true
      }).hostname
    ).toBe("[::ffff:7f00:1]");
  });

  it("识别私网、回环和保留 IP", () => {
    for (const address of [
      "127.0.0.1",
      "10.0.0.1",
      "172.16.0.1",
      "192.168.1.1",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "::1",
      "fc00::1",
      "fe80::1",
      "::ffff:127.0.0.1",
      "::ffff:7f00:1",
      "::ffff:a00:1",
      "0:0:0:0:0:ffff:127.0.0.1",
      "0:0:0:0:0:ffff:7f00:1",
      "0:0:0:0:0:ffff:192.168.1.1",
      "64:ff9b::127.0.0.1",
      "64:ff9b::7f00:1",
      "64:ff9b:1::1",
      "::",
      "0:0:0:0:0:0:0:0",
      "2001:db8::1",
      "2002:7f00:1::1",
      "ff02::1"
    ]) {
      expect(isPrivateOrReservedAddress(address), address).toBe(true);
    }
    expect(isPrivateOrReservedAddress("8.8.8.8")).toBe(false);
    expect(isPrivateOrReservedAddress("1.1.1.1")).toBe(false);
    expect(isPrivateOrReservedAddress("2606:4700:4700::1111")).toBe(false);
    expect(isPrivateOrReservedAddress("2001:4860:4860::8888")).toBe(false);
  });

  it("禁止头像代理解析到本机或私网", async () => {
    await expect(
      resolveSafeRemoteTarget("http://127.0.0.1:8080/avatar.png", {
        isProduction: false,
        allowPrivateNetwork: false
      })
    ).rejects.toThrow(/回环、内网或保留地址/);
    await expect(
      resolveSafeRemoteTarget("http://localhost/avatar.png", {
        isProduction: false,
        allowPrivateNetwork: false
      })
    ).rejects.toThrow(/本机或内网/);
  });

  it("识别本机与内网域名", () => {
    for (const host of [
      "localhost",
      "api.localhost",
      "server.local",
      "metadata.internal",
      "127.0.0.1",
      "::1"
    ]) {
      expect(isLocalOrInternalHostname(host), host).toBe(true);
    }
    expect(isLocalOrInternalHostname("mc.example.com")).toBe(false);
    expect(isLocalOrInternalHostname("8.8.8.8")).toBe(false);
  });

  it("规范化旧版找回密码地址并保留 query/fragment", () => {
    expect(normalizeForgotPasswordUrl("https://skin.example.com/auth/password")).toBe(
      "https://skin.example.com/auth/forgot"
    );
    expect(normalizeForgotPasswordUrl("https://skin.example.com/auth/password/")).toBe(
      "https://skin.example.com/auth/forgot"
    );
    expect(
      normalizeForgotPasswordUrl(
        "https://skin.example.com/auth/password?from=launcher"
      )
    ).toBe("https://skin.example.com/auth/forgot?from=launcher");
    expect(
      normalizeForgotPasswordUrl("https://skin.example.com/auth/password#reset")
    ).toBe("https://skin.example.com/auth/forgot#reset");
    expect(
      normalizeForgotPasswordUrl(
        "https://skin.example.com/auth/password/?from=launcher#reset"
      )
    ).toBe("https://skin.example.com/auth/forgot?from=launcher#reset");
    expect(
      normalizeForgotPasswordUrl("https://skin.example.com/portal/auth/password/")
    ).toBe("https://skin.example.com/portal/auth/forgot");
  });
});
