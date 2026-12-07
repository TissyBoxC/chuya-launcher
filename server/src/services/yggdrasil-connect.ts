import { env } from "../env";
import { ApiError } from "../lib/errors";

export interface OAuthProfile {
  id: string;
  name: string;
}

export interface OAuthUserInfo {
  sub: string;
  nickname?: string;
  selectedProfile?: OAuthProfile;
  availableProfiles?: OAuthProfile[];
}

export interface OAuthTokenSet {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  idToken?: string;
  scope?: string;
}

export interface YggdrasilConnectProvider {
  getUserInfo(input: {
    skinSiteUrl: string;
    accessToken: string;
  }): Promise<OAuthUserInfo>;
  refreshToken(input: {
    issuerUrl: string;
    clientId: string;
    refreshToken: string;
  }): Promise<OAuthTokenSet>;
}

type JsonRecord = Record<string, unknown>;

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const PROFILE_NAME_MAX_LENGTH = 64;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function configInvalid(message: string): ApiError {
  return new ApiError(503, "AUTH_CONFIG_INVALID", message);
}

function invalidResponse(message: string): ApiError {
  return new ApiError(502, "OAUTH_INVALID_RESPONSE", message);
}

function unavailable(): ApiError {
  return new ApiError(
    503,
    "OAUTH_UNAVAILABLE",
    "OAuth 授权服务暂时不可用，请稍后重试或联系管理员。"
  );
}

function tokenInvalid(): ApiError {
  return new ApiError(
    401,
    "OAUTH_TOKEN_INVALID",
    "OAuth 登录令牌无效或已过期，请重新授权。"
  );
}

function scopeInvalid(): ApiError {
  return new ApiError(
    403,
    "OAUTH_SCOPE_INVALID",
    "OAuth 授权范围无效，请联系管理员检查皮肤站 OAuth 配置。"
  );
}

function tokenExpired(): ApiError {
  return new ApiError(401, "MC_AUTH_EXPIRED", "登录状态已过期，请重新登录。");
}

function endpoint(baseUrl: string, path: string, label: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
  } catch {
    throw configInvalid(`${label}配置无效，必须是完整的 HTTPS 地址。`);
  }
  if (parsed.protocol !== "https:") {
    throw configInvalid(`${label}必须使用 HTTPS。`);
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw configInvalid(`${label}不能包含账号密码、查询参数或片段。`);
  }
  parsed.pathname = `${parsed.pathname.replace(/\/+$/g, "")}${path}`;
  return parsed;
}

