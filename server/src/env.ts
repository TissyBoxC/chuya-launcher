import crypto from "node:crypto";
import path from "node:path";
import dotenv from "dotenv";
import {
  parseBoundedIntegerEnv,
  parseBooleanEnv,
  parseDurationEnv
} from "./lib/env-parse";

dotenv.config({ path: path.resolve(__dirname, "..", ".env"), quiet: true });

const nodeEnv = process.env.NODE_ENV ?? "development";
if (!["development", "production", "test"].includes(nodeEnv)) {
  throw new Error(
    `NODE_ENV 配置无效：${nodeEnv}。只允许 development、production 或 test。`
  );
}
const isProduction = nodeEnv === "production";
const isTest = nodeEnv === "test";

if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL = isTest ? "file:./test.db" : "file:./dev.db";
}

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === "") {
    return fallback;
  }
  return ["1", "true", "yes", "on"].includes(value.toLowerCase());
}

function parseOrigins(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}

function parseLogLevel(value: string | undefined, fallback: string): string {
  const normalized = value?.trim().toLowerCase() ?? "";
  if (!normalized) {
    return fallback;
  }
  const allowed = new Set(["fatal", "error", "warn", "info", "debug", "trace", "silent"]);
  if (!allowed.has(normalized)) {
    throw new Error(`LOG_LEVEL 配置无效：${value}。`);
  }
  return normalized;
}

function requiredSecret(name: string, developmentDefault: string): string {
  const value = process.env[name]?.trim() || developmentDefault;
  if (isProduction) {
    const insecure =
      value.length < 32 ||
      value.toLowerCase().includes("dev-only") ||
      value.toLowerCase().includes("change-me") ||
      value.toLowerCase().includes("example");
    if (insecure) {
      throw new Error(
        `${name} 在 production 环境必须替换为至少 32 字符的随机值，当前配置不安全。`
      );
    }
  }
  return value;
}

const adminPassword = process.env.ADMIN_PASSWORD?.trim() || "change-me-before-deploy";
const adminPasswordHash = process.env.ADMIN_PASSWORD_HASH?.trim() || "";
const adminUsername = process.env.ADMIN_USERNAME?.trim() || "admin";

if (isProduction) {
  if (
    adminPasswordHash &&
    !/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(adminPasswordHash)
  ) {
    throw new Error(
      "ADMIN_PASSWORD_HASH 不是有效的 bcrypt 哈希，请使用 npm run secrets 重新生成。"
    );
  }
  if (!adminPasswordHash && (adminPassword === "change-me-before-deploy" || adminPassword.length < 12)) {
    throw new Error(
      "production 环境必须设置强 ADMIN_PASSWORD，或提供 ADMIN_PASSWORD_HASH（bcrypt）。"
    );
  }
  if (adminUsername.toLowerCase() === "admin" && !adminPasswordHash) {
    // A stable admin username is acceptable; this only documents the warning without blocking.
    // eslint-disable-next-line no-console
    console.warn("[security] 生产环境仍在使用默认管理员用户名 admin，建议在 .env 中修改。");
  }
}

const trustProxyRaw = process.env.TRUST_PROXY?.trim();
const trustProxy =
  trustProxyRaw && trustProxyRaw !== "false"
    ? trustProxyRaw === "true"
      ? true
      : /^\d+$/.test(trustProxyRaw)
        ? Number(trustProxyRaw)
        : trustProxyRaw.split(",").map((entry) => entry.trim())
    : false;

export const env = Object.freeze({
  nodeEnv,
  isProduction,
  isTest,
  host: process.env.HOST?.trim() || "0.0.0.0",
  port: parseBoundedIntegerEnv("PORT", process.env.PORT, 3000, 1, 65_535),
  databaseUrl: process.env.DATABASE_URL!,
  jwtSecret: requiredSecret(
    "JWT_SECRET",
    "dev-only-jwt-secret-change-me-please-32-chars-minimum"
  ),
  tokenEncryptionSecret: requiredSecret(
    "TOKEN_ENCRYPTION_KEY",
    "dev-only-encryption-key-change-me-before-production"
  ),
  adminUsername,
  adminPassword,
  adminPasswordHash,
  adminJwtExpiresIn: parseDurationEnv(
    "ADMIN_JWT_EXPIRES_IN",
    process.env.ADMIN_JWT_EXPIRES_IN,
    "8h"
  ),
  sessionTtlDays: parseBoundedIntegerEnv(
    "SESSION_TTL_DAYS",
    process.env.SESSION_TTL_DAYS,
    7,
    1,
    90
  ),
  corsOrigins: parseOrigins(process.env.CORS_ORIGINS),
  publicBaseUrl: process.env.PUBLIC_BASE_URL?.trim() || "http://localhost:3000",
  trustProxy,
  logLevel: parseLogLevel(
    process.env.LOG_LEVEL,
    isTest ? "silent" : "info"
  ),
  requestTimeoutMs: parseBoundedIntegerEnv(
    "REQUEST_TIMEOUT_MS",
    process.env.REQUEST_TIMEOUT_MS,
    15_000,
    1_000,
    120_000
  ),
  statusCacheMs: parseBoundedIntegerEnv(
    "STATUS_CACHE_MS",
    process.env.STATUS_CACHE_MS,
    15_000,
    1_000,
    3_600_000
  ),
  statusAllowPrivateNetwork: parseBooleanEnv(
    "STATUS_ALLOW_PRIVATE_NETWORK",
    process.env.STATUS_ALLOW_PRIVATE_NETWORK,
    !isProduction
  ),
  serviceAllowPrivateNetwork: parseBooleanEnv(
    "SERVICE_ALLOW_PRIVATE_NETWORK",
    process.env.SERVICE_ALLOW_PRIVATE_NETWORK,
    !isProduction
  ),
  sessionPepper: crypto
    .createHash("sha256")
    .update(`session-pepper:${process.env.JWT_SECRET ?? "dev"}`)
    .digest("hex")
});
