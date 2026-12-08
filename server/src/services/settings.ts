import type { LauncherConfig } from "@prisma/client";
import { prisma } from "../db";
import { env } from "../env";
import { CHUYA_PRODUCTION_CONFIG } from "../lib/default-config";
import {
  validateAvatarUrlTemplate,
  validateServiceUrl
} from "../lib/url-policy";

export async function ensureLauncherConfig(): Promise<LauncherConfig> {
  return prisma.launcherConfig.upsert({
    where: { id: "default" },
    create: { id: "default", ...CHUYA_PRODUCTION_CONFIG },
    update: {}
  });
}

export async function getLauncherConfig(): Promise<LauncherConfig> {
  const existing = await prisma.launcherConfig.findUnique({ where: { id: "default" } });
  return existing ?? ensureLauncherConfig();
}

export function assertLauncherConfigUrlSecurity(
  config: Pick<
    LauncherConfig,
    | "yggdrasilBaseUrl"
    | "skinSiteUrl"
    | "oauthIssuerUrl"
    | "registrationUrl"
    | "forgotPasswordUrl"
    | "avatarUrlTemplate"
  >
): void {
  const policy = {
    isProduction: env.isProduction,
    allowPrivateNetwork: env.serviceAllowPrivateNetwork
  };
  validateServiceUrl(config.yggdrasilBaseUrl, policy, "Yggdrasil API 地址");
  validateServiceUrl(config.skinSiteUrl, policy, "皮肤站地址");
  const oauthIssuer = validateServiceUrl(
    config.oauthIssuerUrl,
    policy,
    "OAuth 授权服务地址"
  );
  if (oauthIssuer.protocol !== "https:") {
    throw new Error("OAuth 授权服务地址必须使用 HTTPS。");
  }
  if (oauthIssuer.username || oauthIssuer.password || oauthIssuer.search || oauthIssuer.hash) {
    throw new Error("OAuth 授权服务地址不能包含账号密码、查询参数或片段。");
  }
  validateServiceUrl(config.registrationUrl, policy, "注册地址");
  validateServiceUrl(config.forgotPasswordUrl, policy, "找回密码地址");
  validateAvatarUrlTemplate(config.avatarUrlTemplate, policy);
}

export function resolveAvatarUrl(
  template: string,
  identity: { uuid: string; username: string }
): string {
  return template
    .replaceAll("{uuid}", encodeURIComponent(identity.uuid))
    .replaceAll("{username}", encodeURIComponent(identity.username));
}

export function formatServerAddress(host: string, port: number): string {
  const bareHost = host.replace(/^\[|\]$/g, "");
  const displayHost =
    bareHost.includes(":") && !host.startsWith("[") ? `[${bareHost}]` : host;
  return port === 25565 ? displayHost : `${displayHost}:${port}`;
}

export function publicBootstrap(
  config: LauncherConfig,
  announcements: Array<{
    id: string;
    title: string;
    body: string;
    category: string;
    pinned: boolean;
    publishedAt: Date;
    updatedAt: Date;
  }>
) {
  const announcementFallback = config.announcementFallback.trim();
  const visibleAnnouncements =
    announcements.length > 0
      ? announcements
      : announcementFallback
        ? [
            {
              id: "launcher-fallback",
              title: `${config.serverName} · 世界公告`,
              body: announcementFallback,
              category: "系统",
              pinned: false,
              publishedAt: new Date(),
              updatedAt: new Date()
            }
          ]
        : [];

  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    app: {
      id: "chuya-launcher",
      name: config.serverName,
      tagline: config.serverTagline,
      gameVersion: config.gameVersion,
      loaderVersion: config.loaderVersion,
      launcherMinVersion: config.launcherMinVersion,
      maintenance: {
        enabled: config.maintenanceMode,
        message: config.maintenanceMessage
      }
    },
    server: {
      name: config.serverName,
      host: config.serverHost,
      port: config.serverPort,
      address: formatServerAddress(config.serverHost, config.serverPort),
      description: config.serverDescription,
      autoConnect: config.autoConnect,
      forceExitOnEsc: config.forceExitOnEsc,
      allowMultiplayerScreen: config.allowMultiplayerScreen
    },
    auth: {
      mode: "yggdrasil" as const,
      offlineLoginAllowed: false,
      yggdrasilBaseUrl: config.yggdrasilBaseUrl,
      skinSiteUrl: config.skinSiteUrl,
      oauthIssuerUrl: config.oauthIssuerUrl,
      oauthClientId: config.oauthClientId,
      registrationUrl: config.registrationUrl,
      registrationEnabled: config.registrationUrl.trim().length > 0,
      forgotPasswordUrl: config.forgotPasswordUrl,
      passwordResetEnabled: config.forgotPasswordUrl.trim().length > 0,
      emailVerification: {
        managedBy: "skin-site" as const,
        accountPortalUrl: config.skinSiteUrl
      },
      avatarUrlTemplate: config.avatarUrlTemplate
    },
    game: {
      defaultVersion: config.defaultVersion,
      minMemoryMb: config.minMemoryMb,
      maxMemoryMb: config.maxMemoryMb,
      defaultMemoryMb: Math.min(
        config.maxMemoryMb,
        Math.max(config.minMemoryMb, config.defaultMemoryMb)
      ),
      recommendedJavaMajor: config.recommendedJavaMajor
    },
    announcements: visibleAnnouncements.map((announcement) => ({
      id: announcement.id,
      title: announcement.title,
      body: announcement.body,
      category: announcement.category,
      pinned: announcement.pinned,
      publishedAt: announcement.publishedAt.toISOString(),
      updatedAt: announcement.updatedAt.toISOString()
    }))
  };
}

export type PublicBootstrap = ReturnType<typeof publicBootstrap>;
