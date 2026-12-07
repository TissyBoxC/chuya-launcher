import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { LauncherSession, Prisma } from "@prisma/client";
import type { AppServices } from "../context";
import { env } from "../env";
import { prisma } from "../db";
import {
  hashIp,
  timingSafeStringEqual
} from "../lib/crypto";
import { ApiError, notFound, unauthorized } from "../lib/errors";
import {
  adminLoginSchema,
  announcementSchema,
  announcementUpdateSchema,
  banUserSchema,
  configPatchSchema,
  paginationSchema,
  sessionQuerySchema,
  userQuerySchema
} from "../lib/validation";
import { writeAudit } from "../services/audit";
import {
  createAdminSessionRecord,
  findActiveAdminSession,
  revokeAdminSession
} from "../services/admin-sessions";
import { readSessionSecrets } from "../services/sessions";
import {
  assertLauncherConfigUrlSecurity,
  ensureLauncherConfig,
  formatServerAddress,
  getLauncherConfig
} from "../services/settings";

interface AuditView {
  id: string;
  actor: string;
  action: string;
  target: string | null;
  detail: string | null;
  ipHash: string | null;
  createdAt: string;
}

function toAuditView(row: {
  id: string;
  actor: string;
  action: string;
  target: string | null;
  detail: string | null;
  ipHash: string | null;
  createdAt: Date;
}): AuditView {
  return {
    id: row.id,
    actor: row.actor,
    action: row.action,
    target: row.target,
    detail: row.detail,
    ipHash: row.ipHash,
    createdAt: row.createdAt.toISOString()
  };
}

function adminAvatarPath(uuid: string, username: string): string {
  return `/api/v1/public/avatar/${encodeURIComponent(uuid)}?username=${encodeURIComponent(
    username
  )}`;
}

type SessionStatus = "active" | "expired" | "revoked";

function sessionStatus(
  session: Pick<LauncherSession, "revokedAt" | "expiresAt">,
  now = new Date()
): SessionStatus {
  if (session.revokedAt) {
    return "revoked";
  }
  return session.expiresAt.getTime() <= now.getTime() ? "expired" : "active";
}

async function invalidateExternalSession(
  services: AppServices,
  session: Pick<
    LauncherSession,
    "authMethod" | "yggAccessTokenEnc" | "yggClientTokenEnc"
  >
): Promise<boolean> {
  if (session.authMethod === "oauth") {
    return false;
  }
  if (!session.yggAccessTokenEnc || !session.yggClientTokenEnc) {
    return false;
  }
  try {
    const config = await getLauncherConfig();
    const secret = await readSessionSecrets(session);
    await services.yggdrasil.invalidate(config.yggdrasilBaseUrl, secret);
    return true;
  } catch {
    return false;
  }
}

function adminPreHandler() {
  return async (request: FastifyRequest, _reply: FastifyReply): Promise<void> => {
    try {
      await request.jwtVerify();
    } catch {
      throw unauthorized("ADMIN_AUTH_REQUIRED", "管理员登录已过期，请重新登录。");
    }
    const jwtUser = request.user as unknown as {
      role?: string;
      username?: string;
      jti?: string;
    };
    if (jwtUser.role !== "admin" || !jwtUser.username || !jwtUser.jti) {
      throw unauthorized("ADMIN_AUTH_REQUIRED", "需要管理员权限。");
    }
    const activeSession = await findActiveAdminSession(
      jwtUser.jti,
      jwtUser.username
    );
    if (!activeSession) {
      throw unauthorized(
        "ADMIN_SESSION_REVOKED",
        "管理员登录已注销或失效，请重新登录。"
      );
    }
    request.admin = {
      username: jwtUser.username,
      role: "admin",
      jti: jwtUser.jti
    };
  };
}

