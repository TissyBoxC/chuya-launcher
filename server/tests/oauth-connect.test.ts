import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/db";
import { decryptSecret, hashToken } from "../src/lib/crypto";
import { ApiError } from "../src/lib/errors";
import {
  createTestContext,
  resetDatabase,
  TEST_UUID,
  type FakeYggdrasil,
  type FakeYggdrasilConnect
} from "./helpers";

let app: FastifyInstance;
let yggdrasil: FakeYggdrasil;
let yggdrasilConnect: FakeYggdrasilConnect;

beforeEach(async () => {
  await resetDatabase();
  const context = await createTestContext();
  app = context.app;
  yggdrasil = context.yggdrasil;
  yggdrasilConnect = context.yggdrasilConnect;
});

afterEach(async () => {
  await app.close();
});

async function oauthLogin() {
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/auth/oauth-login",
    payload: {
      accessToken: "oauth-access-token-initial",
      refreshToken: "oauth-refresh-token-initial",
      launcherVersion: "1.0.0-oauth-test"
    }
  });
  return {
    statusCode: response.statusCode,
    body: response.json()
  };
}

describe("Yggdrasil Connect OAuth 登录", () => {
  it("oauth-login 成功并写入 OAuth 会话", async () => {
    const login = await oauthLogin();

    expect(login.statusCode).toBe(200);
    expect(login.body.ok).toBe(true);
    expect(login.body.data.minecraft.selectedProfile).toEqual({
      id: TEST_UUID,
      name: "SproutOAuth"
    });
    expect(login.body.data.user.uuid).toBe(TEST_UUID);
    expect(login.body.data.minecraft.clientToken).toMatch(/^[0-9a-f]{32}$/);
    expect(login.body.data.minecraft.availableProfiles).toEqual([
      { id: TEST_UUID, name: "SproutOAuth" }
    ]);
    expect(yggdrasilConnect.getUserInfoCalls).toEqual([
      {
        skinSiteUrl: "https://chuya.103-79-184-61.sslip.io",
        accessToken: "oauth-access-token-initial"
      }
    ]);

    const session = await prisma.launcherSession.findFirstOrThrow();
    expect(session.authMethod).toBe("oauth");
    expect(session.oauthIssuerUrl).toBe(
      "https://auth.chuya.103-79-184-61.sslip.io"
    );
    expect(session.oauthRefreshTokenEnc).not.toBeNull();
    expect(session.oauthRefreshTokenEnc).not.toContain(
      "oauth-refresh-token-initial"
    );
    expect(decryptSecret(session.oauthRefreshTokenEnc!)).toBe(
      "oauth-refresh-token-initial"
    );
    expect(decryptSecret(session.yggAccessTokenEnc)).toBe(
      "oauth-access-token-initial"
    );
    expect(session.clientTokenHash).toBe(
      hashToken(login.body.data.minecraft.clientToken)
    );

    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { action: "player.login" }
    });
    expect(JSON.parse(audit.detail ?? "{}")).toMatchObject({
      method: "oauth",
      launcherVersion: "1.0.0-oauth-test"
    });
  });

  it("oauth-login 无 selectedProfile 返回 403 且不创建会话", async () => {
    yggdrasilConnect.userInfo = {
      sub: "oauth-user-1",
      nickname: "NoRole"
    };

    const login = await oauthLogin();

    expect(login.statusCode).toBe(403);
    expect(login.body.error).toMatchObject({
      code: "MC_PROFILE_REQUIRED",
      message:
        "该皮肤站账号尚未创建 Minecraft 角色，请先在皮肤站创建角色后再登录。"
    });
    expect(await prisma.user.count()).toBe(0);
    expect(await prisma.launcherSession.count()).toBe(0);
  });
});

