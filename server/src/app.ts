import fs from "node:fs";
import path from "node:path";
import Fastify, {
  type FastifyInstance,
  type FastifyServerOptions
} from "fastify";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import jwt from "@fastify/jwt";
import rateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import type { AppServices } from "./context";
import { env } from "./env";
import { ApiError, registerErrorHandling } from "./lib/errors";
import { registerAdminRoutes } from "./routes/admin";
import { registerAuthRoutes } from "./routes/auth";
import { registerPublicRoutes } from "./routes/public";
import { MinecraftStatusService } from "./services/server-status";
import {
  assertLauncherConfigUrlSecurity,
  ensureLauncherConfig
} from "./services/settings";
import { YggdrasilClient } from "./services/yggdrasil";
import { YggdrasilConnectClient } from "./services/yggdrasil-connect";

export interface BuildAppOptions {
  logger?: boolean;
  services?: Partial<AppServices>;
}

const logRedaction = {
  paths: [
    "req.headers.authorization",
    "req.headers.cookie",
    "res.headers['set-cookie']"
  ],
  censor: "[REDACTED]"
};

function defaultLogger(): FastifyServerOptions["logger"] {
  if (env.isTest) {
    return false;
  }
  if (env.isProduction) {
    return {
      level: env.logLevel,
      redact: logRedaction
    };
  }
  return {
    level: env.logLevel,
    redact: logRedaction,
    transport: {
      target: "pino-pretty",
      options: {
        colorize: true,
        translateTime: "SYS:yyyy-mm-dd HH:MM:ss",
        ignore: "pid,hostname"
      }
    }
  };
}

function allowedOrigin(origin: string | undefined): boolean {
  if (!origin) {
    return true;
  }
  if (env.corsOrigins.includes(origin)) {
    return true;
  }
  if (!env.isProduction) {
    return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  }
  return false;
}

export async function buildApp(options: BuildAppOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger === false ? false : defaultLogger(),
    trustProxy:
      typeof env.trustProxy === "number" ? String(env.trustProxy) : env.trustProxy,
    bodyLimit: 256 * 1024,
    requestTimeout: 30_000,
    keepAliveTimeout: 72_000
  });

  await app.register(helmet, {
    crossOriginEmbedderPolicy: false,
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        objectSrc: ["'none'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:", "https:", "http:"],
        fontSrc: ["'self'", "data:"],
        connectSrc: ["'self'"],
        workerSrc: ["'self'", "blob:"]
      }
    }
  });

  await app.register(cors, {
    credentials: false,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Launcher-Version"],
    maxAge: 600,
    origin: (origin, callback) => {
      callback(null, allowedOrigin(origin));
    }
  });

  await app.register(rateLimit, {
    global: false,
    max: 120,
    timeWindow: "1 minute",
    allowList: [],
    keyGenerator: (request) => request.ip,
    errorResponseBuilder: (_request, context) =>
      new ApiError(
        context.statusCode,
        context.ban ? "RATE_LIMIT_BANNED" : "RATE_LIMITED",
        context.ban
          ? "请求过于频繁，当前来源已被临时限制，请稍后再试。"
          : "请求过于频繁，请稍后再试。"
      )
  });

  await app.register(jwt, {
    secret: env.jwtSecret,
    sign: {
      algorithm: "HS256"
    },
    verify: {
      algorithms: ["HS256"]
    }
  });

  const initialConfig = await ensureLauncherConfig();
  assertLauncherConfigUrlSecurity(initialConfig);

  const services: AppServices = {
    yggdrasil: options.services?.yggdrasil ?? new YggdrasilClient(),
    yggdrasilConnect:
      options.services?.yggdrasilConnect ?? new YggdrasilConnectClient(),
    serverStatus: options.services?.serverStatus ?? new MinecraftStatusService()
  };

  registerErrorHandling(app);

  app.addHook("onSend", async (request, reply, payload) => {
    if (
      request.url.startsWith("/api/v1/auth") ||
      request.url.startsWith("/api/v1/admin")
    ) {
      reply.header("cache-control", "no-store");
      reply.header("pragma", "no-cache");
    }
    return payload;
  });

  app.get("/", async () => ({
    ok: true,
    service: "初芽启动器后端",
    version: "1.0.0",
    admin: "/admin/",
    health: "/healthz"
  }));

  await registerPublicRoutes(app, services);
  await registerAuthRoutes(app, services);
  await registerAdminRoutes(app, services);

  const adminDist = path.resolve(__dirname, "..", "public", "admin");
  if (fs.existsSync(path.join(adminDist, "index.html"))) {
    await app.register(fastifyStatic, {
      root: adminDist,
      prefix: "/admin/",
      decorateReply: false,
      maxAge: env.isProduction ? "1h" : 0,
      immutable: false
    });
    app.get("/admin", async (_request, reply) => reply.redirect("/admin/"));
  }

  return app;
}
