import { afterEach, describe, expect, it, vi } from "vitest";
import { YggdrasilConnectClient } from "../src/services/yggdrasil-connect";

afterEach(() => {
  vi.unstubAllGlobals();
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" }
  });
}

describe("YggdrasilConnectClient", () => {
  it("严格解析并规范化 userinfo 角色 UUID", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        sub: "1",
        nickname: "sproutgame",
        selectedProfile: {
          id: "7F3C9A2E-5B8D-4C1F-9E6A-0B7D2C4F8E13",
          name: "SproutE2E"
        },
        availableProfiles: [
          {
            id: "7f3c9a2e5b8d4c1f9e6a0b7d2c4f8e13",
            name: "SproutE2E"
          }
        ]
      })
    );
    vi.stubGlobal("fetch", fetchMock);

    const info = await new YggdrasilConnectClient().getUserInfo({
      skinSiteUrl: "https://chuya.example.com/",
      accessToken: "access-token"
    });

    expect(info.selectedProfile).toEqual({
      id: "7f3c9a2e5b8d4c1f9e6a0b7d2c4f8e13",
      name: "SproutE2E"
    });
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      "https://chuya.example.com/yggc/userinfo"
    );
    const options = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(options.redirect).toBe("error");
    expect(new Headers(options.headers).get("authorization")).toBe(
      "Bearer access-token"
    );
  });

  it("刷新 token 使用表单参数并轮换 refresh_token", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        access_token: "new-access",
        refresh_token: "new-refresh",
        expires_in: 3600,
        scope: "openid profile offline_access Yggdrasil.PlayerProfiles.Select"
      })
    );
    vi.stubGlobal("fetch", fetchMock);

    const tokenSet = await new YggdrasilConnectClient().refreshToken({
      issuerUrl: "https://auth.example.com",
      clientId: "1",
      refreshToken: "old-refresh"
    });

    expect(tokenSet).toMatchObject({
      accessToken: "new-access",
      refreshToken: "new-refresh",
      expiresIn: 3600
    });
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      "https://auth.example.com/token"
    );
    const options = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const form = new URLSearchParams(String(options.body));
    expect(form.get("grant_type")).toBe("refresh_token");
    expect(form.get("refresh_token")).toBe("old-refresh");
    expect(form.get("client_id")).toBe("1");
  });

  it("拒绝非 HTTPS、带查询参数或账号密码的服务地址", async () => {
    const client = new YggdrasilConnectClient();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      client.getUserInfo({
        skinSiteUrl: "http://chuya.example.com",
        accessToken: "access-token"
      })
    ).rejects.toMatchObject({ statusCode: 503, code: "AUTH_CONFIG_INVALID" });
    await expect(
      client.getUserInfo({
        skinSiteUrl: "https://chuya.example.com?next=evil",
        accessToken: "access-token"
      })
    ).rejects.toMatchObject({ statusCode: 503, code: "AUTH_CONFIG_INVALID" });
    await expect(
      client.refreshToken({
        issuerUrl: "https://user:pass@auth.example.com#fragment",
        clientId: "1",
        refreshToken: "refresh"
      })
    ).rejects.toMatchObject({ statusCode: 503, code: "AUTH_CONFIG_INVALID" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("映射 userinfo 401 与 OAuth 刷新错误", async () => {
    const client = new YggdrasilConnectClient();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ error: "invalid_token" }, 401))
      .mockResolvedValueOnce(
        jsonResponse({ error: "invalid_grant" }, 400)
      )
      .mockResolvedValueOnce(
        jsonResponse({ error: "invalid_scope" }, 400)
      );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      client.getUserInfo({
        skinSiteUrl: "https://chuya.example.com",
        accessToken: "expired"
      })
    ).rejects.toMatchObject({ statusCode: 401, code: "OAUTH_TOKEN_INVALID" });
    await expect(
      client.refreshToken({
        issuerUrl: "https://auth.example.com",
        clientId: "1",
        refreshToken: "expired"
      })
    ).rejects.toMatchObject({ statusCode: 401, code: "MC_AUTH_EXPIRED" });
    await expect(
      client.refreshToken({
        issuerUrl: "https://auth.example.com",
        clientId: "1",
        refreshToken: "bad-scope"
      })
    ).rejects.toMatchObject({ statusCode: 403, code: "OAUTH_SCOPE_INVALID" });
  });

  it("远端 5xx 与网络错误统一映射为 OAUTH_UNAVAILABLE", async () => {
    const client = new YggdrasilConnectClient();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ error: "server_error" }, 503))
      .mockRejectedValueOnce(new TypeError("network down"));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      client.getUserInfo({
        skinSiteUrl: "https://chuya.example.com",
        accessToken: "access-token"
      })
    ).rejects.toMatchObject({ statusCode: 503, code: "OAUTH_UNAVAILABLE" });
    await expect(
      client.refreshToken({
        issuerUrl: "https://auth.example.com",
        clientId: "1",
        refreshToken: "refresh"
      })
    ).rejects.toMatchObject({ statusCode: 503, code: "OAUTH_UNAVAILABLE" });
  });
});