describe("Yggdrasil Connect OAuth 刷新", () => {
  it("oauth refresh 同时轮换 access/refresh token 并更新用户名", async () => {
    const login = await oauthLogin();
    const sessionToken = login.body.data.sessionToken as string;
    const originalSession = await prisma.launcherSession.findFirstOrThrow();

    yggdrasilConnect.tokenSet = {
      accessToken: "oauth-access-token-refreshed",
      refreshToken: "oauth-refresh-token-rotated",
      expiresIn: 3600
    };
    yggdrasilConnect.userInfo = {
      sub: "oauth-user-1",
      nickname: "SproutOAuthRenamed",
      selectedProfile: {
        id: TEST_UUID,
        name: "SproutOAuthRenamed"
      },
      availableProfiles: [
        {
          id: TEST_UUID,
          name: "SproutOAuthRenamed"
        }
      ]
    };

    const refresh = await app.inject({
      method: "POST",
      url: "/api/v1/auth/refresh",
      payload: {
        sessionToken,
        launcherVersion: "1.0.0-oauth-refresh"
      }
    });

    expect(refresh.statusCode).toBe(200);
    const body = refresh.json();
    expect(body.data.minecraft.accessToken).toBe("oauth-access-token-refreshed");
    expect(body.data.minecraft.selectedProfile).toEqual({
      id: TEST_UUID,
      name: "SproutOAuthRenamed"
    });
    expect(body.data.user.username).toBe("SproutOAuthRenamed");
    expect(yggdrasilConnect.refreshTokenCalls).toEqual([
      {
        issuerUrl: "https://auth.chuya.103-79-184-61.sslip.io",
        clientId: "1",
        refreshToken: "oauth-refresh-token-initial"
      }
    ]);
    expect(yggdrasilConnect.getUserInfoCalls.at(-1)).toEqual({
      skinSiteUrl: "https://chuya.103-79-184-61.sslip.io",
      accessToken: "oauth-access-token-refreshed"
    });

    const session = await prisma.launcherSession.findUniqueOrThrow({
      where: { id: originalSession.id }
    });
    expect(session.authMethod).toBe("oauth");
    expect(decryptSecret(session.yggAccessTokenEnc)).toBe(
      "oauth-access-token-refreshed"
    );
    expect(decryptSecret(session.oauthRefreshTokenEnc!)).toBe(
      "oauth-refresh-token-rotated"
    );
    expect(session.lastUsedAt).not.toBeNull();
    expect(session.launcherVersion).toBe("1.0.0-oauth-refresh");
    expect(session.expiresAt.getTime()).toBeGreaterThan(
      originalSession.expiresAt.getTime() - 1000
    );
  });

  it("oauth refresh 无 selectedProfile 返回 403 并吊销会话", async () => {
    const login = await oauthLogin();
    const sessionToken = login.body.data.sessionToken as string;
    const originalSession = await prisma.launcherSession.findFirstOrThrow();

    yggdrasilConnect.tokenSet = {
      accessToken: "oauth-access-token-refreshed",
      refreshToken: "oauth-refresh-token-rotated",
      expiresIn: 3600
    };
    yggdrasilConnect.userInfo = {
      sub: "oauth-user-1",
      nickname: "NoRole"
    };

    const refresh = await app.inject({
      method: "POST",
      url: "/api/v1/auth/refresh",
      payload: { sessionToken }
    });

    expect(refresh.statusCode).toBe(403);
    expect(refresh.json().error.code).toBe("MC_PROFILE_REQUIRED");
    expect(refresh.body).not.toContain("oauth-access-token-refreshed");
    const session = await prisma.launcherSession.findUniqueOrThrow({
      where: { id: originalSession.id }
    });
    expect(session.revokedAt).not.toBeNull();
  });

  it("oauth refresh invalid_grant 返回 401 并吊销会话", async () => {
    const login = await oauthLogin();
    const sessionToken = login.body.data.sessionToken as string;
    const originalSession = await prisma.launcherSession.findFirstOrThrow();
    yggdrasilConnect.failRefreshToken = new ApiError(
      401,
      "MC_AUTH_EXPIRED",
      "登录状态已过期，请重新登录。"
    );

    const refresh = await app.inject({
      method: "POST",
      url: "/api/v1/auth/refresh",
      payload: { sessionToken }
    });

    expect(refresh.statusCode).toBe(401);
    expect(refresh.json().error.code).toBe("MC_AUTH_EXPIRED");
    const session = await prisma.launcherSession.findUniqueOrThrow({
      where: { id: originalSession.id }
    });
    expect(session.revokedAt).not.toBeNull();
  });
});

describe("OAuth 配置与会话生命周期", () => {
  it("bootstrap 返回 OAuth 授权服务地址与客户端 ID", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/v1/public/bootstrap"
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().data.auth).toMatchObject({
      oauthIssuerUrl: "https://auth.chuya.103-79-184-61.sslip.io",
      oauthClientId: "1"
    });
  });

  it("OAuth 会话登出只做本地吊销，不调用 Yggdrasil invalidate", async () => {
    const login = await oauthLogin();
    const sessionToken = login.body.data.sessionToken as string;

    const logout = await app.inject({
      method: "POST",
      url: "/api/v1/auth/logout",
      headers: { authorization: `Bearer ${sessionToken}` }
    });

    expect(logout.statusCode).toBe(200);
    expect(yggdrasil.invalidateCalls).toHaveLength(0);
    const session = await prisma.launcherSession.findFirstOrThrow();
    expect(session.revokedAt).not.toBeNull();
  });
});
