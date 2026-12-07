import "dotenv/config";
import { mkdir, stat } from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

const databaseUrl = process.env.DATABASE_URL ?? "";
if (!databaseUrl.startsWith("file:")) {
  console.error("拒绝执行：db:backup 当前只支持 SQLite file: 数据库。");
  process.exit(1);
}

const prisma = new PrismaClient();

try {
  const directory = path.resolve(process.cwd(), "backups");
  await mkdir(directory, { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const target = path.join(directory, `chuya-backup-${timestamp}.db`);
  const escapedTarget = target.replace(/'/g, "''");
  await prisma.$executeRawUnsafe(`VACUUM INTO '${escapedTarget}'`);
  const info = await stat(target);
  console.log(
    JSON.stringify(
      {
        ok: true,
        databaseUrl,
        backup: target,
        bytes: info.size,
        createdAt: new Date().toISOString()
      },
      null,
      2
    )
  );
} catch (error) {
  console.error("数据库备份失败：", error);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
