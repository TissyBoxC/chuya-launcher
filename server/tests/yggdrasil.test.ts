import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ApiError } from "../src/lib/errors";
import { YggdrasilClient } from "../src/services/yggdrasil";

let server: Server;
let baseUrl: string;
let lastAuthenticatePayload: Record<string, unknown> | null = null;
let lastRefreshPayload: Record<string, unknown> | null = null;
let lastInvalidatePayload: Record<string, unknown> | null = null;

async function readBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

function json(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

beforeAll(async () => {
  server = createServer(async (request, response) => {
    const body = await readBody(request);
    if (request.url === "/api/yggdrasil/authserver/authenticate") {
      lastAuthenticatePayload = body;
      if (body.username === "ChunkedHuge") {
        response.writeHead(200, { "content-type": "application/json" });
        const chunk = Buffer.alloc(64 * 1024, 0x20);
        for (let index = 0; index < 40; index += 1) {
          response.write(chunk);
        }
        response.end();
        return;
      }
      if (body.password === "bad-password") {
        return json(response, 403, {
          error: "ForbiddenOperationException",
          errorMessage: "Invalid credentials. Invalid username or password."
        });
      }
      if (body.password === "unverified-email") {
        return json(response, 403, {
          error: "ForbiddenOperationException",
          errorMessage: "You need to verify your email address before login."
        });
      }
      if (body.password === "no-profile-email") {
        return json(response, 403, {
          error: "ForbiddenOperationException",
          errorMessage: "你没有可用的角色，请先在皮肤站的角色管理中创建角色"
        });
      }
      if (body.username === "NoProfile") {
        return json(response, 200, {
          accessToken: "external-access",
          clientToken: body.clientToken,
          selectedProfile: null,
          availableProfiles: [],
          user: { id: "profile-user", username: "NoProfile" }
        });
      }
      if (body.username === "NoClientToken") {
        return json(response, 200, {
          accessToken: "external-access-without-client-token",
          selectedProfile: {
            id: "0123456789abcdef0123456789abcdef",
            name: "NoClientToken"
          },
          availableProfiles: [
            {
              id: "0123456789abcdef0123456789abcdef",
              name: "NoClientToken"
            }
          ]
        });
      }
      if (body.username === "SecondRole" || body.username === "multi@example.com") {
        return json(response, 200, {
          accessToken: "external-unbound-access",
          clientToken: body.clientToken,
          availableProfiles: [
            {
              id: "11111111111111111111111111111111",
              name: "FirstRole"
            },
            {
              id: "22222222222222222222222222222222",
              name: "SecondRole"
            }
          ],
          user: { id: "multi-user", username: "multi@example.com" }
        });
      }
      if (body.username === "PreselectedRole") {
        return json(response, 200, {
          accessToken: "external-preselected-access",
          clientToken: body.clientToken,
          selectedProfile: {
            id: "11111111111111111111111111111111",
            name: "FirstRole"
          },
          availableProfiles: [
            {
              id: "11111111111111111111111111111111",
              name: "FirstRole"
            },
            {
              id: "22222222222222222222222222222222",
              name: "SecondRole"
            }
          ],
          user: { id: "multi-user", username: "multi@example.com" }
        });
      }
      return json(response, 200, {
        accessToken: "external-access",
        clientToken: body.clientToken,
        selectedProfile: {
          id: "0123456789abcdef0123456789abcdef",
          name: "ExternalPlayer"
        },
        availableProfiles: [
          {
            id: "0123456789abcdef0123456789abcdef",
            name: "ExternalPlayer"
          }
        ],
        user: {
          id: "0123456789abcdef0123456789abcdef",
          username: "ExternalPlayer"
        }
      });
    }
    if (request.url === "/api/yggdrasil/authserver/refresh") {
      lastRefreshPayload = body;
      const selectedProfile = body.selectedProfile ?? {
        id: "0123456789abcdef0123456789abcdef",
        name: "ExternalPlayer"
      };
      return json(response, 200, {
        accessToken:
          body.accessToken === "external-unbound-access" ||
          body.accessToken === "external-preselected-access"
            ? "external-access-bound"
            : "external-access-refreshed",
        clientToken: body.clientToken,
        selectedProfile,
        availableProfiles: [selectedProfile]
      });
    }
    if (request.url === "/api/yggdrasil/authserver/invalidate") {
      lastInvalidatePayload = body;
      response.writeHead(204);
      return response.end();
    }
    if (request.url === "/api/yggdrasil/authserver/validate") {
      response.writeHead(204);
      return response.end();
    }
    json(response, 404, { error: "NotFound" });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}/api/yggdrasil`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve()))
  );
});

describe("Yggdrasil 外置登录客户端", () => {
  it("按 Blessing Skin 协议发送 authenticate 并解析角色", async () => {
    const client = new YggdrasilClient();
    const result = await client.authenticate(baseUrl, {
      username: "ExternalPlayer",
      password: "correct",
      clientToken: "client-token-123"
    });
    expect(result.accessToken).toBe("external-access");
    expect(result.selectedProfile).toEqual({
      id: "0123456789abcdef0123456789abcdef",
      name: "ExternalPlayer"
    });
    expect(lastAuthenticatePayload).toMatchObject({
      agent: { name: "Minecraft", version: 1 },
      username: "ExternalPlayer",
      password: "correct",
      clientToken: "client-token-123",
      requestUser: true
    });
  });

  it("把皮肤站 Invalid credentials 转换为可读中文错误", async () => {
    const client = new YggdrasilClient();
    await expect(
      client.authenticate(baseUrl, {
        username: "ExternalPlayer",
        password: "bad-password"
      })
    ).rejects.toMatchObject({
      statusCode: 401,
      code: "MC_AUTH_INVALID_CREDENTIALS",
      message: "账号或密码错误。"
    });
  });

  it("把皮肤站邮箱未验证错误转换为可操作的中文提示", async () => {
    const client = new YggdrasilClient();
    await expect(
      client.authenticate(baseUrl, {
        username: "ExternalPlayer",
        password: "unverified-email"
      })
    ).rejects.toMatchObject({
      statusCode: 403,
      code: "MC_EMAIL_NOT_VERIFIED",
      message: expect.stringContaining("邮箱验证")
    });
  });

  it("refresh 返回新的 Minecraft 访问令牌", async () => {
    const client = new YggdrasilClient();
    const result = await client.refresh(baseUrl, {
      accessToken: "old-access",
      clientToken: "client-token-123"
    });
    expect(result.accessToken).toBe("external-access-refreshed");
    expect(result.clientToken).toBe("client-token-123");
  });

  it("invalidate 使用正确端点", async () => {
    const client = new YggdrasilClient();
    await client.invalidate(baseUrl, {
      accessToken: "external-access",
      clientToken: "client-token-123"
    });
    expect(lastInvalidatePayload).toEqual({
      accessToken: "external-access",
      clientToken: "client-token-123"
    });
  });

  it("拒绝非 http(s) 配置", async () => {
    const client = new YggdrasilClient();
    await expect(
      client.authenticate("ftp://invalid.example/api/yggdrasil", {
        username: "a",
        password: "b"
      })
    ).rejects.toBeInstanceOf(ApiError);
  });

  it("兼容以 /authserver 结尾的配置地址，不重复拼接", async () => {
    const client = new YggdrasilClient();
    const result = await client.authenticate(`${baseUrl}/authserver/`, {
      username: "ExternalPlayer",
      password: "correct",
      clientToken: "client-token-456"
    });
    expect(result.selectedProfile.name).toBe("ExternalPlayer");
  });

  it("兼容以 /sessionserver 结尾的配置地址", async () => {
    const client = new YggdrasilClient();
    const result = await client.authenticate(`${baseUrl}/sessionserver`, {
      username: "ExternalPlayer",
      password: "correct",
      clientToken: "client-token-789"
    });
    expect(result.selectedProfile.name).toBe("ExternalPlayer");
  });

  it("皮肤站未返回 clientToken 时回填请求中的客户端令牌", async () => {
    const client = new YggdrasilClient();
    const result = await client.authenticate(baseUrl, {
      username: "NoClientToken",
      password: "correct",
      clientToken: "client-token-fallback"
    });
    expect(result.clientToken).toBe("client-token-fallback");
  });

  it("账号未创建 Minecraft 角色时给出明确提示", async () => {
    const client = new YggdrasilClient();
    await expect(
      client.authenticate(baseUrl, {
        username: "NoProfile",
        password: "correct"
      })
    ).rejects.toMatchObject({
      statusCode: 403,
      code: "MC_PROFILE_REQUIRED",
      message: expect.stringContaining("创建 Minecraft 角色")
    });
  });

  it("把皮肤站“没有可用角色”错误映射为创建角色提示", async () => {
    const client = new YggdrasilClient();
    await expect(
      client.authenticate(baseUrl, {
        username: "NoProfileByError",
        password: "no-profile-email"
      })
    ).rejects.toMatchObject({
      statusCode: 403,
      code: "MC_PROFILE_REQUIRED",
      message: expect.stringContaining("创建角色")
    });
  });

  it("多角色账号可用角色名登录，并通过 refresh 绑定所选角色", async () => {
    const client = new YggdrasilClient();
    const result = await client.authenticate(baseUrl, {
      username: "SecondRole",
      password: "correct",
      clientToken: "multi-client-token"
    });
    expect(result.accessToken).toBe("external-access-bound");
    expect(result.selectedProfile).toEqual({
      id: "22222222222222222222222222222222",
      name: "SecondRole"
    });
    expect(lastRefreshPayload).toMatchObject({
      accessToken: "external-unbound-access",
      clientToken: "multi-client-token",
      selectedProfile: {
        id: "22222222222222222222222222222222",
        name: "SecondRole"
      }
    });
  });

  it("多角色账号用邮箱登录时要求改用角色名，并注销未绑定令牌", async () => {
    const client = new YggdrasilClient();
    await expect(
      client.authenticate(baseUrl, {
        username: "multi@example.com",
        password: "correct",
        clientToken: "multi-email-client-token"
      })
    ).rejects.toMatchObject({
      statusCode: 409,
      code: "MC_PROFILE_SELECTION_REQUIRED",
      message: expect.stringContaining("角色名"),
      details: {
        availableProfiles: expect.arrayContaining([
          expect.objectContaining({ name: "FirstRole" }),
          expect.objectContaining({ name: "SecondRole" })
        ])
      }
    });
    expect(lastInvalidatePayload).toMatchObject({
      accessToken: "external-unbound-access",
      clientToken: "multi-email-client-token"
    });
  });

  it("皮肤站返回默认角色时，仍按 profileId 重新绑定玩家所选角色", async () => {
    const client = new YggdrasilClient();
    const result = await client.authenticate(baseUrl, {
      username: "PreselectedRole",
      password: "correct",
      clientToken: "multi-selected-client-token",
      profileId: "22222222222222222222222222222222"
    });
    expect(result.accessToken).toBe("external-access-bound");
    expect(result.selectedProfile).toEqual({
      id: "22222222222222222222222222222222",
      name: "SecondRole"
    });
    expect(lastRefreshPayload).toMatchObject({
      accessToken: "external-preselected-access",
      clientToken: "multi-selected-client-token",
      selectedProfile: {
        id: "22222222222222222222222222222222",
        name: "SecondRole"
      }
    });
  });

  it("validate 支持 Blessing Skin 的 204 空响应", async () => {
    const client = new YggdrasilClient();
    await expect(
      client.validate(baseUrl, {
        accessToken: "external-access",
        clientToken: "client-token-123"
      })
    ).resolves.toBeUndefined();
  });

  it("拒绝没有 Content-Length 的超大 chunked 响应", async () => {
    const client = new YggdrasilClient();
    await expect(
      client.authenticate(baseUrl, {
        username: "ChunkedHuge",
        password: "correct"
      })
    ).rejects.toMatchObject({
      statusCode: 502,
      code: "SKIN_SITE_INVALID_RESPONSE",
      message: expect.stringContaining("内容过大")
    });
  });
});
