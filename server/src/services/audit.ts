import { prisma } from "../db";

export async function writeAudit(input: {
  actor: string;
  action: string;
  target?: string | null;
  detail?: unknown;
  ipHash?: string | null;
}): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        actor: input.actor.slice(0, 160),
        action: input.action.slice(0, 120),
        target: input.target?.slice(0, 160) ?? null,
        detail:
          input.detail === undefined
            ? null
            : JSON.stringify(input.detail).slice(0, 10_000),
        ipHash: input.ipHash ?? null
      }
    });
  } catch {
    // Auditing must never break an already-successful user operation.
  }
}
