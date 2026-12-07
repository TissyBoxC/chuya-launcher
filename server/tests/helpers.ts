import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app";
import { prisma } from "../src/db";
import { ApiError } from "../src/lib/errors";
import type {
  AuthenticateInput,
  RefreshInput,
  YggdrasilAuthResult,
  YggdrasilProvider
} from "../src/services/yggdrasil";
import type {
  OAuthTokenSet,
  OAuthUserInfo,
  YggdrasilConnectProvider
} from "../src/services/yggdrasil-connect";
import type { ServerStatus, StatusProvider } from "../src/services/server-status";

export const TEST_UUID = "0123456789abcdef0123456789abcdef";

export class FakeYggdrasil implements YggdrasilProvider {
  authenticateCalls: AuthenticateInput[] = [];
  refreshCalls: RefreshInput[] = [];
  invalidateCalls: Array<{ accessToken: string; clientToken: string }> = [];
  accessToken = "mc-access-token-initial";
  refreshToken = "mc-access-token-refreshed";
  profileName = "SproutTester";
  multiProfiles = [
    { id: "11111111111111111111111111111111", name: "FirstRole" },
    { id: "22222222222222222222222222222222", name: "SecondRole" }
  ];
  failAuthenticate: ApiError | null = null;
  failRefresh: ApiError | null = null;
  onRefresh: (() => Promise<void> | void) | null = null;

  async authenticate(
    _baseUrl: string,
    input: AuthenticateInput
  ): Promise<YggdrasilAuthResult> {
    this.authenticateCalls.push(input);
    if (this.failAuthenticate) {
      throw this.failAuthenticate;
    }
    if (input.password !== "correct-password") {
      throw new ApiError(401, "MC_AUTH_INVALID_CREDENTIALS", "账号或密码错误。");
    }

    if (input.username === "multi@example.com") {
      const selected =
        this.multiProfiles.find(
          (profile) =>
            (input.profileId && profile.id === input.profileId) ||
            (input.profileName && profile.name === input.profileName)
        ) ?? null;
      if (!selected) {
        throw new ApiError(
          409,
          "MC_PROFILE_SELECTION_REQUIRED",
          "该皮肤站账号拥有多个角色，请选择要进入游戏的角色。",
          { availableProfiles: this.multiProfiles }
        );
      }
      return {
        accessToken: "mc-access-token-multi",
        clientToken: input.clientToken ?? "test-client-token",
        selectedProfile: selected,
        availableProfiles: this.multiProfiles,
        user: { id: selected.id, username: selected.name }
      };
    }

    return {
      accessToken: this.accessToken,
      clientToken: input.clientToken ?? "test-client-token",
      selectedProfile: {
        id: TEST_UUID,
        name: this.profileName
      },
      availableProfiles: [
        {
          id: TEST_UUID,
          name: this.profileName
        }
      ],
      user: { id: TEST_UUID, username: this.profileName }
    };
  }

  async refresh(
    _baseUrl: string,
    input: RefreshInput
  ): Promise<YggdrasilAuthResult> {
    this.refreshCalls.push(input);
    await this.onRefresh?.();
    if (this.failRefresh) {
      throw this.failRefresh;
    }
    return {
      accessToken: this.refreshToken,
      clientToken: input.clientToken,
      selectedProfile: {
        id: TEST_UUID,
        name: this.profileName
      },
      availableProfiles: [
        {
          id: TEST_UUID,
          name: this.profileName
        }
      ],
      user: { id: TEST_UUID, username: this.profileName }
    };
  }

  async validate(): Promise<void> {}

  async invalidate(
    _baseUrl: string,
    input: { accessToken: string; clientToken: string }
  ): Promise<void> {
    this.invalidateCalls.push(input);
  }
}

export class FakeStatus implements StatusProvider {
  status: ServerStatus = {
    online: true,
    host: "127.0.0.1",
    port: 25565,
    playersOnline: 12,
    playersMax: 60,
    latencyMs: 22,
    version: "NeoForge 21.1.268",
    motd: "初芽 · 科技冒险",
    favicon: null,
    checkedAt: new Date().toISOString(),
    error: null
  };

