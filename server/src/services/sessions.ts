import crypto from "node:crypto";
import type {
  LauncherConfig,
  LauncherSession,
  Prisma,
  User
} from "@prisma/client";
import { env } from "../env";
import { prisma } from "../db";
import {
  createOpaqueToken,
  decryptSecret,
  encryptSecret,
  hashIp,
  hashToken
} from "../lib/crypto";
import { ApiError } from "../lib/errors";
import { resolveAvatarUrl } from "./settings";
import type { YggdrasilAuthResult } from "./yggdrasil";

export type SessionWithUser = LauncherSession & { user: User };

export interface PublicPlayer {
  id: string;
  uuid: string;
  username: string;
  displayName: string | null;
  avatarUrl: string;
  banned: boolean;
  lastLoginAt: string | null;
}

export interface MinecraftSessionPayload {
  accessToken: string;
  clientToken: string;
  selectedProfile: {
    id: string;
    name: string;
  };
  availableProfiles: Array<{ id: string; name: string }>;
  userType: "mojang";
}

export interface PlayerAuthPayload {
  sessionToken: string;
  expiresAt: string;
  user: PublicPlayer;
  minecraft: MinecraftSessionPayload;
}

export function serializePublicPlayer(user: User, config: LauncherConfig): PublicPlayer {
  return {
    id: user.id,
    uuid: user.yggdrasilUuid,
    username: user.username,
    displayName: user.displayName,
    avatarUrl: resolveAvatarUrl(config.avatarUrlTemplate, {
      uuid: user.yggdrasilUuid,
      username: user.username
    }),
    banned: user.banned,
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null
  };
}

export async function createLauncherSession(input: {
  user: User;
  ygg: YggdrasilAuthResult;
  ip?: string;
  userAgent?: string;
  launcherVersion?: string;
  transaction?: Prisma.TransactionClient;
  auth?: {
    method: "password" | "oauth";
    refreshToken?: string;
    issuerUrl?: string;
  };
}): Promise<{ session: SessionWithUser; token: string; clientToken: string }> {
  const token = createOpaqueToken();
  const now = Date.now();
  const expiresAt = new Date(now + env.sessionTtlDays * 24 * 60 * 60 * 1000);
  const userAgent = input.userAgent?.slice(0, 300);
  const authMethod = input.auth?.method ?? "password";
  const clientToken =
    authMethod === "oauth"
      ? crypto.randomUUID().replace(/-/g, "")
      : input.ygg.clientToken;

  const db = input.transaction ?? prisma;

  await db.launcherSession.updateMany({
    where: {
      userId: input.user.id,
      revokedAt: null,
      expiresAt: { lt: new Date() }
    },
    data: { revokedAt: new Date() }
  });

  const session = await db.launcherSession.create({
    data: {
      userId: input.user.id,
      tokenHash: hashToken(token),
      yggAccessTokenEnc: encryptSecret(input.ygg.accessToken),
      yggClientTokenEnc: encryptSecret(clientToken),
      clientTokenHash: hashToken(clientToken),
      authMethod,
      oauthRefreshTokenEnc:
        authMethod === "oauth" && input.auth?.refreshToken
          ? encryptSecret(input.auth.refreshToken)
          : null,
      oauthIssuerUrl:
        authMethod === "oauth" ? input.auth?.issuerUrl ?? null : null,
      expiresAt,
      ipHash: hashIp(input.ip),
      userAgent,
      launcherVersion: input.launcherVersion?.slice(0, 32)
    },
    include: { user: true }
  });

  return { session, token, clientToken };
}

