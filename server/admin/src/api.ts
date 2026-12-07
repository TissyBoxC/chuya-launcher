const API_ROOT = "/api/v1";
const TOKEN_KEY = "chuya.admin.token";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let authToken = sessionStorage.getItem(TOKEN_KEY) ?? "";

export function setAuthToken(token: string): void {
  authToken = token;
  if (token) {
    sessionStorage.setItem(TOKEN_KEY, token);
  } else {
    sessionStorage.removeItem(TOKEN_KEY);
  }
}

export function getAuthToken(): string {
  return authToken;
}

async function request<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  if (authToken) {
    headers.set("authorization", `Bearer ${authToken}`);
  }

  let response: Response;
  try {
    response = await fetch(`${API_ROOT}${path}`, {
      ...options,
      headers
    });
  } catch {
    throw new ApiError(0, "NETWORK_ERROR", "无法连接后端，请检查服务是否已启动。");
  }

  const contentType = response.headers.get("content-type") ?? "";
  const payload = contentType.includes("application/json")
    ? await response.json()
    : null;

  if (!response.ok) {
    if (
      response.status === 401 &&
      !path.endsWith("/admin/login") &&
      !path.endsWith("/admin/logout")
    ) {
      window.dispatchEvent(new CustomEvent("chuya:unauthorized"));
    }
    throw new ApiError(
      response.status,
      payload?.error?.code ?? "REQUEST_FAILED",
      payload?.error?.message ?? `请求失败（HTTP ${response.status}）`,
      payload?.error?.details
    );
  }
  return payload as T;
}

export interface ApiEnvelope<T> {
  ok: true;
  data: T;
}

export async function adminLogin(
  username: string,
  password: string
): Promise<{ token: string; expiresIn: string; admin: { username: string; role: "admin" } }> {
  const response = await request<ApiEnvelope<{
    token: string;
    expiresIn: string;
    admin: { username: string; role: "admin" };
  }>>("/admin/login", {
    method: "POST",
    body: JSON.stringify({ username, password })
  });
  setAuthToken(response.data.token);
  return response.data;
}

export async function get<T>(path: string): Promise<T> {
  const response = await request<ApiEnvelope<T>>(path);
  return response.data;
}

export async function post<T>(path: string, body?: unknown): Promise<T> {
  const response = await request<ApiEnvelope<T>>(path, {
    method: "POST",
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return response.data;
}

export async function put<T>(path: string, body: unknown): Promise<T> {
  const response = await request<ApiEnvelope<T>>(path, {
    method: "PUT",
    body: JSON.stringify(body)
  });
  return response.data;
}

export async function patch<T>(path: string, body: unknown): Promise<T> {
  const response = await request<ApiEnvelope<T>>(path, {
    method: "PATCH",
    body: JSON.stringify(body)
  });
  return response.data;
}

export async function del<T>(path: string): Promise<T> {
  const response = await request<ApiEnvelope<T>>(path, { method: "DELETE" });
  return response.data;
}
