import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { seedLauncherConfig } from "../prisma/seed-data";
import { prisma } from "../src/db";
import { decryptSecret } from "../src/lib/crypto";
import { resolveAvatarUrl } from "../src/services/settings";
import {
  createTestContext,
  loginAdmin,
  loginPlayer,
  resetDatabase,
  TEST_UUID,
  type FakeStatus,
  type FakeYggdrasil
} from "./helpers";

let app: FastifyInstance;
let yggdrasil: FakeYggdrasil;
let status: FakeStatus;

beforeEach(async () => {
  await resetDatabase();
  const context = await createTestContext();
  app = context.app;
  yggdrasil = context.yggdrasil;
  status = context.status;
});

afterEach(async () => {
  await app.close();
});

describe("公开接口", () => {
  it("返回启动器启动配置且明确禁止离线登录", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/v1/public/bootstrap"
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.ok).toBe(true);
    expect(body.data.schemaVersion).toBe(1);
    expect(body.data.app.name).toBe("初芽");
    expect(body.data.game.defaultVersion).toBe("Clark");
    expect(body.data.auth.offlineLoginAllowed).toBe(false);
    expect(body.data.auth.mode).toBe("yggdrasil");
    expect(body.data.server.host).toBe("103.79.184.61");
    expect(body.data.server.port).toBe(25565);
    expect(body.data.server.address).toBe("103.79.184.61");
    expect(body.data.server.autoConnect).toBe(true);
    expect(body.data.auth.yggdrasilBaseUrl).toBe(
      "https://chuya.103-79-184-61.sslip.io/api/yggdrasil"
    );
    expect(body.data.auth.skinSiteUrl).toBe(
      "https://chuya.103-79-184-61.sslip.io"
    );
    expect(body.data.auth.oauthIssuerUrl).toBe(
      "https://auth.chuya.103-79-184-61.sslip.io"
    );
    expect(body.data.auth.oauthClientId).toBe("1");
    expect(body.data.auth.registrationUrl).toBe(
      "https://chuya.103-79-184-61.sslip.io/auth/register"
    );
    expect(body.data.auth.forgotPasswordUrl).toBe(
      "https://chuya.103-79-184-61.sslip.io/auth/forgot"
    );
    expect(body.data.auth.avatarUrlTemplate).toBe(
      "https://chuya.103-79-184-61.sslip.io/avatar/{username}"
    );
    expect(body.data.auth.registrationEnabled).toBe(true);
    expect(body.data.auth.emailVerification.managedBy).toBe("skin-site");
  });

  it("seed 会幂等覆盖旧占位地址并保持单条配置", async () => {
    await prisma.launcherConfig.update({
      where: { id: "default" },
      data: {
        serverHost: "127.0.0.1",
        yggdrasilBaseUrl: "https://skin.example.com/api/yggdrasil",
        skinSiteUrl: "https://skin.example.com",
        oauthIssuerUrl: "https://auth.example.com",
        oauthClientId: "legacy-client",
        registrationUrl: "https://skin.example.com/auth/register",
        forgotPasswordUrl: "https://skin.example.com/auth/forgot",
        avatarUrlTemplate: "https://mc-heads.net/avatar/{uuid}/128"
      }
    });

    const first = await seedLauncherConfig(prisma);
    const second = await seedLauncherConfig(prisma);

    expect(await prisma.launcherConfig.count()).toBe(1);
    expect(first.id).toBe("default");
    expect(second.serverHost).toBe("103.79.184.61");
    expect(second.yggdrasilBaseUrl).toBe(
      "https://chuya.103-79-184-61.sslip.io/api/yggdrasil"
    );
    expect(second.skinSiteUrl).toBe("https://chuya.103-79-184-61.sslip.io");
    expect(second.oauthIssuerUrl).toBe(
      "https://auth.chuya.103-79-184-61.sslip.io"
    );
    expect(second.oauthClientId).toBe("1");
    expect(second.registrationUrl).toBe(
      "https://chuya.103-79-184-61.sslip.io/auth/register"
    );
    expect(second.forgotPasswordUrl).toBe(
      "https://chuya.103-79-184-61.sslip.io/auth/forgot"
    );
    expect(second.avatarUrlTemplate).toBe(
      "https://chuya.103-79-184-61.sslip.io/avatar/{username}"
    );
    expect(
      resolveAvatarUrl(second.avatarUrlTemplate, {
        uuid: TEST_UUID,
        username: "Sprout Tester"
      })
    ).toBe("https://chuya.103-79-184-61.sslip.io/avatar/Sprout%20Tester");
  });

  it("公告为空时使用管理员配置的兜底文案", async () => {
    await prisma.announcement.deleteMany();
    await prisma.launcherConfig.update({
      where: { id: "default" },
      data: { announcementFallback: "今晚十点维护，请提前下线。" }
    });
    const response = await app.inject({
      method: "GET",
      url: "/api/v1/public/bootstrap"
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.data.announcements).toHaveLength(1);
    expect(body.data.announcements[0].id).toBe("launcher-fallback");
    expect(body.data.announcements[0].body).toBe(
      "今晚十点维护，请提前下线。"
    );
  });

  it("健康检查包含数据库就绪状态", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/v1/health"
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      ok: true,
      database: "ok"
    });
  });

  it("健康检查端点启用路由级限流", async () => {
    let healthz;
    for (let attempt = 0; attempt < 121; attempt += 1) {
      healthz = await app.inject({ method: "GET", url: "/healthz" });
    }
    expect(healthz?.statusCode).toBe(429);
    expect(healthz?.json().error.code).toBe("RATE_LIMITED");

    let health;
    for (let attempt = 0; attempt < 61; attempt += 1) {
      health = await app.inject({ method: "GET", url: "/api/v1/health" });
    }
    expect(health?.statusCode).toBe(429);
    expect(health?.json().error.code).toBe("RATE_LIMITED");
  });

  it("拒绝未授权的跨域来源", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/v1/public/bootstrap",
      headers: { origin: "https://evil.example" }
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("查询服务器状态并返回地址", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/v1/public/status"
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.data.online).toBe(true);
    expect(body.data.playersOnline).toBe(12);
    expect(body.data.address).toBe("103.79.184.61");
  });

  it("服务器离线时仍返回 200 和可展示的离线状态", async () => {
    status.status = {
      ...status.status,
      online: false,
      playersOnline: null,
      playersMax: null,
      error: "connect ECONNREFUSED"
    };
    const response = await app.inject({
      method: "GET",
      url: "/api/v1/public/status"
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.online).toBe(false);
    expect(response.json().data.error).toBe("服务器暂时无法连接");
  });

  it("公开状态端点启用按来源限流", async () => {
    let response;
    for (let attempt = 0; attempt < 61; attempt += 1) {
      response = await app.inject({
        method: "GET",
        url: "/api/v1/public/status"
      });
    }
    expect(response?.statusCode).toBe(429);
    expect(response?.json().error.code).toBe("RATE_LIMITED");
  });
});