async function verifyAdminCredentials(username: string, password: string): Promise<boolean> {
  const usernameMatches = timingSafeStringEqual(
    username.normalize("NFKC"),
    env.adminUsername.normalize("NFKC")
  );
  let passwordMatches = false;
  if (env.adminPasswordHash) {
    passwordMatches = await bcrypt.compare(password, env.adminPasswordHash).catch(() => false);
  } else {
    passwordMatches = timingSafeStringEqual(password, env.adminPassword);
  }
  return usernameMatches && passwordMatches;
}

function startOfUtcDay(date = new Date()): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function dateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function buildSevenDaySeries(
  sessions: Array<{ createdAt: Date }>,
  users: Array<{ createdAt: Date }>
): Array<{ date: string; label: string; logins: number; newUsers: number }> {
  const result: Array<{ date: string; label: string; logins: number; newUsers: number }> = [];
  const now = new Date();
  for (let offset = 6; offset >= 0; offset -= 1) {
    const day = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - offset)
    );
    const key = dateKey(day);
    result.push({
      date: key,
      label: `${day.getUTCMonth() + 1}/${day.getUTCDate()}`,
      logins: sessions.filter((session) => dateKey(session.createdAt) === key).length,
      newUsers: users.filter((user) => dateKey(user.createdAt) === key).length
    });
  }
  return result;
}