async function readResponseTextBounded(response: Response): Promise<string> {
  const contentLength = Number(response.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_RESPONSE_BYTES) {
    throw invalidResponse("OAuth 服务响应异常（内容过大）。");
  }
  if (!response.body) {
    return "";
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      totalBytes += value.byteLength;
      if (totalBytes > MAX_RESPONSE_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw invalidResponse("OAuth 服务响应异常（内容过大）。");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString("utf8");
}

function tryParseJson(text: string): unknown | null {
  if (!text) {
    return null;
  }
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function externalErrorCode(body: unknown): string | undefined {
  if (!isRecord(body) || typeof body.error !== "string") {
    return undefined;
  }
  return body.error.trim().toLowerCase();
}

function externalErrorDescription(body: unknown): string | undefined {
  if (!isRecord(body)) {
    return undefined;
  }
  if (typeof body.error_description === "string") {
    return body.error_description.trim().slice(0, 180);
  }
  if (typeof body.errorMessage === "string") {
    return body.errorMessage.trim().slice(0, 180);
  }
  return undefined;
}

function isScopeError(code: string | undefined): boolean {
  return code === "invalid_scope" || code === "insufficient_scope";
}

function mapUserInfoError(status: number, body: unknown): ApiError {
  const code = externalErrorCode(body);
  if (status === 401) {
    return tokenInvalid();
  }
  if (status === 403 || isScopeError(code)) {
    return scopeInvalid();
  }
  if (status >= 500 || status === 429) {
    return unavailable();
  }
  if (status >= 400) {
    return tokenInvalid();
  }
  return unavailable();
}

function mapRefreshError(status: number, body: unknown): ApiError {
  const code = externalErrorCode(body);
  if (status === 401 || code === "invalid_grant") {
    return tokenExpired();
  }
  if (status === 403 || isScopeError(code)) {
    return scopeInvalid();
  }
  if (status >= 500 || status === 429) {
    return unavailable();
  }
  const description = externalErrorDescription(body);
  return new ApiError(
    400,
    "OAUTH_REFRESH_REJECTED",
    description || "OAuth 授权服务拒绝了刷新请求。"
  );
}

function parseProfile(value: unknown, fieldName: string): OAuthProfile | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (!isRecord(value)) {
    throw invalidResponse(`OAuth 用户信息中的 ${fieldName} 格式无效。`);
  }
  if (typeof value.id !== "string" || typeof value.name !== "string") {
    throw invalidResponse(`OAuth 用户信息中的 ${fieldName} 缺少 id 或 name。`);
  }
  const id = value.id.replace(/-/g, "").toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(id)) {
    throw invalidResponse(`OAuth 用户信息中的 ${fieldName} 不是有效的 32 位 UUID。`);
  }
  const name = value.name.trim();
  if (!name || name.length > PROFILE_NAME_MAX_LENGTH) {
    throw invalidResponse(`OAuth 用户信息中的 ${fieldName} 名称无效。`);
  }
  return { id, name };
}

function parseUserInfo(value: unknown): OAuthUserInfo {
  if (!isRecord(value)) {
    throw invalidResponse("OAuth 用户信息响应不是 JSON 对象。");
  }
  if (typeof value.sub !== "string" || !value.sub.trim()) {
    throw invalidResponse("OAuth 用户信息缺少 sub。");
  }
  if (value.nickname !== undefined && typeof value.nickname !== "string") {
    throw invalidResponse("OAuth 用户信息中的 nickname 格式无效。");
  }
  if (
    value.availableProfiles !== undefined &&
    !Array.isArray(value.availableProfiles)
  ) {
    throw invalidResponse("OAuth 用户信息中的 availableProfiles 格式无效。");
  }

  return {
    sub: value.sub.trim(),
    ...(typeof value.nickname === "string"
      ? { nickname: value.nickname.trim() }
      : {}),
    ...(value.selectedProfile === undefined || value.selectedProfile === null
      ? {}
      : {
          selectedProfile: parseProfile(
            value.selectedProfile,
            "selectedProfile"
          )!
        }),
    ...(Array.isArray(value.availableProfiles)
      ? {
          availableProfiles: value.availableProfiles.map((profile, index) => {
            const parsed = parseProfile(profile, `availableProfiles[${index}]`);
            if (!parsed) {
              throw invalidResponse(
                `OAuth 用户信息中的 availableProfiles[${index}] 格式无效。`
              );
            }
            return parsed;
          })
        }
      : {})
  };
}

function parseTokenSet(value: unknown, previousRefreshToken: string): OAuthTokenSet {
  if (!isRecord(value)) {
    throw invalidResponse("OAuth token 响应不是 JSON 对象。");
  }
  if (typeof value.access_token !== "string" || !value.access_token.trim()) {
    throw invalidResponse("OAuth token 响应缺少 access_token。");
  }
  const refreshToken =
    typeof value.refresh_token === "string" && value.refresh_token.trim()
      ? value.refresh_token.trim()
      : previousRefreshToken;
  const rawExpiresIn =
    typeof value.expires_in === "number"
      ? value.expires_in
      : typeof value.expires_in === "string"
        ? Number(value.expires_in)
        : Number.NaN;
  if (!Number.isFinite(rawExpiresIn) || rawExpiresIn < 0) {
    throw invalidResponse("OAuth token 响应中的 expires_in 无效。");
  }
  if (value.id_token !== undefined && typeof value.id_token !== "string") {
    throw invalidResponse("OAuth token 响应中的 id_token 格式无效。");
  }
  if (value.scope !== undefined && typeof value.scope !== "string") {
    throw invalidResponse("OAuth token 响应中的 scope 格式无效。");
  }

  return {
    accessToken: value.access_token.trim(),
    refreshToken,
    expiresIn: Math.floor(rawExpiresIn),
    ...(typeof value.id_token === "string" ? { idToken: value.id_token } : {}),
    ...(typeof value.scope === "string" ? { scope: value.scope } : {})
  };
}

export class YggdrasilConnectClient implements YggdrasilConnectProvider {
  async getUserInfo(input: {
    skinSiteUrl: string;
    accessToken: string;
  }): Promise<OAuthUserInfo> {
    const accessToken = input.accessToken.trim();
    if (!accessToken) {
      throw tokenInvalid();
    }
    const url = endpoint(input.skinSiteUrl, "/yggc/userinfo", "皮肤站地址");

    let response: Response;
    try {
      response = await fetch(url, {
        method: "GET",
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${accessToken}`,
          "User-Agent": "ChuyaLauncherServer/1.0"
        },
        redirect: "error",
        signal: AbortSignal.timeout(env.requestTimeoutMs)
      });
    } catch {
      throw unavailable();
    }

    const text = await readResponseTextBounded(response);
    const body = tryParseJson(text);
    if (!response.ok) {
      throw mapUserInfoError(response.status, body);
    }
    if (!text || body === null) {
      throw invalidResponse("OAuth 用户信息响应不是有效 JSON。");
    }
    return parseUserInfo(body);
  }

  async refreshToken(input: {
    issuerUrl: string;
    clientId: string;
    refreshToken: string;
  }): Promise<OAuthTokenSet> {
    const url = endpoint(input.issuerUrl, "/token", "OAuth 授权服务地址");
    const form = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: input.refreshToken,
      client_id: input.clientId
    });

    let response: Response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/x-www-form-urlencoded",
          "User-Agent": "ChuyaLauncherServer/1.0"
        },
        body: form.toString(),
        redirect: "error",
        signal: AbortSignal.timeout(env.requestTimeoutMs)
      });
    } catch {
      throw unavailable();
    }

    const text = await readResponseTextBounded(response);
    const body = tryParseJson(text);
    if (!response.ok) {
      throw mapRefreshError(response.status, body);
    }
    if (!text || body === null) {
      throw invalidResponse("OAuth token 响应不是有效 JSON。");
    }
    return parseTokenSet(body, input.refreshToken);
  }
}
