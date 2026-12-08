import crypto from "node:crypto";
import { env } from "../env";
import { ApiError } from "../lib/errors";
import { validateServiceUrl } from "../lib/url-policy";

export interface YggdrasilProfile {
  id: string;
  name: string;
}

export interface YggdrasilAuthResult {
  accessToken: string;
  clientToken: string;
  selectedProfile: YggdrasilProfile;
  availableProfiles: YggdrasilProfile[];
  user?: {
    id?: string;
    username?: string;
    properties?: Array<{ name: string; value: string }>;
  };
}

export interface AuthenticateInput {
  username: string;
  password: string;
  clientToken?: string;
  requestUser?: boolean;
  profileId?: string;
  profileName?: string;
}

export interface RefreshInput {
  accessToken: string;
  clientToken: string;
  requestUser?: boolean;
  selectedProfile?: YggdrasilProfile;
}

export interface YggdrasilProvider {
  authenticate(baseUrl: string, input: AuthenticateInput): Promise<YggdrasilAuthResult>;
  refresh(baseUrl: string, input: RefreshInput): Promise<YggdrasilAuthResult>;
  validate(
    baseUrl: string,
    input: { accessToken: string; clientToken: string }
  ): Promise<void>;
  invalidate(
    baseUrl: string,
    input: { accessToken: string; clientToken: string }
  ): Promise<void>;
}

interface YggdrasilErrorBody {
  error?: string;
  errorMessage?: string;
  cause?: string;
}

interface ParsedAuthResponse {
  accessToken: string;
  clientToken: string;
  selectedProfile: YggdrasilProfile | null;
  availableProfiles: YggdrasilProfile[];
  user?: YggdrasilAuthResult["user"];
}

type JsonRecord = Record<string, unknown>;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

function normalizeBaseUrl(baseUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
    validateServiceUrl(baseUrl, env, "皮肤站 Yggdrasil 地址");
  } catch {
    throw new ApiError(
      503,
      "AUTH_CONFIG_INVALID",
      "皮肤站 Yggdrasil 地址配置无效，必须使用符合环境安全要求的 HTTP(S) 地址。"
    );
  }
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new ApiError(
      503,
      "AUTH_CONFIG_INVALID",
      "皮肤站 Yggdrasil 地址必须使用 HTTP(S)。"
    );
  }
  parsed.hash = "";
  parsed.search = "";
  let pathname = parsed.pathname.replace(/\/+$/g, "");
  pathname = pathname.replace(/\/authserver$/i, "");
  pathname = pathname.replace(/\/sessionserver$/i, "");
  parsed.pathname = pathname || "/";
  return parsed.toString().replace(/\/$/, "");
}

function endpoint(baseUrl: string, path: string): string {
  return `${normalizeBaseUrl(baseUrl)}${path}`;
}

