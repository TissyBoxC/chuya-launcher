import http from "node:http";
import net from "node:net";

const httpPort = Number(process.env.MOCK_HTTP_PORT ?? 3197);
const statusPort = Number(process.env.MOCK_STATUS_PORT ?? 25566);

const metrics = {
  httpRequests: [],
  statusConnections: 0
};

function sendJson(response, status, body) {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

function readBody(request) {
  return new Promise((resolve) => {
    let raw = "";
    request.setEncoding("utf8");
    request.on("data", (chunk) => {
      raw += chunk;
    });
    request.on("end", () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
  });
}

function profile(id, name) {
  return { id, name };
}

const firstProfile = profile("0123456789abcdef0123456789abcdef", "AuditPlayer");
const secondProfile = profile("11111111111111111111111111111111", "AlternateRole");

const httpServer = http.createServer(async (request, response) => {
  const body = await readBody(request);
  const url = request.url ?? "/";
  metrics.httpRequests.push({
    method: request.method,
    url,
    at: new Date().toISOString()
  });

  if (url === "/health") {
    return sendJson(response, 200, { ok: true, ...metrics });
  }

  if (url === "/metrics") {
    return sendJson(response, 200, metrics);
  }

  if (url === "/api/yggdrasil/authserver/authenticate") {
    if (body.password === "bad-password") {
      return sendJson(response, 403, {
        error: "ForbiddenOperationException",
        errorMessage: "Invalid credentials. Invalid username or password."
      });
    }
    if (body.password === "unverified-email") {
      return sendJson(response, 403, {
        error: "ForbiddenOperationException",
        errorMessage: "You need to verify your email address before login."
      });
    }
    if (body.username === "NoProfile") {
      return sendJson(response, 200, {
        accessToken: "audit-access-no-profile",
        clientToken: body.clientToken,
        availableProfiles: []
      });
    }
    if (body.username === "multi@example.com") {
      return sendJson(response, 200, {
        accessToken: "audit-access-multi",
        clientToken: body.clientToken,
        availableProfiles: [firstProfile, secondProfile]
      });
    }
    if (body.username === "ChunkedOverflow") {
      response.writeHead(200, { "content-type": "application/json" });
      response.write('{"accessToken":"');
      const chunk = "x".repeat(64 * 1024);
      for (let index = 0; index < 80; index += 1) {
        response.write(chunk);
      }
      response.end('"}');
      return;
    }
    return sendJson(response, 200, {
      accessToken: "audit-access-initial",
      clientToken: body.clientToken,
      selectedProfile: firstProfile,
      availableProfiles: [firstProfile],
      user: { id: firstProfile.id, username: firstProfile.name }
    });
  }

  if (url === "/api/yggdrasil/authserver/refresh") {
    return sendJson(response, 200, {
      accessToken: "audit-access-refreshed",
      clientToken: body.clientToken,
      selectedProfile: firstProfile,
      availableProfiles: [firstProfile]
    });
  }

  if (
    url === "/api/yggdrasil/authserver/invalidate" ||
    url === "/api/yggdrasil/authserver/validate"
  ) {
    response.writeHead(204);
    return response.end();
  }

  if (url?.startsWith("/image/")) {
    response.writeHead(200, { "content-type": "image/png" });
    return response.end(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  }

  if (url?.startsWith("/not-image")) {
    response.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
    return response.end("not an image");
  }

  if (url?.startsWith("/redirect/")) {
    response.writeHead(302, { location: "/internal-secret" });
    return response.end();
  }

  if (url === "/internal-secret") {
    response.writeHead(200, { "content-type": "image/png" });
    return response.end("INTERNAL_SECRET_FROM_LOCALHOST");
  }

  return sendJson(response, 404, { error: "NotFound", url });
});

function encodeVarInt(value) {
  const bytes = [];
  let remaining = value;
  do {
    let byte = remaining & 0x7f;
    remaining >>>= 7;
    if (remaining !== 0) {
      byte |= 0x80;
    }
    bytes.push(byte);
  } while (remaining !== 0);
  return Buffer.from(bytes);
}

function encodeString(value) {
  const bytes = Buffer.from(value, "utf8");
  return Buffer.concat([encodeVarInt(bytes.length), bytes]);
}

const statusServer = net.createServer((socket) => {
  metrics.statusConnections += 1;
  socket.once("data", () => {
    const status = JSON.stringify({
      version: { name: "NeoForge 21.1.268", protocol: 767 },
      players: { online: 12, max: 60 },
      description: { text: "初芽 · 集成测试" },
      favicon: "data:image/png;base64,AA=="
    });
    const body = Buffer.concat([Buffer.from([0x00]), encodeString(status)]);
    socket.write(Buffer.concat([encodeVarInt(body.length), body]));
  });
  socket.on("error", () => undefined);
});

await new Promise((resolve) =>
  httpServer.listen(httpPort, "127.0.0.1", resolve)
);
await new Promise((resolve) =>
  statusServer.listen(statusPort, "127.0.0.1", resolve)
);

console.log(
  JSON.stringify({
    ok: true,
    http: `http://127.0.0.1:${httpPort}`,
    status: `127.0.0.1:${statusPort}`
  })
);

function shutdown() {
  httpServer.close();
  statusServer.close();
  process.exit(0);
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