  async getStatus(): Promise<ServerStatus> {
    return this.status;
  }

  invalidate(): void {}
}

export class FakeYggdrasilConnect implements YggdrasilConnectProvider {
  getUserInfoCalls: Array<{ skinSiteUrl: string; accessToken: string }> = [];
  refreshTokenCalls: Array<{
    issuerUrl: string;
    clientId: string;
    refreshToken: string;
  }> = [];
  userInfo: OAuthUserInfo = {
    sub: "oauth-user-1",
    nickname: "SproutOAuth",
    selectedProfile: {
      id: TEST_UUID,
      name: "SproutOAuth"
    },
    availableProfiles: [
      {
        id: TEST_UUID,
        name: "SproutOAuth"
      }
    ]
  };
  tokenSet: OAuthTokenSet = {
    accessToken: "oauth-access-token-initial",
    refreshToken: "oauth-refresh-token-initial",
    expiresIn: 3600
  };
  failGetUserInfo: ApiError | null = null;
  failRefreshToken: ApiError | null = null;

  async getUserInfo(input: {
    skinSiteUrl: string;
    accessToken: string;
  }): Promise<OAuthUserInfo> {
    this.getUserInfoCalls.push(input);
    if (this.failGetUserInfo) {
      throw this.failGetUserInfo;
    }
    return structuredClone(this.userInfo);
  }

  async refreshToken(input: {
    issuerUrl: string;
    clientId: string;
    refreshToken: string;
  }): Promise<OAuthTokenSet> {
    this.refreshTokenCalls.push(input);
    if (this.failRefreshToken) {
      throw this.failRefreshToken;
    }
    return structuredClone(this.tokenSet);
  }
}

export async function resetDatabase(): Promise<void> {
  await prisma.adminSession.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.launcherSession.deleteMany();
  await prisma.user.deleteMany();
  await prisma.announcement.deleteMany();
  await prisma.launcherConfig.deleteMany();
}

export interface TestContext {
  app: FastifyInstance;
  yggdrasil: FakeYggdrasil;
  yggdrasilConnect: FakeYggdrasilConnect;
  status: FakeStatus;
}

export async function createTestContext(): Promise<TestContext> {
  const yggdrasil = new FakeYggdrasil();
  const yggdrasilConnect = new FakeYggdrasilConnect();
  const status = new FakeStatus();
  const app = await buildApp({
    logger: false,
    services: { yggdrasil, yggdrasilConnect, serverStatus: status }
  });
  return { app, yggdrasil, yggdrasilConnect, status };
}

export async function loginPlayer(
  app: FastifyInstance,
  options: {
    password?: string;
    username?: string;
    profileId?: string;
    profileName?: string;
  } = {}
): Promise<{
  statusCode: number;
  body: {
    ok: boolean;
    data?: {
      sessionToken: string;
      expiresAt: string;
      user: { id: string; username: string; uuid: string };
      minecraft: {
        accessToken: string;
        clientToken: string;
        selectedProfile: { id: string; name: string };
        availableProfiles: Array<{ id: string; name: string }>;
      };
    };
    error?: {
      code: string;
      message: string;
      details?: { availableProfiles?: Array<{ id: string; name: string }> };
    };
  };
}> {
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/auth/login",
    payload: {
      username: options.username ?? "SproutTester",
      password: options.password ?? "correct-password",
      ...(options.profileId ? { profileId: options.profileId } : {}),
      ...(options.profileName ? { profileName: options.profileName } : {}),
      launcherVersion: "1.0.0-test"
    }
  });
  return {
    statusCode: response.statusCode,
    body: response.json()
  };
}

export async function loginAdmin(app: FastifyInstance): Promise<string> {
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/admin/login",
    payload: {
      username: process.env.ADMIN_USERNAME || "admin",
      password: process.env.ADMIN_PASSWORD || "change-me-before-deploy"
    }
  });
  if (response.statusCode !== 200) {
    throw new Error(`Admin login failed: ${response.statusCode} ${response.body}`);
  }
  return response.json().data.token as string;
}