describe("外置登录与会话", () => {
  it("登录成功、令牌加密入库、me、refresh、logout 全链路可用", async () => {
    const login = await loginPlayer(app);
    expect(login.statusCode).toBe(200);
    expect(login.body.ok).toBe(true);
    expect(login.body.data?.sessionToken).toHaveLength(43);
    expect(login.body.data?.minecraft.accessToken).toBe("mc-access-token-initial");
    expect(login.body.data?.minecraft.selectedProfile.id).toBe(TEST_UUID);
    expect(login.body.data?.user.uuid).toBe(TEST_UUID);
    expect(login.body.data?.minecraft.availableProfiles).toEqual([
      { id: TEST_UUID, name: "SproutTester" }
    ]);

    const dbSession = await prisma.launcherSession.findFirstOrThrow();
    expect(dbSession.yggAccessTokenEnc).not.toContain("mc-access-token-initial");
    expect(decryptSecret(dbSession.yggAccessTokenEnc)).toBe("mc-access-token-initial");
    expect(dbSession.tokenHash).not.toBe(login.body.data?.sessionToken);

    const me = await app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { authorization: `Bearer ${login.body.data?.sessionToken}` }
    });
    expect(me.statusCode).toBe(200);
    expect(me.json().data.user.username).toBe("SproutTester");

    const refresh = await app.inject({
      method: "POST",
      url: "/api/v1/auth/refresh",
      payload: { sessionToken: login.body.data?.sessionToken }
    });
    expect(refresh.statusCode).toBe(200);
    expect(refresh.json().data.minecraft.accessToken).toBe("mc-access-token-refreshed");
    expect(yggdrasil.refreshCalls).toHaveLength(1);

    const logout = await app.inject({
      method: "POST",
      url: "/api/v1/auth/logout",
      headers: { authorization: `Bearer ${login.body.data?.sessionToken}` }
    });
    expect(logout.statusCode).toBe(200);
    expect(yggdrasil.invalidateCalls).toHaveLength(1);

    const meAfterLogout = await app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { authorization: `Bearer ${login.body.data?.sessionToken}` }
    });
    expect(meAfterLogout.statusCode).toBe(401);
    expect(meAfterLogout.json().error.code).toBe("SESSION_INVALID");
  });

  it("拒绝错误密码且不创建玩家记录", async () => {
    const login = await loginPlayer(app, { password: "wrong-password" });
    expect(login.statusCode).toBe(401);
    expect(login.body.error?.code).toBe("MC_AUTH_INVALID_CREDENTIALS");
    expect(await prisma.user.count()).toBe(0);
    expect(await prisma.launcherSession.count()).toBe(0);
  });

  it("允许使用完整的较长邮箱地址登录皮肤站", async () => {
    const email = `${"account".repeat(12)}@example.com`;
    const login = await loginPlayer(app, { username: email });
    expect(login.statusCode).toBe(200);
    expect(login.body.data?.sessionToken).toHaveLength(43);
  });

  it("多角色账号返回可选角色，profileId 重试后自动绑定所选角色", async () => {
    const first = await loginPlayer(app, {
      username: "multi@example.com"
    });
    expect(first.statusCode).toBe(409);
    expect(first.body.error?.code).toBe("MC_PROFILE_SELECTION_REQUIRED");
    expect(first.body.error?.details?.availableProfiles).toEqual([
      { id: "11111111111111111111111111111111", name: "FirstRole" },
      { id: "22222222222222222222222222222222", name: "SecondRole" }
    ]);
    expect(await prisma.user.count()).toBe(0);
    expect(await prisma.launcherSession.count()).toBe(0);

    const retry = await loginPlayer(app, {
      username: "multi@example.com",
      profileId: "22222222222222222222222222222222"
    });
    expect(retry.statusCode).toBe(200);
    expect(retry.body.data?.minecraft.selectedProfile).toEqual({
      id: "22222222222222222222222222222222",
      name: "SecondRole"
    });
    expect(retry.body.data?.user.uuid).toBe(
      "22222222222222222222222222222222"
    );
    expect(retry.body.data?.minecraft.availableProfiles).toEqual([
      { id: "11111111111111111111111111111111", name: "FirstRole" },
      { id: "22222222222222222222222222222222", name: "SecondRole" }
    ]);
    expect(yggdrasil.authenticateCalls.at(-1)).toMatchObject({
      username: "multi@example.com",
      profileId: "22222222222222222222222222222222"
    });
    expect(
      (await prisma.user.findFirstOrThrow()).yggdrasilUuid
    ).toBe("22222222222222222222222222222222");
  });

  it("多角色账号也支持用 profileName 指定角色", async () => {
    const retry = await loginPlayer(app, {
      username: "multi@example.com",
      profileName: "FirstRole"
    });
    expect(retry.statusCode).toBe(200);
    expect(retry.body.data?.minecraft.selectedProfile).toEqual({
      id: "11111111111111111111111111111111",
      name: "FirstRole"
    });
  });

  it("认证响应禁止浏览器缓存", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: {
        username: "SproutTester",
        password: "correct-password"
      }
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.headers.pragma).toBe("no-cache");
  });

  it("登录限流返回统一的中文错误信封", async () => {
    let response;
    for (let attempt = 0; attempt < 11; attempt += 1) {
      response = await app.inject({
        method: "POST",
        url: "/api/v1/auth/login",
        payload: {
          username: "SproutTester",
          password: "wrong-password"
        }
      });
    }
    expect(response?.statusCode).toBe(429);
    expect(response?.json().error).toMatchObject({
      code: "RATE_LIMITED",
      message: expect.stringContaining("请求过于频繁")
    });
    expect(response?.headers["cache-control"]).toBe("no-store");
  });

  it("封禁玩家无法登录，且返回中文封禁原因", async () => {
    await prisma.user.create({
      data: {
        yggdrasilUuid: TEST_UUID,
        username: "SproutTester",
        banned: true,
        bannedReason: "测试封禁"
      }
    });
    const login = await loginPlayer(app);
    expect(login.statusCode).toBe(403);
    expect(login.body.error?.code).toBe("ACCOUNT_BANNED");
    expect(login.body.error?.message).toContain("测试封禁");
    expect(await prisma.launcherSession.count()).toBe(0);
    expect(yggdrasil.invalidateCalls).toHaveLength(1);
  });

  it("外置 refresh 过期时吊销本地会话", async () => {
    const login = await loginPlayer(app);
    const { ApiError } = await import("../src/lib/errors");
    yggdrasil.failRefresh = new ApiError(401, "MC_AUTH_EXPIRED", "登录状态已过期。");
    const refresh = await app.inject({
      method: "POST",
      url: "/api/v1/auth/refresh",
      payload: { sessionToken: login.body.data?.sessionToken }
    });
    expect(refresh.statusCode).toBe(401);
    expect(refresh.json().error.code).toBe("MC_AUTH_EXPIRED");
    const session = await prisma.launcherSession.findFirstOrThrow();
    expect(session.revokedAt).not.toBeNull();
  });

  it("无效会话令牌无法访问 me", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { authorization: "Bearer not-a-real-session-token-abcdefghijklmnopqrstuvwxyz" }
    });
    expect(response.statusCode).toBe(401);
  });

  it("过期会话返回 SESSION_EXPIRED", async () => {
    const login = await loginPlayer(app);
    await prisma.launcherSession.updateMany({
      data: { expiresAt: new Date(Date.now() - 1_000) }
    });
    const response = await app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { authorization: `Bearer ${login.body.data?.sessionToken}` }
    });
    expect(response.statusCode).toBe(401);
    expect(response.json().error.code).toBe("SESSION_EXPIRED");
  });

  it("被封禁账号无法刷新，访问时自动吊销会话", async () => {
    const login = await loginPlayer(app);
    await prisma.user.updateMany({
      data: { banned: true, bannedReason: "风控封禁" }
    });
    const refresh = await app.inject({
      method: "POST",
      url: "/api/v1/auth/refresh",
      payload: { sessionToken: login.body.data?.sessionToken }
    });
    expect(refresh.statusCode).toBe(403);
    expect(refresh.json().error.code).toBe("ACCOUNT_BANNED");
    const session = await prisma.launcherSession.findFirstOrThrow();
    expect(session.revokedAt).not.toBeNull();
  });

  it("刷新过程中被管理员吊销时不会返回新的 Minecraft 令牌", async () => {
    const login = await loginPlayer(app);
    yggdrasil.onRefresh = async () => {
      await prisma.launcherSession.updateMany({
        data: { revokedAt: new Date() }
      });
    };
    const refresh = await app.inject({
      method: "POST",
      url: "/api/v1/auth/refresh",
      payload: { sessionToken: login.body.data?.sessionToken }
    });
    expect(refresh.statusCode).toBe(401);
    expect(refresh.json().error.code).toBe("SESSION_INVALID");
    expect(refresh.body).not.toContain("mc-access-token-refreshed");
  });
});

