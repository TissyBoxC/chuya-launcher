import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fetchRemoteImage } from "../src/services/remote-image";

let server: http.Server;
let baseUrl: string;

const policy = {
  isProduction: false,
  allowPrivateNetwork: true
};

beforeAll(async () => {
  server = http.createServer((request, response) => {
    if (request.url === "/avatar.png") {
      const body = Buffer.from("89504e470d0a1a0a", "hex");
      response.writeHead(200, {
        "content-type": "image/png",
        "content-length": String(body.length)
      });
      response.end(body);
      return;
    }
    if (request.url === "/redirect.png") {
      response.writeHead(302, { location: "/avatar.png" });
      response.end();
      return;
    }
    if (request.url === "/redirect-file") {
      response.writeHead(302, { location: "file:///etc/passwd" });
      response.end();
      return;
    }
    if (request.url === "/large.png") {
      response.writeHead(200, { "content-type": "image/png" });
      response.write(Buffer.alloc(2048, 0x89));
      response.write(Buffer.alloc(2048, 0x50));
      response.end();
      return;
    }
    if (request.url === "/not-image") {
      response.writeHead(200, { "content-type": "text/plain" });
      response.end("secret");
      return;
    }
    response.writeHead(404);
    response.end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve()))
  );
});

describe("安全头像上游客户端", () => {
  it("读取受支持图片并手动跟随同源重定向", async () => {
    const image = await fetchRemoteImage(`${baseUrl}/redirect.png`, {
      policy,
      maxBytes: 1024 * 1024,
      timeoutMs: 3_000
    });
    expect(image.contentType).toBe("image/png");
    expect(image.body.subarray(0, 4).toString("hex")).toBe("89504e47");
  });

  it("拒绝非图片 MIME", async () => {
    await expect(
      fetchRemoteImage(`${baseUrl}/not-image`, {
        policy,
        maxBytes: 1024 * 1024,
        timeoutMs: 3_000
      })
    ).rejects.toThrow(/MIME/);
  });

  it("在无 Content-Length 的 chunked 响应中流式限长", async () => {
    await expect(
      fetchRemoteImage(`${baseUrl}/large.png`, {
        policy,
        maxBytes: 1024,
        timeoutMs: 3_000
      })
    ).rejects.toThrow(/大小限制/);
  });

  it("拒绝重定向到非 HTTP(S) 协议", async () => {
    await expect(
      fetchRemoteImage(`${baseUrl}/redirect-file`, {
        policy,
        maxBytes: 1024 * 1024,
        timeoutMs: 3_000
      })
    ).rejects.toThrow(/HTTP/);
  });
});
