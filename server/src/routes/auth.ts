import type { FastifyInstance } from "fastify";
import type { AppServices } from "../context";
import { prisma } from "../db";
import { decryptSecret, hashIp, hashToken, normalizeUuid } from "../lib/crypto";
import { ApiError } from "../lib/errors";
import {
  loginSchema,
  logoutSchema,
  oauthLoginSchema,
  refreshSchema
} from "../lib/validation";
import { writeAudit } from "../services/audit";
import {
  buildPlayerAuthPayload,
  createLauncherSession,
  getSessionByToken,
  readSessionSecrets,
  refreshSessionRecord,
  serializePublicPlayer,
  tokenFromRequest
} from "../services/sessions";
import { getLauncherConfig } from "../services/settings";
import type { YggdrasilAuthResult } from "../services/yggdrasil";

const PROFILE_REQUIRED_MESSAGE =
  "该皮肤站账号尚未创建 Minecraft 角色，请先在皮肤站创建角色后再登录。";

function profileRequiredError(): ApiError {
  return new ApiError(403, "MC_PROFILE_REQUIRED", PROFILE_REQUIRED_MESSAGE);
}

async function revokeLauncherSession(sessionId: string): Promise<void> {
  await prisma.launcherSession
    .update({
      where: { id: sessionId },
      data: { revokedAt: new Date() }
    })
    .catch(() => undefined);
}

function availableOAuthProfiles(
  selectedProfile: { id: string; name: string },
  availableProfiles: Array<{ id: string; name: string }> | undefined
): Array<{ id: string; name: string }> {
  const profiles = (availableProfiles ?? []).filter(
    (profile) => profile.id !== selectedProfile.id
  );
  return [selectedProfile, ...profiles];
}