export async function registerAdminRoutes(
  app: FastifyInstance,
  services: AppServices
): Promise<void> {
  await app.register(
    async (admin) => {
      admin.post(
        "/login",
        {
          config: {
            rateLimit: {
              max: 8,
              timeWindow: "1 minute"
            }
          }
        },
        async (request, reply) => {
          const body = adminLoginSchema.parse(request.body ?? {});
          const valid = await verifyAdminCredentials(body.username, body.password);
          const ipHash = hashIp(request.ip);
          if (!valid) {
            void writeAudit({
              actor: "anonymous",
              action: "admin.login.failed",
              target: body.username.slice(0, 80),
              ipHash
            });
            throw unauthorized("ADMIN_INVALID_CREDENTIALS", "管理员账号或密码错误。");
          }

          const jti = crypto.randomUUID();
          const token = await reply.jwtSign(
            {
              sub: "admin",
              username: env.adminUsername,
              role: "admin" as const,
              jti
            },
            {
              expiresIn: env.adminJwtExpiresIn
            }
          );
          const decoded = app.jwt.decode<{ exp?: number }>(token);
          if (!decoded?.exp) {
            throw new ApiError(
              500,
              "ADMIN_TOKEN_CREATION_FAILED",
              "管理员登录令牌创建失败。"
            );
          }
          await createAdminSessionRecord({
            jti,
            username: env.adminUsername,
            expiresAt: new Date(decoded.exp * 1000),
            ipHash
          });

          void writeAudit({
            actor: `admin:${env.adminUsername}`,
            action: "admin.login",
            ipHash
          });

          return {
            ok: true,
            data: {
              token,
              expiresIn: env.adminJwtExpiresIn,
              admin: {
                username: env.adminUsername,
                role: "admin"
              }
            }
          };
        }
      );
    },
    { prefix: "/api/v1/admin" }
  );

  await app.register(
    async (admin) => {
      admin.addHook("preHandler", adminPreHandler());

      admin.get("/session", async (request) => ({
        ok: true,
        data: {
          admin: request.admin
        }
      }));

      admin.post("/logout", async (request) => {
        const jti = request.admin?.jti;
        if (!jti) {
          throw unauthorized("ADMIN_AUTH_REQUIRED", "需要管理员权限。");
        }
        const revoked = await revokeAdminSession(jti);
        await writeAudit({
          actor: `admin:${request.admin?.username ?? "unknown"}`,
          action: "admin.logout",
          detail: { revoked },
          ipHash: hashIp(request.ip)
        });
        return {
          ok: true,
          data: { loggedOut: true, revoked }
        };
      });

      admin.get("/overview", async () => {
        const config = await getLauncherConfig();
        const today = startOfUtcDay();
        const sevenDaysAgo = new Date(today.getTime() - 6 * 24 * 60 * 60 * 1000);

        const [
          userCount,
          bannedCount,
          activeSessions,
          todayLogins,
          announcementCount,
          recentUsers,
          recentAudit,
          chartSessions,
          chartUsers,
          serverStatus
        ] = await Promise.all([
          prisma.user.count(),
          prisma.user.count({ where: { banned: true } }),
          prisma.launcherSession.count({
            where: {
              revokedAt: null,
              expiresAt: { gt: new Date() },
              user: { banned: false }
            }
          }),
          prisma.user.count({ where: { lastLoginAt: { gte: today } } }),
          prisma.announcement.count(),
          prisma.user.findMany({
            orderBy: { lastLoginAt: "desc" },
            take: 6,
            select: {
              id: true,
              username: true,
              yggdrasilUuid: true,
              banned: true,
              lastLoginAt: true,
              loginCount: true
            }
          }),
          prisma.auditLog.findMany({
            orderBy: { createdAt: "desc" },
            take: 8
          }),
          prisma.launcherSession.findMany({
            where: { createdAt: { gte: sevenDaysAgo } },
            select: { createdAt: true }
          }),
          prisma.user.findMany({
            where: { createdAt: { gte: sevenDaysAgo } },
            select: { createdAt: true }
          }),
          services.serverStatus.getStatus(config.serverHost, config.serverPort)
        ]);

        return {
          ok: true,
          data: {
            stats: {
              users: userCount,
              banned: bannedCount,
              activeSessions,
              todayLogins,
              announcements: announcementCount
            },
            server: {
              ...serverStatus,
              address: formatServerAddress(config.serverHost, config.serverPort),
              maintenance: config.maintenanceMode
            },
            chart: buildSevenDaySeries(chartSessions, chartUsers),
            recentUsers: recentUsers.map((user) => ({
              id: user.id,
              username: user.username,
              uuid: user.yggdrasilUuid,
              banned: user.banned,
              lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
              loginCount: user.loginCount,
              avatarUrl: adminAvatarPath(user.yggdrasilUuid, user.username)
            })),
            recentAudit: recentAudit.map(toAuditView),
            config: {
              serverName: config.serverName,
              gameVersion: config.gameVersion,
              loaderVersion: config.loaderVersion,
              maintenanceMode: config.maintenanceMode,
              updatedAt: config.updatedAt.toISOString()
            }
          }
        };
      });

      admin.get("/config", async () => {
        const config = await ensureLauncherConfig();
        return { ok: true, data: config };
      });

      admin.put("/config", async (request) => {
        const patch = configPatchSchema.parse(request.body ?? {});
        const current = await getLauncherConfig();
        const merged = { ...current, ...patch };

        if (merged.minMemoryMb > merged.maxMemoryMb) {
          throw new ApiError(
            400,
            "INVALID_MEMORY_RANGE",
            "最小内存不能大于最大内存。"
          );
        }
        if (
          merged.defaultMemoryMb < merged.minMemoryMb ||
          merged.defaultMemoryMb > merged.maxMemoryMb
        ) {
          throw new ApiError(
            400,
            "INVALID_DEFAULT_MEMORY",
            "默认内存必须位于最小内存和最大内存之间。"
          );
        }
        if (merged.serverPort < 1 || merged.serverPort > 65_535) {
          throw new ApiError(400, "INVALID_PORT", "服务器端口必须在 1-65535 之间。");
        }
        try {
          assertLauncherConfigUrlSecurity(merged);
        } catch (error) {
          throw new ApiError(
            400,
            "INSECURE_SERVICE_URL",
            error instanceof Error ? error.message : "服务地址不符合生产安全要求。"
          );
        }

        const config = await prisma.launcherConfig.update({
          where: { id: "default" },
          data: patch as Prisma.LauncherConfigUpdateInput
        });
        if (services.serverStatus.invalidate) {
          services.serverStatus.invalidate();
        }

        await writeAudit({
          actor: `admin:${request.admin?.username ?? "unknown"}`,
          action: "config.update",
          detail: Object.keys(patch),
          ipHash: hashIp(request.ip)
        });
        return { ok: true, data: config };
      });

      admin.get("/announcements", async (request) => {
        const query = paginationSchema.parse(request.query ?? {});
        const [items, total] = await Promise.all([
          prisma.announcement.findMany({
            orderBy: [{ pinned: "desc" }, { sortOrder: "desc" }, { publishedAt: "desc" }],
            skip: (query.page - 1) * query.pageSize,
            take: query.pageSize
          }),
          prisma.announcement.count()
        ]);
        return {
          ok: true,
          data: {
            items,
            pagination: {
              page: query.page,
              pageSize: query.pageSize,
              total,
              pages: Math.max(1, Math.ceil(total / query.pageSize))
            }
          }
        };
      });

      admin.post("/announcements", async (request, reply) => {
        const body = announcementSchema.parse(request.body ?? {});
        const item = await prisma.announcement.create({
          data: {
            title: body.title,
            body: body.body,
            category: body.category,
            pinned: body.pinned,
            published: body.published,
            sortOrder: body.sortOrder,
            publishedAt: body.publishedAt ?? new Date()
          }
        });
        await writeAudit({
          actor: `admin:${request.admin?.username ?? "unknown"}`,
          action: "announcement.create",
          target: item.id,
          detail: { title: item.title },
          ipHash: hashIp(request.ip)
        });
        return reply.code(201).send({ ok: true, data: item });
      });

      admin.put("/announcements/:id", async (request) => {
        const params = request.params as { id: string };
        const existing = await prisma.announcement.findUnique({ where: { id: params.id } });
        if (!existing) {
          throw notFound("ANNOUNCEMENT_NOT_FOUND", "公告不存在。");
        }
        const body = announcementUpdateSchema.parse(request.body ?? {});
        const item = await prisma.announcement.update({
          where: { id: params.id },
          data: body
        });
        await writeAudit({
          actor: `admin:${request.admin?.username ?? "unknown"}`,
          action: "announcement.update",
          target: item.id,
          detail: Object.keys(body),
          ipHash: hashIp(request.ip)
        });
        return { ok: true, data: item };
      });

      admin.delete("/announcements/:id", async (request) => {
        const params = request.params as { id: string };
        const existing = await prisma.announcement.findUnique({ where: { id: params.id } });
        if (!existing) {
          throw notFound("ANNOUNCEMENT_NOT_FOUND", "公告不存在。");
        }
        await prisma.announcement.delete({ where: { id: params.id } });
        await writeAudit({
          actor: `admin:${request.admin?.username ?? "unknown"}`,
          action: "announcement.delete",
          target: params.id,
          detail: { title: existing.title },
          ipHash: hashIp(request.ip)
        });
        return { ok: true, data: { deleted: true } };
      });

      admin.get("/users", async (request) => {
        const query = userQuerySchema.parse(request.query ?? {});
        const where: Prisma.UserWhereInput = {};
        if (query.query) {
          where.OR = [
            { username: { contains: query.query } },
            { yggdrasilUuid: { contains: query.query } }
          ];
        }
        if (query.banned !== "all") {
          where.banned = query.banned === "true";
        }
        const [items, total] = await Promise.all([
          prisma.user.findMany({
            where,
            orderBy: [{ lastLoginAt: "desc" }, { createdAt: "desc" }],
            skip: (query.page - 1) * query.pageSize,
            take: query.pageSize,
            include: {
              _count: {
                select: {
                  sessions: {
                    where: {
                      revokedAt: null,
                      expiresAt: { gt: new Date() }
                    }
                  }
                }
              }
            }
          }),
          prisma.user.count({ where })
        ]);
        return {
          ok: true,
          data: {
            items: items.map((user) => ({
              id: user.id,
              username: user.username,
              uuid: user.yggdrasilUuid,
              displayName: user.displayName,
              avatarUrl: adminAvatarPath(user.yggdrasilUuid, user.username),
              banned: user.banned,
              bannedReason: user.bannedReason,
              bannedAt: user.bannedAt?.toISOString() ?? null,
              lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
              loginCount: user.loginCount,
              activeSessions: user._count.sessions,
              createdAt: user.createdAt.toISOString()
            })),
            pagination: {
              page: query.page,
              pageSize: query.pageSize,
              total,
              pages: Math.max(1, Math.ceil(total / query.pageSize))
            }
          }
        };
      });

      admin.get("/sessions", async (request) => {
        const query = sessionQuerySchema.parse(request.query ?? {});
        const now = new Date();
        const where: Prisma.LauncherSessionWhereInput = {};

        if (query.status === "active") {
          where.revokedAt = null;
          where.expiresAt = { gt: now };
        } else if (query.status === "expired") {
          where.revokedAt = null;
          where.expiresAt = { lte: now };
        } else if (query.status === "revoked") {
          where.revokedAt = { not: null };
        }

        if (query.userId) {
          where.userId = query.userId;
        }
        if (query.query) {
          where.user = {
            OR: [
              { username: { contains: query.query } },
              { yggdrasilUuid: { contains: query.query } }
            ]
          };
        }

        const [items, total, activeCount] = await Promise.all([
          prisma.launcherSession.findMany({
            where,
            orderBy: [{ createdAt: "desc" }],
            skip: (query.page - 1) * query.pageSize,
            take: query.pageSize,
            select: {
              id: true,
              userId: true,
              createdAt: true,
              lastUsedAt: true,
              expiresAt: true,
              revokedAt: true,
              ipHash: true,
              userAgent: true,
              launcherVersion: true,
              user: {
                select: {
                  id: true,
                  username: true,
                  yggdrasilUuid: true
                }
              }
            }
          }),
          prisma.launcherSession.count({ where }),
          prisma.launcherSession.count({
            where: {
              revokedAt: null,
              expiresAt: { gt: now }
            }
          })
        ]);

        return {
          ok: true,
          data: {
            items: items.map((session) => ({
              id: session.id,
              userId: session.userId,
              user: {
                id: session.user.id,
                username: session.user.username,
                uuid: session.user.yggdrasilUuid,
                avatarUrl: adminAvatarPath(
                  session.user.yggdrasilUuid,
                  session.user.username
                )
              },
              status: sessionStatus(session, now),
              createdAt: session.createdAt.toISOString(),
              lastUsedAt: session.lastUsedAt?.toISOString() ?? null,
              expiresAt: session.expiresAt.toISOString(),
              revokedAt: session.revokedAt?.toISOString() ?? null,
              ipHash: session.ipHash,
              userAgent: session.userAgent,
              launcherVersion: session.launcherVersion
            })),
            summary: {
              active: activeCount
            },
            pagination: {
              page: query.page,
              pageSize: query.pageSize,
              total,
              pages: Math.max(1, Math.ceil(total / query.pageSize))
            }
          }
        };
      });

      admin.post("/sessions/:id/revoke", async (request) => {
        const params = request.params as { id: string };
        const session = await prisma.launcherSession.findUnique({
          where: { id: params.id },
          include: { user: true }
        });
        if (!session) {
          throw notFound("SESSION_NOT_FOUND", "启动器会话不存在。");
        }

        let externalInvalidated = false;
        let revokedAt = session.revokedAt;
        if (!revokedAt) {
          revokedAt = new Date();
          await prisma.launcherSession.update({
            where: { id: session.id },
            data: { revokedAt }
          });
          if (session.expiresAt.getTime() > Date.now()) {
            externalInvalidated = await invalidateExternalSession(services, session);
          }
        }

        await writeAudit({
          actor: `admin:${request.admin?.username ?? "unknown"}`,
          action: "session.revoke",
          target: session.user.yggdrasilUuid,
          detail: {
            sessionId: session.id,
            username: session.user.username,
            externalInvalidated,
            alreadyRevoked: Boolean(session.revokedAt)
          },
          ipHash: hashIp(request.ip)
        });

        return {
          ok: true,
          data: {
            id: session.id,
            revokedAt: revokedAt.toISOString(),
            externalInvalidated
          }
        };
      });

      admin.post("/users/:id/sessions/revoke", async (request) => {
        const params = request.params as { id: string };
        const user = await prisma.user.findUnique({ where: { id: params.id } });
        if (!user) {
          throw notFound("USER_NOT_FOUND", "玩家不存在。");
        }

        const now = new Date();
        const activeSessions = await prisma.launcherSession.findMany({
          where: {
            userId: user.id,
            revokedAt: null,
            expiresAt: { gt: now }
          }
        });
        const result = await prisma.launcherSession.updateMany({
          where: {
            userId: user.id,
            revokedAt: null
          },
          data: { revokedAt: now }
        });
        const invalidationResults = await Promise.allSettled(
          activeSessions.map((session) =>
            invalidateExternalSession(services, session)
          )
        );
        const externalInvalidated = invalidationResults.filter(
          (result) => result.status === "fulfilled" && result.value
        ).length;

        await writeAudit({
          actor: `admin:${request.admin?.username ?? "unknown"}`,
          action: "user.sessions.revoke",
          target: user.yggdrasilUuid,
          detail: {
            username: user.username,
            revoked: result.count,
            externalInvalidated
          },
          ipHash: hashIp(request.ip)
        });

        return {
          ok: true,
          data: {
            revoked: result.count,
            externalInvalidated
          }
        };
      });

      admin.patch("/users/:id/ban", async (request) => {
        const params = request.params as { id: string };
        const body = banUserSchema.parse(request.body ?? {});
        const existing = await prisma.user.findUnique({ where: { id: params.id } });
        if (!existing) {
          throw notFound("USER_NOT_FOUND", "玩家不存在。");
        }
        if (body.banned && !body.reason) {
          throw new ApiError(400, "BAN_REASON_REQUIRED", "封禁玩家时必须填写原因。");
        }

        const activeSessions = body.banned
          ? await prisma.launcherSession.findMany({
              where: {
                userId: params.id,
                revokedAt: null,
                expiresAt: { gt: new Date() }
              }
            })
          : [];

        const user = await prisma.$transaction(async (transaction) => {
          const updated = await transaction.user.update({
            where: { id: params.id },
            data: {
              banned: body.banned,
              bannedReason: body.banned ? body.reason : null,
              bannedAt: body.banned ? new Date() : null
            }
          });
          if (body.banned) {
            await transaction.launcherSession.updateMany({
              where: {
                userId: params.id,
                revokedAt: null
              },
              data: { revokedAt: new Date() }
            });
          }
          return updated;
        });

        const invalidationResults = await Promise.allSettled(
          activeSessions.map((session) =>
            invalidateExternalSession(services, session)
          )
        );
        const externalInvalidated = invalidationResults.filter(
          (result) => result.status === "fulfilled" && result.value
        ).length;

        await writeAudit({
          actor: `admin:${request.admin?.username ?? "unknown"}`,
          action: body.banned ? "user.ban" : "user.unban",
          target: user.yggdrasilUuid,
          detail: {
            username: user.username,
            reason: body.reason,
            externalInvalidated
          },
          ipHash: hashIp(request.ip)
        });

        return {
          ok: true,
          data: {
            id: user.id,
            username: user.username,
            banned: user.banned,
            bannedReason: user.bannedReason,
            bannedAt: user.bannedAt?.toISOString() ?? null
          }
        };
      });

      admin.get("/audit", async (request) => {
        const query = paginationSchema.parse(request.query ?? {});
        const [items, total] = await Promise.all([
          prisma.auditLog.findMany({
            orderBy: { createdAt: "desc" },
            skip: (query.page - 1) * query.pageSize,
            take: query.pageSize
          }),
          prisma.auditLog.count()
        ]);
        return {
          ok: true,
          data: {
            items: items.map(toAuditView),
            pagination: {
              page: query.page,
              pageSize: query.pageSize,
              total,
              pages: Math.max(1, Math.ceil(total / query.pageSize))
            }
          }
        };
      });
    },
    { prefix: "/api/v1/admin" }
  );
}
