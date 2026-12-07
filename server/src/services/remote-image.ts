import http from "node:http";
import https from "node:https";
import net from "node:net";
import type { IncomingHttpHeaders } from "node:http";
import {
  resolveSafeRemoteTarget,
  type RemoteTargetPolicy,
  type SafeRemoteTarget
} from "../lib/url-policy";

const ALLOWED_IMAGE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp"
]);
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export interface RemoteImageOptions {
  policy: RemoteTargetPolicy;
  maxBytes: number;
  timeoutMs: number;
  maxRedirects?: number;
}

export interface RemoteImageResult {
  body: Buffer;
  contentType: string;
  finalUrl: string;
}

interface UpstreamResponse {
  statusCode: number;
  headers: IncomingHttpHeaders;
  body: Buffer;
}

function requestPinnedTarget(
  target: SafeRemoteTarget,
  timeoutMs: number,
  maxBytes: number
): Promise<UpstreamResponse> {
  return new Promise<UpstreamResponse>((resolve, reject) => {
    const transport = target.url.protocol === "https:" ? https : http;
    const hostname = target.url.hostname.replace(/^\[|\]$/g, "");
    const request = transport.request(
      {
        protocol: target.url.protocol,
        host: target.address,
        family: target.family,
        port: target.url.port ? Number(target.url.port) : target.url.protocol === "https:" ? 443 : 80,
        path: `${target.url.pathname}${target.url.search}`,
        method: "GET",
        headers: {
          Host: target.url.host,
          Accept: "image/png,image/jpeg,image/webp",
          "User-Agent": "ChuyaLauncherServer/1.0 AvatarProxy"
        },
        servername: net.isIP(hostname) ? undefined : hostname,
        timeout: timeoutMs
      },
      (response) => {
        const statusCode = response.statusCode ?? 0;
        if (REDIRECT_STATUSES.has(statusCode)) {
          response.resume();
          resolve({
            statusCode,
            headers: response.headers,
            body: Buffer.alloc(0)
          });
          return;
        }
        if (statusCode < 200 || statusCode >= 300) {
          response.resume();
          resolve({
            statusCode,
            headers: response.headers,
            body: Buffer.alloc(0)
          });
          return;
        }

        const declaredLength = Number(response.headers["content-length"] ?? "0");
        if (declaredLength > maxBytes) {
          response.destroy();
          reject(new Error("头像响应超过大小限制。"));
          return;
        }

        const chunks: Buffer[] = [];
        let totalBytes = 0;
        let settled = false;
        const fail = (error: Error): void => {
          if (settled) {
            return;
          }
          settled = true;
          response.destroy();
          reject(error);
        };
        response.on("data", (chunk: Buffer) => {
          totalBytes += chunk.length;
          if (totalBytes > maxBytes) {
            fail(new Error("头像响应超过大小限制。"));
            return;
          }
          chunks.push(Buffer.from(chunk));
        });
        response.once("error", fail);
        response.once("end", () => {
          if (settled) {
            return;
          }
          settled = true;
          resolve({
            statusCode,
            headers: response.headers,
            body: Buffer.concat(chunks)
          });
        });
      }
    );

    request.once("timeout", () => {
      request.destroy(new Error("头像请求超时。"));
    });
    request.once("error", reject);
    request.end();
  });
}

export async function fetchRemoteImage(
  rawUrl: string,
  options: RemoteImageOptions
): Promise<RemoteImageResult> {
  const maxRedirects = Math.min(5, Math.max(0, options.maxRedirects ?? 3));
  let currentUrl = rawUrl;

  for (let redirectCount = 0; redirectCount <= maxRedirects; redirectCount += 1) {
    const target = await resolveSafeRemoteTarget(
      currentUrl,
      options.policy,
      "头像地址"
    );
    const response = await requestPinnedTarget(
      target,
      options.timeoutMs,
      options.maxBytes
    );

    if (REDIRECT_STATUSES.has(response.statusCode)) {
      const location = response.headers.location;
      if (!location) {
        throw new Error("头像上游返回了缺少 Location 的重定向。");
      }
      currentUrl = new URL(location, target.url).toString();
      continue;
    }
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw new Error(`头像上游返回 HTTP ${response.statusCode}。`);
    }

    const contentType = (response.headers["content-type"] ?? "")
      .split(";", 1)[0]!
      .trim()
      .toLowerCase();
    if (!ALLOWED_IMAGE_TYPES.has(contentType)) {
      throw new Error("头像上游返回了不支持的 MIME 类型。");
    }
    if (response.body.length === 0) {
      throw new Error("头像上游返回了空响应。");
    }
    return {
      body: response.body,
      contentType,
      finalUrl: target.url.toString()
    };
  }

  throw new Error("头像重定向次数过多。");
}