async function readResponseTextBounded(response: Response): Promise<string> {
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
        throw new ApiError(
          502,
          "SKIN_SITE_INVALID_RESPONSE",
          "皮肤站响应异常（内容过大）。"
        );
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString("utf8");
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function safeProfile(value: unknown): YggdrasilProfile | null {
  if (!isRecord(value)) {
    return null;
  }
  if (typeof value.id !== "string" || typeof value.name !== "string") {
    return null;
  }
  if (!/^[0-9a-fA-F]{32}$/.test(value.id.replace(/-/g, ""))) {
    return null;
  }
  return {
    id: value.id.replace(/-/g, "").toLowerCase(),
    name: value.name
  };
}

function parseAuthResponse(value: unknown): ParsedAuthResponse {
  if (!isRecord(value)) {
    throw new ApiError(
      502,
      "SKIN_SITE_INVALID_RESPONSE",
      "皮肤站返回了无法识别的登录数据。"
    );
  }
  if (typeof value.accessToken !== "string" || !value.accessToken) {
    throw new ApiError(
      502,
      "SKIN_SITE_INVALID_RESPONSE",
      "皮肤站登录响应缺少 accessToken。"
    );
  }
  const selectedProfile = safeProfile(value.selectedProfile);
  const availableProfiles = Array.isArray(value.availableProfiles)
    ? value.availableProfiles
        .map(safeProfile)
        .filter((profile): profile is YggdrasilProfile => profile !== null)
    : selectedProfile
      ? [selectedProfile]
      : [];

  return {
    accessToken: value.accessToken,
    clientToken:
      typeof value.clientToken === "string" && value.clientToken
        ? value.clientToken
        : "",
    selectedProfile,
    availableProfiles,
    user: isRecord(value.user)
      ? {
          id: typeof value.user.id === "string" ? value.user.id : undefined,
          username:
            typeof value.user.username === "string" ? value.user.username : undefined,
          properties: Array.isArray(value.user.properties)
            ? value.user.properties
                .filter(
                  (property): property is { name: string; value: string } =>
                    isRecord(property) &&
                    typeof property.name === "string" &&
                    typeof property.value === "string"
                )
                .map((property) => ({ name: property.name, value: property.value }))
            : undefined
        }
      : undefined
  };
}

function profileMatches(
  profile: YggdrasilProfile,
  target: { id?: string; name?: string }
): boolean {
  const wantedId = target.id?.replace(/-/g, "").toLowerCase();
  if (wantedId && profile.id.toLowerCase() === wantedId) {
    return true;
  }
  const wantedName = target.name?.trim().toLowerCase();
  return Boolean(wantedName && profile.name.toLowerCase() === wantedName);
}

function selectProfile(
  parsed: ParsedAuthResponse,
  preferred: { id?: string; name?: string }
): YggdrasilProfile | null {
  const fromAvailable = (target: { id?: string; name?: string }) =>
    parsed.availableProfiles.find((profile) => profileMatches(profile, target)) ?? null;

  if (preferred.id || preferred.name) {
    const matched = fromAvailable(preferred);
    if (matched) {
      return matched;
    }
  }

  if (parsed.selectedProfile) {
    return parsed.selectedProfile;
  }

  return parsed.availableProfiles.length === 1 ? parsed.availableProfiles[0]! : null;
}

function profileRequiredError(): ApiError {
  return new ApiError(
    403,
    "MC_PROFILE_REQUIRED",
    "该皮肤站账号尚未创建 Minecraft 角色，请先在皮肤站创建角色后再登录。"
  );
}

function profileSelectionError(profiles: YggdrasilProfile[]): ApiError {
  return new ApiError(
    409,
    "MC_PROFILE_SELECTION_REQUIRED",
    "该皮肤站账号拥有多个角色，请选择要进入游戏的角色（或把“皮肤站账号”改为角色名）后重试。",
    { availableProfiles: profiles }
  );
}

function toAuthResult(
  parsed: ParsedAuthResponse,
  fallbackToken: string,
  selectedProfile: YggdrasilProfile
): YggdrasilAuthResult {
  const availableProfiles = parsed.availableProfiles.some(
    (profile) => profile.id === selectedProfile.id
  )
    ? parsed.availableProfiles
    : [selectedProfile, ...parsed.availableProfiles];

  return {
    accessToken: parsed.accessToken,
    clientToken: parsed.clientToken || fallbackToken,
    selectedProfile,
    availableProfiles,
    user: parsed.user
  };
}

function humanizeExternalError(
  status: number,
  body: YggdrasilErrorBody,
  action: "login" | "refresh" | "validate" | "invalidate"
): ApiError {
  const raw = `${body.error ?? ""} ${body.errorMessage ?? ""} ${body.cause ?? ""}`.toLowerCase();
  if (status === 401 || status === 403) {
    if (raw.includes("invalid credentials") || raw.includes("password") || raw.includes("密码")) {
      return new ApiError(401, "MC_AUTH_INVALID_CREDENTIALS", "账号或密码错误。");
    }
    if (
      raw.includes("没有可用的角色") ||
      raw.includes("no-available-profiles") ||
      raw.includes("no available profile") ||
      raw.includes("尚未创建")
    ) {
      return profileRequiredError();
    }
    if (
      raw.includes("verify") ||
      raw.includes("verification") ||
      raw.includes("email") ||
      raw.includes("邮箱") ||
      raw.includes("验证")
    ) {
      return new ApiError(
        403,
        "MC_EMAIL_NOT_VERIFIED",
        "邮箱尚未验证，请先在皮肤站完成邮箱验证后再登录。"
      );
    }
    if (
      raw.includes("token") ||
      raw.includes("session") ||
      raw.includes("expired") ||
      action === "refresh" ||
      action === "validate"
    ) {
      return new ApiError(401, "MC_AUTH_EXPIRED", "登录状态已过期，请重新登录。");
    }
    return new ApiError(
      403,
      "MC_AUTH_FORBIDDEN",
      body.errorMessage?.slice(0, 180) || "皮肤站拒绝了这次登录请求。"
    );
  }
  if (status === 429) {
    return new ApiError(429, "SKIN_SITE_RATE_LIMITED", "皮肤站请求过于频繁，请稍后再试。");
  }
  return new ApiError(
    503,
    "SKIN_SITE_UNAVAILABLE",
    "暂时无法连接皮肤站，请稍后重试或联系管理员。"
  );
}

export class YggdrasilClient implements YggdrasilProvider {
  async authenticate(
    baseUrl: string,
    input: AuthenticateInput
  ): Promise<YggdrasilAuthResult> {
    const clientToken = input.clientToken?.trim() || crypto.randomUUID();
    const response = await this.request(baseUrl, "/authserver/authenticate", {
      agent: { name: "Minecraft", version: 1 },
      username: input.username,
      password: input.password,
      clientToken,
      requestUser: input.requestUser ?? true
    }, "login");

    const parsed = parseAuthResponse(response);
    if (parsed.availableProfiles.length === 0) {
      await this.invalidate(baseUrl, {
        accessToken: parsed.accessToken,
        clientToken: parsed.clientToken || clientToken
      }).catch(() => undefined);
      throw profileRequiredError();
    }

    const roleName =
      input.profileName ??
      (input.username.includes("@") ? undefined : input.username);
    const selectedProfile = selectProfile(parsed, {
      id: input.profileId,
      name: roleName
    });
    if (!selectedProfile) {
      await this.invalidate(baseUrl, {
        accessToken: parsed.accessToken,
        clientToken: parsed.clientToken || clientToken
      }).catch(() => undefined);
      throw profileSelectionError(parsed.availableProfiles);
    }

    // 皮肤站有时会返回默认 selectedProfile。只要它正是玩家要的角色，就
    // 不需要额外 refresh；否则必须带 selectedProfile 调 refresh，让皮肤站
    // 把 accessToken 真正绑定到玩家选中的角色上。
    if (parsed.selectedProfile?.id === selectedProfile.id) {
      return toAuthResult(parsed, clientToken, selectedProfile);
    }

    try {
      const bound = await this.refresh(baseUrl, {
        accessToken: parsed.accessToken,
        clientToken: parsed.clientToken || clientToken,
        requestUser: input.requestUser ?? true,
        selectedProfile
      });
      return bound;
    } catch (error) {
      await this.invalidate(baseUrl, {
        accessToken: parsed.accessToken,
        clientToken: parsed.clientToken || clientToken
      }).catch(() => undefined);
      throw error;
    }
  }

  async refresh(baseUrl: string, input: RefreshInput): Promise<YggdrasilAuthResult> {
    const response = await this.request(baseUrl, "/authserver/refresh", {
      accessToken: input.accessToken,
      clientToken: input.clientToken,
      requestUser: input.requestUser ?? true,
      ...(input.selectedProfile ? { selectedProfile: input.selectedProfile } : {})
    }, "refresh");

    const parsed = parseAuthResponse(response);
    const selectedProfile = parsed.selectedProfile ??
      selectProfile(parsed, {
        id: input.selectedProfile?.id,
        name: input.selectedProfile?.name
      });
    if (!selectedProfile) {
      if (parsed.availableProfiles.length === 0) {
        throw profileRequiredError();
      }
      throw profileSelectionError(parsed.availableProfiles);
    }
    return toAuthResult(parsed, input.clientToken, selectedProfile);
  }

  async validate(
    baseUrl: string,
    input: { accessToken: string; clientToken: string }
  ): Promise<void> {
    await this.request(
      baseUrl,
      "/authserver/validate",
      {
        accessToken: input.accessToken,
        clientToken: input.clientToken
      },
      "validate",
      true
    );
  }

  async invalidate(
    baseUrl: string,
    input: { accessToken: string; clientToken: string }
  ): Promise<void> {
    await this.request(
      baseUrl,
      "/authserver/invalidate",
      {
        accessToken: input.accessToken,
        clientToken: input.clientToken
      },
      "invalidate",
      true
    );
  }

  private async request(
    baseUrl: string,
    path: string,
    payload: JsonRecord,
    action: "login" | "refresh" | "validate" | "invalidate",
    allowEmptyResponse = false
  ): Promise<unknown> {
    let url: string;
    try {
      url = endpoint(baseUrl, path);
    } catch (error) {
      if (error instanceof ApiError) {
        throw error;
      }
      throw new ApiError(503, "AUTH_CONFIG_INVALID", "皮肤站地址配置无效。");
    }

    let response: Response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          "User-Agent": "ChuyaLauncherServer/1.0"
        },
        body: JSON.stringify(payload),
        redirect: "error",
        signal: AbortSignal.timeout(env.requestTimeoutMs)
      });
    } catch (error) {
      if (error instanceof Error && error.name === "TimeoutError") {
        throw new ApiError(
          504,
          "SKIN_SITE_TIMEOUT",
          "皮肤站响应超时，请稍后重试。"
        );
      }
      throw new ApiError(
        503,
        "SKIN_SITE_UNAVAILABLE",
        "无法连接皮肤站，请检查网络或联系管理员。"
      );
    }

    const contentLength = Number(response.headers.get("content-length") ?? "0");
    if (contentLength > MAX_RESPONSE_BYTES) {
      throw new ApiError(
        502,
        "SKIN_SITE_INVALID_RESPONSE",
        "皮肤站响应异常（内容过大）。"
      );
    }
    const text = await readResponseTextBounded(response);
    let body: unknown = null;
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        throw new ApiError(
          502,
          "SKIN_SITE_INVALID_RESPONSE",
          "皮肤站返回了非 JSON 响应，请检查 Yggdrasil 地址是否填写正确。"
        );
      }
    }

    if (!response.ok) {
      const errorBody = isRecord(body)
        ? {
            error: typeof body.error === "string" ? body.error : undefined,
            errorMessage:
              typeof body.errorMessage === "string" ? body.errorMessage : undefined,
            cause: typeof body.cause === "string" ? body.cause : undefined
          }
        : {};
      throw humanizeExternalError(response.status, errorBody, action);
    }

    if (!text) {
      if (allowEmptyResponse) {
        return null;
      }
      throw new ApiError(
        502,
        "SKIN_SITE_INVALID_RESPONSE",
        "皮肤站返回了空响应。"
      );
    }
    return body;
  }
}
