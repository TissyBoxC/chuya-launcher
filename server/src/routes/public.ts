import type { FastifyInstance } from "fastify";
import type { AppServices } from "../context";
import { prisma } from "../db";
import { env } from "../env";
import { fetchRemoteImage } from "../services/remote-image";
import {
  formatServerAddress,
  getLauncherConfig,
  publicBootstrap,
  resolveAvatarUrl
} from "../services/settings";

const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
const AVATAR_CACHE_MAX_BYTES = 64 * 1024 * 1024;
const AVATAR_CACHE_MAX_ENTRIES = 256;

export async function registerPublicRoutes(
  app: FastifyInstance,
  services: AppServices
): Promise<void> {
  app.get(
    "/healthz",
    { config: { rateLimit: { max: 120, timeWindow: "1 minute" } } },
    async () => ({
      ok: true,
      service: "chuya-launcher-server",
      time: new Date().toISOString()
    })
  );

  app.get(
    "/api/v1/health",
    { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const startedAt = Date.now();
      try {
        await prisma.$queryRaw`SELECT 1`;
        return {
          ok: true,
          service: "chuya-launcher-server",
          version: "1.0.0",
          database: "ok",
          latencyMs: Date.now() - startedAt,
          time: new Date().toISOString()
        };
      } catch (error) {
        request.log.error({ err: error }, "Database readiness check failed");
        return reply.code(503).send({
          ok: false,
          service: "chuya-launcher-server",
          version: "1.0.0",
          database: "error",
          time: new Date().toISOString()
        });
      }
    }
  );

  app.get(
    "/api/v1/public/bootstrap",
    { config: { rateLimit: { max: 120, timeWindow: "1 minute" } } },
    async () => {
      const config = await getLauncherConfig();
      const announcements = await prisma.announcement.findMany({
        where: { published: true },
        orderBy: [{ pinned: "desc" }, { sortOrder: "desc" }, { publishedAt: "desc" }],
        take: 6,
        select: {
          id: true,
          title: true,
          body: true,
          category: true,
          pinned: true,
          publishedAt: true,
          updatedAt: true
        }
      });
      return {
        ok: true,
        data: publicBootstrap(config, announcements)
      };
    }
  );

  app.get(
    "/api/v1/public/status",
    { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } },
    async () => {
      const config = await getLauncherConfig();
      const status = await services.serverStatus.getStatus(
        config.serverHost,
        config.serverPort
      );
      return {
        ok: true,
        data: {
          ...status,
          error: status.online ? null : "服务器暂时无法连接",
          address: formatServerAddress(config.serverHost, config.serverPort),
          maintenance: config.maintenanceMode
        }
      };
    }
  );

  app.get(
    "/api/v1/public/announcements",
    { config: { rateLimit: { max: 120, timeWindow: "1 minute" } } },
    async (request) => {
      const query = request.query as { limit?: string; page?: string };
      const requestedLimit = Number.parseInt(query.limit ?? "20", 10);
      const requestedPage = Number.parseInt(query.page ?? "1", 10);
      const limit = Math.min(
        50,
        Math.max(1, Number.isFinite(requestedLimit) ? requestedLimit : 20)
      );
      const page = Math.max(1, Number.isFinite(requestedPage) ? requestedPage : 1);
      const [items, total] = await Promise.all([
        prisma.announcement.findMany({
          where: { published: true },
          orderBy: [{ pinned: "desc" }, { sortOrder: "desc" }, { publishedAt: "desc" }],
          skip: (page - 1) * limit,
          take: limit
        }),
        prisma.announcement.count({ where: { published: true } })
      ]);

      return {
        ok: true,
        data: {
          items: items.map((item) => ({
            id: item.id,
            title: item.title,
            body: item.body,
            category: item.category,
            pinned: item.pinned,
            publishedAt: item.publishedAt.toISOString(),
            updatedAt: item.updatedAt.toISOString()
          })),
          pagination: {
            page,
            limit,
            total,
            pages: Math.max(1, Math.ceil(total / limit))
          }
        }
      };
    }
  );

  const avatarCache = new Map<
    string,
    { contentType: string; body: Buffer; expiresAt: number }
  >();
  let avatarCacheBytes = 0;

  const pruneAvatarCache = (): void => {
    while (
      avatarCache.size > AVATAR_CACHE_MAX_ENTRIES ||
      avatarCacheBytes > AVATAR_CACHE_MAX_BYTES
    ) {
      const oldestKey = avatarCache.keys().next().value as string | undefined;
      if (!oldestKey) {
        break;
      }
      const oldest = avatarCache.get(oldestKey);
      avatarCache.delete(oldestKey);
      avatarCacheBytes -= oldest?.body.length ?? 0;
    }
  };

  app.get(
    "/api/v1/public/avatar/:uuid",
    { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const config = await getLauncherConfig();
      const params = request.params as { uuid: string };
      const query = request.query as { username?: string };
      const username = (query.username ?? "player").slice(0, 64);
      const avatarUrl = resolveAvatarUrl(config.avatarUrlTemplate, {
        uuid: params.uuid,
        username
      });

      const cached = avatarCache.get(avatarUrl);
      if (cached && cached.expiresAt > Date.now()) {
        return reply
          .header("cache-control", "public, max-age=3600")
          .type(cached.contentType)
          .send(cached.body);
      }
      if (cached) {
        avatarCache.delete(avatarUrl);
        avatarCacheBytes -= cached.body.length;
      }

      try {
        const image = await fetchRemoteImage(avatarUrl, {
          policy: {
            isProduction: env.isProduction,
            allowPrivateNetwork: env.serviceAllowPrivateNetwork
          },
          maxBytes: AVATAR_MAX_BYTES,
          timeoutMs: 5_000,
          maxRedirects: 3
        });
        const previous = avatarCache.get(avatarUrl);
        if (previous) {
          avatarCacheBytes -= previous.body.length;
        }
        avatarCache.delete(avatarUrl);
        avatarCache.set(avatarUrl, {
          contentType: image.contentType,
          body: image.body,
          expiresAt: Date.now() + 60 * 60 * 1000
        });
        avatarCacheBytes += image.body.length;
        pruneAvatarCache();
        return reply
          .header("cache-control", "public, max-age=3600")
          .type(image.contentType)
          .send(image.body);
      } catch {
        return reply
          .code(404)
          .type("text/plain; charset=utf-8")
          .send("Avatar unavailable");
      }
    }
  );
}