export async function getSessionByToken(token: string | undefined): Promise<SessionWithUser> {
  if (!token) {
    throw new ApiError(401, "AUTH_REQUIRED", "请先登录。");
  }
  const session = await prisma.launcherSession.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: true }
  });
  if (!session || session.revokedAt) {
    throw new ApiError(401, "SESSION_INVALID", "登录状态已失效，请重新登录。");
  }
  if (session.expiresAt.getTime() <= Date.now()) {
    throw new ApiError(401, "SESSION_EXPIRED", "登录状态已过期，请重新登录。");
  }
  if (session.user.banned) {
    await prisma.launcherSession
      .update({
        where: { id: session.id },
        data: { revokedAt: new Date() }
      })
      .catch(() => undefined);
    throw new ApiError(403, "ACCOUNT_BANNED", "该账号已被封禁，请联系管理员。");
  }
  return session;
}

export function tokenFromRequest(input: {
  headers: { authorization?: string };
  body?: { sessionToken?: string } | null;
}): string | undefined {
  if (input.body?.sessionToken) {
    return input.body.sessionToken;
  }
  const authorization = input.headers.authorization;
  if (authorization?.startsWith("Bearer ")) {
    return authorization.slice("Bearer ".length).trim();
  }
  return undefined;
}

export async function buildPlayerAuthPayload(input: {
  session: SessionWithUser;
  sessionToken: string;
  ygg: YggdrasilAuthResult;
  config: LauncherConfig;
}): Promise<PlayerAuthPayload> {
  return {
    sessionToken: input.sessionToken,
    expiresAt: input.session.expiresAt.toISOString(),
    user: serializePublicPlayer(input.session.user, input.config),
    minecraft: {
      accessToken: input.ygg.accessToken,
      clientToken: input.ygg.clientToken,
      selectedProfile: input.ygg.selectedProfile,
      availableProfiles: input.ygg.availableProfiles,
      userType: "mojang"
    }
  };
}

export async function readSessionSecrets(
  session: Pick<LauncherSession, "yggAccessTokenEnc" | "yggClientTokenEnc">
): Promise<{
  accessToken: string;
  clientToken: string;
}> {
  return {
    accessToken: decryptSecret(session.yggAccessTokenEnc),
    clientToken: decryptSecret(session.yggClientTokenEnc)
  };
}

export async function refreshSessionRecord(input: {
  session: SessionWithUser;
  ygg: YggdrasilAuthResult;
  launcherVersion?: string;
  oauthRefreshToken?: string;
}): Promise<SessionWithUser> {
  const now = new Date();
  const updated = await prisma.launcherSession.updateMany({
    where: {
      id: input.session.id,
      revokedAt: null,
      expiresAt: { gt: now }
    },
    data: {
      yggAccessTokenEnc: encryptSecret(input.ygg.accessToken),
      yggClientTokenEnc: encryptSecret(input.ygg.clientToken),
      clientTokenHash: hashToken(input.ygg.clientToken),
      ...(input.oauthRefreshToken !== undefined
        ? { oauthRefreshTokenEnc: encryptSecret(input.oauthRefreshToken) }
        : {}),
      lastUsedAt: new Date(),
      expiresAt: new Date(
        now.getTime() + env.sessionTtlDays * 24 * 60 * 60 * 1000
      ),
      ...(input.launcherVersion
        ? { launcherVersion: input.launcherVersion.slice(0, 32) }
        : {})
    }
  });
  if (updated.count !== 1) {
    throw new ApiError(401, "SESSION_INVALID", "登录状态已失效，请重新登录。");
  }

  const refreshed = await prisma.launcherSession.findUnique({
    where: { id: input.session.id },
    include: { user: true }
  });
  if (!refreshed || refreshed.revokedAt || refreshed.expiresAt.getTime() <= now.getTime()) {
    throw new ApiError(401, "SESSION_INVALID", "登录状态已失效，请重新登录。");
  }
  if (refreshed.user.banned) {
    await prisma.launcherSession
      .update({
        where: { id: refreshed.id },
        data: { revokedAt: new Date() }
      })
      .catch(() => undefined);
    throw new ApiError(403, "ACCOUNT_BANNED", "该账号已被封禁，请联系管理员。");
  }
  return refreshed;
}
