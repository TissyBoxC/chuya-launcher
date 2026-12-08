import net from "node:net";
import { z } from "zod";
import { env } from "../env";
import {
  isLocalOrInternalHostname,
  isPrivateOrReservedAddress,
  normalizeForgotPasswordUrl
} from "./url-policy";

function serviceUrlSchema(fieldLabel: string) {
  return z
    .string()
    .trim()
    .url(
      `请输入完整 URL（${fieldLabel}），例如 https://chuya.103-79-184-61.sslip.io/api/yggdrasil`
    );
}

const avatarUrlTemplateSchema = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .superRefine((value, context) => {
    if (!value.includes("{uuid}") && !value.includes("{username}")) {
      context.addIssue({
        code: "custom",
        message: "头像地址模板必须包含 {uuid} 或 {username} 占位符。"
      });
      return;
    }
    try {
      new URL(
        value
          .replaceAll("{uuid}", "0123456789abcdef0123456789abcdef")
          .replaceAll("{username}", "player")
      );
    } catch {
      context.addIssue({ code: "custom", message: "头像地址模板不是完整 URL。" });
    }
  });

export const loginSchema = z.object({
  username: z.string().trim().min(1, "请输入账号").max(254, "账号过长"),
  password: z.string().min(1, "请输入密码").max(256, "密码过长"),
  clientToken: z.string().trim().min(1).max(128).optional(),
  launcherVersion: z.string().trim().max(32).optional(),
  profileId: z.string().trim().min(1).max(64).optional(),
  profileName: z.string().trim().min(1).max(64).optional()
});

export const refreshSchema = z.object({
  sessionToken: z.string().trim().min(20).max(512).optional(),
  launcherVersion: z.string().trim().max(32).optional()
});

export const logoutSchema = z.object({
  sessionToken: z.string().trim().min(20).max(512).optional()
});

export const oauthLoginSchema = z.object({
  accessToken: z.string().trim().min(1).max(16_384),
  refreshToken: z.string().trim().min(1).max(16_384),
  launcherVersion: z.string().trim().max(32).optional()
});

export const adminLoginSchema = z.object({
  username: z.string().trim().min(1).max(128),
  password: z.string().min(1).max(256)
});

const SERVER_HOST_INVALID_MESSAGE =
  "服务器地址必须是域名、IPv4 或合法 IPv6 字面量，不能包含端口、斜杠或空格";

function normalizeServerHostLiteral(value: string): string | null {
  let host = value;
  if (host.startsWith("[") || host.endsWith("]")) {
    if (!host.startsWith("[") || !host.endsWith("]")) {
      return null;
    }
    host = host.slice(1, -1);
    if (!host || /[\s/\\[\]]/.test(host) || net.isIP(host) !== 6) {
      return null;
    }
    return host;
  }
  if (!host || /[\s/\\[\]]/.test(host)) {
    return null;
  }
  if (host.includes(":") && net.isIP(host) !== 6) {
    return null;
  }
  return host;
}

export const configPatchSchema = z
  .object({
    serverName: z.string().trim().min(1).max(40),
    serverTagline: z.string().trim().min(1).max(120),
    serverHost: z
      .string()
      .trim()
      .min(1)
      .max(253)
      .superRefine((value, context) => {
        const host = normalizeServerHostLiteral(value);
        if (!host) {
          context.addIssue({
            code: "custom",
            message: SERVER_HOST_INVALID_MESSAGE
          });
          return;
        }
        if (!env.isProduction || env.statusAllowPrivateNetwork) {
          return;
        }
        const normalized = host.replace(/\.$/, "").toLowerCase();
        if (
          isLocalOrInternalHostname(normalized) ||
          (net.isIP(normalized) !== 0 && isPrivateOrReservedAddress(normalized))
        ) {
          context.addIssue({
            code: "custom",
            message:
              "生产环境服务器状态地址不能使用本机、回环或私网地址；如服务器仅内网可达，请显式设置 STATUS_ALLOW_PRIVATE_NETWORK=true。"
          });
        }
      }),
    serverPort: z.coerce.number().int().min(1).max(65_535),
    serverDescription: z.string().trim().max(300),
    yggdrasilBaseUrl: serviceUrlSchema("Yggdrasil API 地址"),
    skinSiteUrl: serviceUrlSchema("皮肤站地址"),
    oauthIssuerUrl: serviceUrlSchema("OAuth 授权服务地址"),
    oauthClientId: z
      .string()
      .trim()
      .regex(
        /^[A-Za-z0-9._-]{1,64}$/,
        "OAuth 客户端 ID 只能包含字母、数字、点、下划线和短横线，长度 1-64。"
      ),
    registrationUrl: serviceUrlSchema("注册地址"),
    forgotPasswordUrl: serviceUrlSchema("找回密码地址").transform(
      normalizeForgotPasswordUrl
    ),
    avatarUrlTemplate: avatarUrlTemplateSchema,
    defaultVersion: z.string().trim().min(1).max(80),
    gameVersion: z.string().trim().min(1).max(40),
    loaderVersion: z.string().trim().min(1).max(80),
    minMemoryMb: z.coerce.number().int().min(512).max(65_536),
    maxMemoryMb: z.coerce.number().int().min(1024).max(262_144),
    defaultMemoryMb: z.coerce.number().int().min(512).max(262_144),
    recommendedJavaMajor: z.coerce.number().int().min(8).max(64),
    autoConnect: z.boolean(),
    forceExitOnEsc: z.boolean(),
    allowMultiplayerScreen: z.boolean(),
    maintenanceMode: z.boolean(),
    maintenanceMessage: z.string().trim().min(1).max(500),
    launcherMinVersion: z.string().trim().min(1).max(32),
    announcementFallback: z.string().trim().min(1).max(500)
  })
  .partial()
  .strict();

export const launcherConfigSchema = configPatchSchema;

export const announcementSchema = z.object({
  title: z.string().trim().min(1, "请输入公告标题").max(80),
  body: z.string().trim().min(1, "请输入公告内容").max(10_000),
  category: z.string().trim().min(1).max(24).default("更新"),
  pinned: z.boolean().default(false),
  published: z.boolean().default(true),
  sortOrder: z.coerce.number().int().min(-10_000).max(10_000).default(0),
  publishedAt: z.coerce.date().optional()
});

export const announcementUpdateSchema = z
  .object({
    title: z.string().trim().min(1).max(80),
    body: z.string().trim().min(1).max(10_000),
    category: z.string().trim().min(1).max(24),
    pinned: z.boolean(),
    published: z.boolean(),
    sortOrder: z.coerce.number().int().min(-10_000).max(10_000),
    publishedAt: z.coerce.date()
  })
  .partial()
  .strict();

export const userQuerySchema = z.object({
  query: z.string().trim().max(80).optional().default(""),
  banned: z.enum(["all", "true", "false"]).optional().default("all"),
  page: z.coerce.number().int().min(1).max(100_000).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).optional().default(20)
});

export const sessionQuerySchema = z.object({
  query: z.string().trim().max(80).optional().default(""),
  userId: z.string().trim().min(1).max(64).optional(),
  status: z.enum(["active", "all", "expired", "revoked"]).optional().default("active"),
  page: z.coerce.number().int().min(1).max(100_000).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).optional().default(20)
});

export const banUserSchema = z.object({
  banned: z.boolean(),
  reason: z.string().trim().max(300).optional().default("")
});

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).max(100_000).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).optional().default(20)
});