export async function registerAuthRoutes(
  app: FastifyInstance,
  services: AppServices
): Promise<void> {
  app.post(
    "/api/v1/auth/login",
    {
      config: {
        rateLimit: {
          max: 10,
          timeWindow: "1 minute"
        }
      }
    },
    async (request, reply) => {
      const body = loginSchema.parse(request.body ?? {});
      const config = await getLauncherConfig();
      const ygg = await services.yggdrasil.authenticate(config.yggdrasilBaseUrl, {
        username: body.username,
        password: body.password,
        clientToken: body.clientToken,
        requestUser: true,
        profileId: body.profileId,
        profileName: body.profileName
      });

      const uuid = normalizeUuid(ygg.selectedProfile.id);
      const ipHash = hashIp(request.ip);
      let loginData;
      try {
        loginData = await prisma.$transaction(async (transaction) => {
          const existing = await transaction.user.findUnique({
            where: { yggdrasilUuid: uuid }
          });
          if (existing?.banned) {
            throw new ApiError(
              403,
              "ACCOUNT_BANNED",
              existing.bannedReason
                ? `该账号已被封禁：${existing.bannedReason}`
                : "该账号已被初芽封禁，请联系管理员。"
            );
          }

          const user = await transaction.user.upsert({
            where: { yggdrasilUuid: uuid },
            create: {
              yggdrasilUuid: uuid,
              username: ygg.selectedProfile.name,
              displayName: ygg.selectedProfile.name,
              lastLoginAt: new Date(),
              lastIpHash: ipHash,
              loginCount: 1
            },
            update: {
              username: ygg.selectedProfile.name,
              displayName: ygg.selectedProfile.name,
              lastLoginAt: new Date(),
              lastIpHash: ipHash,
              loginCount: { increment: 1 }
            }
          });

          if (user.banned) {
            throw new ApiError(
              403,
              "ACCOUNT_BANNED",
              "该账号已被初芽封禁，请联系管理员。"
            );
          }

          const session = await createLauncherSession({
            user,
            ygg,
            ip: request.ip,
            userAgent: request.headers["user-agent"],
            launcherVersion: body.launcherVersion,
            transaction
          });
          return { user, session };
        });
      } catch (error) {
        void services.yggdrasil
          .invalidate(config.yggdrasilBaseUrl, {
            accessToken: ygg.accessToken,
            clientToken: ygg.clientToken
          })
          .catch(() => undefined);
        throw error;
      }
      const { user, session } = loginData;

      const postCommitUser = await prisma.user.findUnique({
        where: { id: user.id },
        select: { banned: true, bannedReason: true }
      });
      if (postCommitUser?.banned) {
        await prisma.launcherSession
          .update({
            where: { id: session.session.id },
            data: { revokedAt: new Date() }
          })
          .catch(() => undefined);
        void services.yggdrasil
          .invalidate(config.yggdrasilBaseUrl, {
            accessToken: ygg.accessToken,
            clientToken: ygg.clientToken
          })
          .catch(() => undefined);
        throw new ApiError(
          403,
          "ACCOUNT_BANNED",
          postCommitUser.bannedReason
            ? `该账号已被封禁：${postCommitUser.bannedReason}`
            : "该账号已被初芽封禁，请联系管理员。"
        );
      }

      void writeAudit({
        actor: `player:${user.username}`,
        action: "player.login",
        target: user.yggdrasilUuid,
        detail: { launcherVersion: body.launcherVersion ?? null },
        ipHash
      });

      return reply.send({
        ok: true,
        data: await buildPlayerAuthPayload({
          session: session.session,
          sessionToken: session.token,
          ygg,
          config
        })
      });
    }
  );

  app.post(
    "/api/v1/auth/oauth-login",
    {
      config: {
        rateLimit: {
          max: 10,
          timeWindow: "1 minute"
        }
      }
    },
    async (request, reply) => {
      const body = oauthLoginSchema.parse(request.body ?? {});
      const config = await getLauncherConfig();
      const userInfo = await services.yggdrasilConnect.getUserInfo({
        skinSiteUrl: config.skinSiteUrl,
        accessToken: body.accessToken
      });
      const selectedProfile = userInfo.selectedProfile;
      if (!selectedProfile) {
        throw profileRequiredError();
      }

      const uuid = normalizeUuid(selectedProfile.id);
      const ipHash = hashIp(request.ip);
      const availableProfiles = availableOAuthProfiles(
        selectedProfile,
        userInfo.availableProfiles
      );

      const loginData = await prisma.$transaction(async (transaction) => {
        const existing = await transaction.user.findUnique({
          where: { yggdrasilUuid: uuid }
        });
        if (existing?.banned) {
          throw new ApiError(
            403,
            "ACCOUNT_BANNED",
            existing.bannedReason
              ? `该账号已被封禁：${existing.bannedReason}`
              : "该账号已被初芽封禁，请联系管理员。"
          );
        }

        const user = await transaction.user.upsert({
          where: { yggdrasilUuid: uuid },
          create: {
            yggdrasilUuid: uuid,
            username: selectedProfile.name,
            displayName: selectedProfile.name,
            lastLoginAt: new Date(),
            lastIpHash: ipHash,
            loginCount: 1
          },
          update: {
            username: selectedProfile.name,
            displayName: selectedProfile.name,
            lastLoginAt: new Date(),
            lastIpHash: ipHash,
            loginCount: { increment: 1 }
          }
        });
        if (user.banned) {
          throw new ApiError(
            403,
            "ACCOUNT_BANNED",
            "该账号已被初芽封禁，请联系管理员。"
          );
        }

        const session = await createLauncherSession({
          user,
          ygg: {
            accessToken: body.accessToken,
            clientToken: "",
            selectedProfile,
            availableProfiles,
            user: {
              id: userInfo.sub,
              username: userInfo.nickname ?? selectedProfile.name
            }
          },
          ip: request.ip,
          userAgent: request.headers["user-agent"],
          launcherVersion: body.launcherVersion,
          transaction,
          auth: {
            method: "oauth",
            refreshToken: body.refreshToken,
            issuerUrl: config.oauthIssuerUrl
          }
        });
        return { user, session };
      });
      const { user, session } = loginData;

      const postCommitUser = await prisma.user.findUnique({
        where: { id: user.id },
        select: { banned: true, bannedReason: true }
      });
      if (postCommitUser?.banned) {
        await revokeLauncherSession(session.session.id);
        throw new ApiError(
          403,
          "ACCOUNT_BANNED",
          postCommitUser.bannedReason
            ? `该账号已被封禁：${postCommitUser.bannedReason}`
            : "该账号已被初芽封禁，请联系管理员。"
        );
      }

      await writeAudit({
        actor: `player:${user.username}`,
        action: "player.login",
        target: user.yggdrasilUuid,
        detail: {
          method: "oauth",
          launcherVersion: body.launcherVersion ?? null
        },
        ipHash
      });

      const ygg: YggdrasilAuthResult = {
        accessToken: body.accessToken,
        clientToken: session.clientToken,
        selectedProfile,
        availableProfiles,
        user: {
          id: userInfo.sub,
          username: userInfo.nickname ?? selectedProfile.name
        }
      };
      return reply.send({
        ok: true,
        data: await buildPlayerAuthPayload({
          session: session.session,
          sessionToken: session.token,
          ygg,
          config
        })
      });
    }
  );

  app.post(
    "/api/v1/auth/refresh",
    {
      config: {
        rateLimit: {
          max: 30,
          timeWindow: "1 minute"
        }
      }
    },
    async (request) => {
      const body = refreshSchema.parse(request.body ?? {});
      const token = tokenFromRequest({
        headers: request.headers,
        body
      });
      const config = await getLauncherConfig();
      const session = await getSessionByToken(token);

      let secret;
      try {
        secret = await readSessionSecrets(session);
      } catch {
        throw new ApiError(500, "SESSION_CORRUPTED", "登录会话无法读取，请重新登录。");
      }

      if (session.authMethod === "oauth") {
        let oauthRefreshToken: string;
        try {
          if (!session.oauthRefreshTokenEnc) {
            throw new Error("缺少 OAuth refresh token");
          }
          oauthRefreshToken = decryptSecret(session.oauthRefreshTokenEnc);
        } catch {
          throw new ApiError(
            500,
            "SESSION_CORRUPTED",
            "登录会话无法读取，请重新登录。"
          );
        }

        let tokenSet;
        try {
          tokenSet = await services.yggdrasilConnect.refreshToken({
            issuerUrl: session.oauthIssuerUrl ?? config.oauthIssuerUrl,
            clientId: config.oauthClientId,
            refreshToken: oauthRefreshToken
          });
        } catch (error) {
          if (
            error instanceof ApiError &&
            (error.statusCode === 401 || error.code === "OAUTH_SCOPE_INVALID")
          ) {
            await revokeLauncherSession(session.id);
          }
          throw error;
        }

        let userInfo;
        try {
          userInfo = await services.yggdrasilConnect.getUserInfo({
            skinSiteUrl: config.skinSiteUrl,
            accessToken: tokenSet.accessToken
          });
        } catch (error) {
          if (
            error instanceof ApiError &&
            (error.statusCode === 401 ||
              error.code === "OAUTH_TOKEN_INVALID" ||
              error.code === "OAUTH_SCOPE_INVALID")
          ) {
            await revokeLauncherSession(session.id);
          }
          throw error;
        }

        const selectedProfile = userInfo.selectedProfile;
        if (!selectedProfile) {
          await revokeLauncherSession(session.id);
          throw profileRequiredError();
        }
        if (session.user.banned) {
          await revokeLauncherSession(session.id);
          throw new ApiError(
            403,
            "ACCOUNT_BANNED",
            "该账号已被封禁，请联系管理员。"
          );
        }
        if (normalizeUuid(selectedProfile.id) !== session.user.yggdrasilUuid) {
          await revokeLauncherSession(session.id);
          throw new ApiError(
            403,
            "OAUTH_PROFILE_CHANGED",
            "皮肤站角色已变更，请重新登录并选择要进入游戏的角色。"
          );
        }

        const availableProfiles = availableOAuthProfiles(
          selectedProfile,
          userInfo.availableProfiles
        );
        const user =
          selectedProfile.name !== session.user.username ||
          selectedProfile.name !== session.user.displayName
            ? await prisma.user.update({
                where: { id: session.user.id },
                data: {
                  username: selectedProfile.name,
                  displayName: selectedProfile.name
                }
              })
            : session.user;
        const ygg: YggdrasilAuthResult = {
          accessToken: tokenSet.accessToken,
          clientToken: secret.clientToken,
          selectedProfile,
          availableProfiles,
          user: {
            id: userInfo.sub,
            username: userInfo.nickname ?? selectedProfile.name
          }
        };
        const refreshed = await refreshSessionRecord({
          session: { ...session, user },
          ygg,
          launcherVersion: body.launcherVersion,
          oauthRefreshToken: tokenSet.refreshToken
        });

        return {
          ok: true,
          data: await buildPlayerAuthPayload({
            session: refreshed,
            sessionToken: token!,
            ygg,
            config
          })
        };
      }

      let ygg;
      try {
        ygg = await services.yggdrasil.refresh(config.yggdrasilBaseUrl, {
          accessToken: secret.accessToken,
          clientToken: secret.clientToken,
          requestUser: true
        });
      } catch (error) {
        if (
          error instanceof ApiError &&
          [
            "MC_AUTH_EXPIRED",
            "MC_PROFILE_REQUIRED",
            "MC_PROFILE_SELECTION_REQUIRED"
          ].includes(error.code)
        ) {
          await revokeLauncherSession(session.id);
        }
        throw error;
      }

      if (session.user.banned) {
        await revokeLauncherSession(session.id);
        throw new ApiError(403, "ACCOUNT_BANNED", "该账号已被封禁，请联系管理员。");
      }

      const user =
        ygg.selectedProfile.name !== session.user.username
          ? await prisma.user.update({
              where: { id: session.user.id },
              data: { username: ygg.selectedProfile.name }
            })
          : session.user;

      const refreshed = await refreshSessionRecord({
        session: { ...session, user },
        ygg,
        launcherVersion: body.launcherVersion
      });

      return {
        ok: true,
        data: await buildPlayerAuthPayload({
          session: refreshed,
          sessionToken: token!,
          ygg,
          config
        })
      };
    }
  );

  app.post(
    "/api/v1/auth/logout",
    {
      config: {
        rateLimit: {
          max: 30,
          timeWindow: "1 minute"
        }
      }
    },
    async (request) => {
      const body = logoutSchema.parse(request.body ?? {});
      const token = tokenFromRequest({ headers: request.headers, body });
      if (token) {
        const session = await prisma.launcherSession.findUnique({
          where: { tokenHash: hashToken(token) },
          include: { user: true }
        });
        if (session && !session.revokedAt) {
          await prisma.launcherSession.update({
            where: { id: session.id },
            data: { revokedAt: new Date() }
          });
          if (session.authMethod !== "oauth") {
            try {
              const config = await getLauncherConfig();
              const secret = await readSessionSecrets(session);
              await services.yggdrasil.invalidate(config.yggdrasilBaseUrl, secret);
            } catch {
              // Local logout must succeed even when the skin site is unavailable.
            }
          }
        }
      }
      return { ok: true, data: { loggedOut: true } };
    }
  );

  app.get("/api/v1/auth/me", async (request) => {
    const token = tokenFromRequest({ headers: request.headers });
    const session = await getSessionByToken(token);
    const config = await getLauncherConfig();
    return {
      ok: true,
      data: {
        user: serializePublicPlayer(session.user, config),
        session: {
          expiresAt: session.expiresAt.toISOString(),
          lastUsedAt: session.lastUsedAt?.toISOString() ?? null,
          launcherVersion: session.launcherVersion
        }
      }
    };
  });
}