describe("管理台与配置", () => {
  it("管理登录鉴权、配置更新、公告 CRUD、玩家封禁全链路", async () => {
    const unauthorized = await app.inject({
      method: "GET",
      url: "/api/v1/admin/overview"
    });
    expect(unauthorized.statusCode).toBe(401);

    const token = await loginAdmin(app);
    const auth = { authorization: `Bearer ${token}` };

    const overview = await app.inject({
      method: "GET",
      url: "/api/v1/admin/overview",
      headers: auth
    });
    expect(overview.statusCode).toBe(200);
    expect(overview.json().data.server.online).toBe(true);

    const configUpdate = await app.inject({
      method: "PUT",
      url: "/api/v1/admin/config",
      headers: auth,
      payload: {
        serverName: "初芽测试服",
        serverHost: "mc.chuya.test",
        serverPort: 25566,
        defaultVersion: "Clark",
        oauthIssuerUrl: "https://auth.chuya.test",
        oauthClientId: "launcher-test"
      }
    });
    expect(configUpdate.statusCode).toBe(200);
    expect(configUpdate.json().data.serverName).toBe("初芽测试服");
    expect(configUpdate.json().data.oauthIssuerUrl).toBe(
      "https://auth.chuya.test"
    );
    expect(configUpdate.json().data.oauthClientId).toBe("launcher-test");

    const bootstrap = await app.inject({
      method: "GET",
      url: "/api/v1/public/bootstrap"
    });
    expect(bootstrap.json().data.app.name).toBe("初芽测试服");
    expect(bootstrap.json().data.server.host).toBe("mc.chuya.test");
    expect(bootstrap.json().data.auth.oauthIssuerUrl).toBe(
      "https://auth.chuya.test"
    );
    expect(bootstrap.json().data.auth.oauthClientId).toBe("launcher-test");

    const createAnnouncement = await app.inject({
      method: "POST",
      url: "/api/v1/admin/announcements",
      headers: auth,
      payload: {
        title: "测试公告",
        body: "公告正文",
        category: "测试",
        pinned: true,
        published: true,
        sortOrder: 5
      }
    });
    expect(createAnnouncement.statusCode).toBe(201);
    const announcementId = createAnnouncement.json().data.id as string;

    const publicAnnouncements = await app.inject({
      method: "GET",
      url: "/api/v1/public/announcements"
    });
    expect(publicAnnouncements.json().data.items[0].title).toBe("测试公告");

    const updateAnnouncement = await app.inject({
      method: "PUT",
      url: `/api/v1/admin/announcements/${announcementId}`,
      headers: auth,
      payload: { title: "更新后的公告" }
    });
    expect(updateAnnouncement.statusCode).toBe(200);
    expect(updateAnnouncement.json().data.title).toBe("更新后的公告");
    expect(updateAnnouncement.json().data.category).toBe("测试");

    const login = await loginPlayer(app);
    const userId = login.body.data?.user.id;
    expect(userId).toBeTruthy();

    const ban = await app.inject({
      method: "PATCH",
      url: `/api/v1/admin/users/${userId}/ban`,
      headers: auth,
      payload: { banned: true, reason: "违反测试规则" }
    });
    expect(ban.statusCode).toBe(200);
    expect(ban.json().data.banned).toBe(true);
    expect(
      await prisma.launcherSession.count({ where: { userId, revokedAt: null } })
    ).toBe(0);

    const bannedLogin = await loginPlayer(app);
    expect(bannedLogin.statusCode).toBe(403);

    const users = await app.inject({
      method: "GET",
      url: "/api/v1/admin/users?query=Sprout&banned=true",
      headers: auth
    });
    expect(users.statusCode).toBe(200);
    expect(users.json().data.items[0].bannedReason).toBe("违反测试规则");

    const unban = await app.inject({
      method: "PATCH",
      url: `/api/v1/admin/users/${userId}/ban`,
      headers: auth,
      payload: { banned: false }
    });
    expect(unban.statusCode).toBe(200);
    expect(unban.json().data.banned).toBe(false);

    const deleteAnnouncement = await app.inject({
      method: "DELETE",
      url: `/api/v1/admin/announcements/${announcementId}`,
      headers: auth
    });
    expect(deleteAnnouncement.statusCode).toBe(200);

    const audit = await app.inject({
      method: "GET",
      url: "/api/v1/admin/audit",
      headers: auth
    });
    expect(audit.statusCode).toBe(200);
    const actions = audit.json().data.items.map((item: { action: string }) => item.action);
    expect(actions).toContain("config.update");
    expect(actions).toContain("user.ban");
    expect(actions).toContain("announcement.delete");
  });

  it("管理员错误密码被拒绝", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/admin/login",
      payload: { username: "admin", password: "definitely-wrong" }
    });
    expect(response.statusCode).toBe(401);
    expect(response.json().error.code).toBe("ADMIN_INVALID_CREDENTIALS");
  });

  it("管理员登出立即撤销 JWT，且重启后旧令牌仍失效", async () => {
    const token = await loginAdmin(app);
    const auth = { authorization: `Bearer ${token}` };

    const before = await app.inject({
      method: "GET",
      url: "/api/v1/admin/session",
      headers: auth
    });
    expect(before.statusCode).toBe(200);

    const logout = await app.inject({
      method: "POST",
      url: "/api/v1/admin/logout",
      headers: auth
    });
    expect(logout.statusCode).toBe(200);
    expect(logout.json().data).toMatchObject({
      loggedOut: true,
      revoked: true
    });

    const afterLogout = await app.inject({
      method: "GET",
      url: "/api/v1/admin/session",
      headers: auth
    });
    expect(afterLogout.statusCode).toBe(401);
    expect(afterLogout.json().error.code).toBe("ADMIN_SESSION_REVOKED");

    await app.close();
    app = (await createTestContext()).app;

    const afterRestart = await app.inject({
      method: "GET",
      url: "/api/v1/admin/session",
      headers: auth
    });
    expect(afterRestart.statusCode).toBe(401);
    expect(afterRestart.json().error.code).toBe("ADMIN_SESSION_REVOKED");
  });

  it("拒绝最小内存大于最大内存的配置", async () => {
    const token = await loginAdmin(app);
    const response = await app.inject({
      method: "PUT",
      url: "/api/v1/admin/config",
      headers: { authorization: `Bearer ${token}` },
      payload: { minMemoryMb: 32768, maxMemoryMb: 4096 }
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe("INVALID_MEMORY_RANGE");
  });

  it("管理台保存旧版找回密码路径时自动规范为 /auth/forgot", async () => {
    const token = await loginAdmin(app);
    const response = await app.inject({
      method: "PUT",
      url: "/api/v1/admin/config",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        forgotPasswordUrl: "https://skin.example.com/auth/password"
      }
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.forgotPasswordUrl).toBe(
      "https://skin.example.com/auth/forgot"
    );
  });

  it("管理台可查看并吊销启动器会话，不泄露令牌密文", async () => {
    const login = await loginPlayer(app);
    const sessionToken = login.body.data?.sessionToken as string;
    const adminToken = await loginAdmin(app);
    const auth = { authorization: `Bearer ${adminToken}` };

    const sessions = await app.inject({
      method: "GET",
      url: "/api/v1/admin/sessions?status=active",
      headers: auth
    });
    expect(sessions.statusCode).toBe(200);
    const sessionsBody = sessions.json();
    expect(sessionsBody.data.items).toHaveLength(1);
    expect(sessionsBody.data.items[0].user.username).toBe("SproutTester");
    expect(sessionsBody.data.items[0].status).toBe("active");
    expect(sessionsBody.data.summary.active).toBe(1);
    expect(sessions.body).not.toContain(sessionToken);
    expect(sessions.body).not.toContain("yggAccessTokenEnc");
    expect(sessions.body).not.toContain("mc-access-token-initial");

    const sessionId = sessionsBody.data.items[0].id as string;
    const revoke = await app.inject({
      method: "POST",
      url: `/api/v1/admin/sessions/${sessionId}/revoke`,
      headers: auth
    });
    expect(revoke.statusCode).toBe(200);
    expect(revoke.json().data.externalInvalidated).toBe(true);
    expect(yggdrasil.invalidateCalls).toHaveLength(1);

    const me = await app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { authorization: `Bearer ${sessionToken}` }
    });
    expect(me.statusCode).toBe(401);
    expect(me.json().error.code).toBe("SESSION_INVALID");

    const revoked = await app.inject({
      method: "GET",
      url: "/api/v1/admin/sessions?status=revoked",
      headers: auth
    });
    expect(revoked.statusCode).toBe(200);
    expect(revoked.json().data.items[0].status).toBe("revoked");

    const audit = await app.inject({
      method: "GET",
      url: "/api/v1/admin/audit",
      headers: auth
    });
    const actions = audit.json().data.items.map(
      (item: { action: string }) => item.action
    );
    expect(actions).toContain("session.revoke");
  });

  it("管理台可一次性吊销玩家的全部有效会话", async () => {
    const first = await loginPlayer(app);
    await loginPlayer(app);
    const userId = first.body.data?.user.id as string;
    const adminToken = await loginAdmin(app);
    const response = await app.inject({
      method: "POST",
      url: `/api/v1/admin/users/${userId}/sessions/revoke`,
      headers: { authorization: `Bearer ${adminToken}` }
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.revoked).toBe(2);
    expect(response.json().data.externalInvalidated).toBe(2);
    expect(yggdrasil.invalidateCalls).toHaveLength(2);

    const me = await app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { authorization: `Bearer ${first.body.data?.sessionToken}` }
    });
    expect(me.statusCode).toBe(401);
  });

  it("封禁玩家时同步尝试吊销其皮肤站令牌", async () => {
    const login = await loginPlayer(app);
    const userId = login.body.data?.user.id as string;
    const adminToken = await loginAdmin(app);
    const response = await app.inject({
      method: "PATCH",
      url: `/api/v1/admin/users/${userId}/ban`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { banned: true, reason: "同步注销测试" }
    });
    expect(response.statusCode).toBe(200);
    expect(yggdrasil.invalidateCalls).toHaveLength(1);
    expect(
      await prisma.launcherSession.count({
        where: { userId, revokedAt: null }
      })
    ).toBe(0);
  });
});
