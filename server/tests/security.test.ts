import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  createOpaqueToken,
  decryptSecret,
  encryptSecret,
  hashIp,
  hashToken,
  hyphenateUuid,
  normalizeUuid,
  timingSafeStringEqual
} from "../src/lib/crypto";

describe("安全工具", () => {
  it("AES-256-GCM 加密可逆且每次 IV 不同", () => {
    const plain = "mc-access-token-sensitive";
    const first = encryptSecret(plain);
    const second = encryptSecret(plain);
    expect(first).not.toBe(second);
    expect(first).not.toContain(plain);
    expect(decryptSecret(first)).toBe(plain);
    expect(decryptSecret(second)).toBe(plain);
  });

  it("会话令牌与 IP 哈希不可逆", () => {
    const token = createOpaqueToken();
    expect(token.length).toBeGreaterThan(40);
    expect(hashToken(token)).toHaveLength(64);
    expect(hashToken(token)).not.toBe(token);
    expect(hashIp("127.0.0.1")).toHaveLength(32);
    expect(hashIp(undefined)).toBeNull();
  });

  it("UUID 规范化与格式兼容", () => {
    const raw = "0123456789ABCDEF0123456789ABCDEF";
    expect(normalizeUuid(raw)).toBe("0123456789abcdef0123456789abcdef");
    expect(hyphenateUuid(raw)).toBe("01234567-89ab-cdef-0123-456789abcdef");
    expect(hyphenateUuid(hyphenateUuid(raw))).toBe(
      "01234567-89ab-cdef-0123-456789abcdef"
    );
  });

  it("常量时间字符串比较", () => {
    expect(timingSafeStringEqual("abc", "abc")).toBe(true);
    expect(timingSafeStringEqual("abc", "abd")).toBe(false);
    expect(timingSafeStringEqual("abc", "abcd")).toBe(false);
    expect(
      timingSafeStringEqual(
        crypto.createHash("sha256").update("x").digest("hex"),
        crypto.createHash("sha256").update("x").digest("hex")
      )
    ).toBe(true);
  });
});
