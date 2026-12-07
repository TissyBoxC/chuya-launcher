import { describe, expect, it } from "vitest";
import {
  parseBoundedIntegerEnv,
  parseBooleanEnv,
  parseDurationEnv
} from "../src/lib/env-parse";

describe("严格环境变量解析", () => {
  it("接受合法整数并应用默认值", () => {
    expect(parseBoundedIntegerEnv("PORT", undefined, 3000, 1, 65535)).toBe(3000);
    expect(parseBoundedIntegerEnv("PORT", " 8080 ", 3000, 1, 65535)).toBe(8080);
    expect(
      parseBoundedIntegerEnv("REQUEST_TIMEOUT_MS", "15000", 15000, 1000, 120000)
    ).toBe(15000);
  });

  it.each(["abc", "1.5", "-1", "1e3", "+3000", "3000ms"])(
    "拒绝非法整数 %s",
    (raw) => {
      expect(() =>
        parseBoundedIntegerEnv("REQUEST_TIMEOUT_MS", raw, 15000, 1000, 120000)
      ).toThrow(/必须|范围/);
    }
  );

  it("拒绝超出上下限的整数", () => {
    expect(() =>
      parseBoundedIntegerEnv("STATUS_CACHE_MS", "999", 15000, 1000, 3600000)
    ).toThrow(/1000-3600000/);
    expect(() =>
      parseBoundedIntegerEnv("PORT", "65536", 3000, 1, 65535)
    ).toThrow(/1-65535/);
  });

  it("严格校验管理员 JWT 时长", () => {
    expect(parseDurationEnv("ADMIN_JWT_EXPIRES_IN", "8h", "8h")).toBe("8h");
    expect(parseDurationEnv("ADMIN_JWT_EXPIRES_IN", "30m", "8h")).toBe("30m");
    expect(() =>
      parseDurationEnv("ADMIN_JWT_EXPIRES_IN", "8 hours", "8h")
    ).toThrow(/s\/m\/h\/d/);
    expect(() =>
      parseDurationEnv("ADMIN_JWT_EXPIRES_IN", "30s", "8h")
    ).toThrow(/60 秒到 365 天/);
  });

  it("严格解析布尔环境变量", () => {
    expect(parseBooleanEnv("STATUS_ALLOW_PRIVATE_NETWORK", undefined, true)).toBe(
      true
    );
    for (const value of ["true", "1", "YES", "on"]) {
      expect(
        parseBooleanEnv("STATUS_ALLOW_PRIVATE_NETWORK", value, false)
      ).toBe(true);
    }
    for (const value of ["false", "0", "No", "off"]) {
      expect(
        parseBooleanEnv("STATUS_ALLOW_PRIVATE_NETWORK", value, true)
      ).toBe(false);
    }
    expect(() =>
      parseBooleanEnv("STATUS_ALLOW_PRIVATE_NETWORK", "sometimes", false)
    ).toThrow(/布尔值/);
  });
});
