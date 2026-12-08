import type { AdminSession } from "@prisma/client";
import { prisma } from "../db";
import { hashToken } from "../lib/crypto";

function hashAdminJti(jti: string): string {
  return hashToken(`admin-jti:${jti}`);
}

export async function createAdminSessionRecord(input: {
  jti: string;
  username: string;
  expiresAt: Date;
  ipHash: string | null;
}): Promise<AdminSession> {
  await prisma.adminSession.deleteMany({
    where: {
      expiresAt: { lt: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) }
    }
  });
  return prisma.adminSession.create({
    data: {
      jtiHash: hashAdminJti(input.jti),
      username: input.username,
      expiresAt: input.expiresAt,
      ipHash: input.ipHash
    }
  });
}

export async function findActiveAdminSession(
  jti: string,
  username: string
): Promise<AdminSession | null> {
  const session = await prisma.adminSession.findUnique({
    where: { jtiHash: hashAdminJti(jti) }
  });
  if (
    !session ||
    session.username !== username ||
    session.revokedAt ||
    session.expiresAt.getTime() <= Date.now()
  ) {
    return null;
  }
  return session;
}

export async function revokeAdminSession(jti: string): Promise<boolean> {
  const result = await prisma.adminSession.updateMany({
    where: {
      jtiHash: hashAdminJti(jti),
      revokedAt: null
    },
    data: { revokedAt: new Date() }
  });
  return result.count > 0;
}
