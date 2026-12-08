import crypto from "node:crypto";
import { PrismaClient } from "@prisma/client";

const databaseUrl = process.env.DATABASE_URL ?? "";
if (
  process.env.ALLOW_DEMO_SEED !== "1" ||
  !databaseUrl.startsWith("file:") ||
  !databaseUrl.includes("demo")
) {
  console.error(
    "拒绝执行：演示数据只能写入文件名包含 demo 的 SQLite，并显式设置 ALLOW_DEMO_SEED=1。"
  );
  process.exit(1);
}

const prisma = new PrismaClient();
const now = Date.now();
const day = 24 * 60 * 60 * 1000;
const names = [
  "Aster",
  "苔原信使",
  "Nox",
  "Mori",
  "Seedling_07",
  "Kite",
  "北辰",
  "Clay"
];

async function main() {
  await prisma.auditLog.deleteMany();
  await prisma.launcherSession.deleteMany();
  await prisma.user.deleteMany();
  await prisma.announcement.deleteMany();
  await prisma.launcherConfig.deleteMany();

  await prisma.launcherConfig.create({
    data: {
      id: "default",
      serverName: "初芽",
      serverTagline: "在机械与藤蔓之间，重写世界的生长法则",
      serverHost: "127.0.0.1",
      serverPort: 25599,
      serverDescription: "初芽 · 科技冒险整合包服务器",
      defaultVersion: "Clark",
      gameVersion: "1.21.1",
      loaderVersion: "NeoForge 21.1.268"
    }
  });

  const users = [];
  for (let index = 0; index < names.length; index += 1) {
    const username = names[index]!;
    const uuid = crypto
      .createHash("md5")
      .update(`chuya-demo-${username}`)
      .digest("hex");
    const user = await prisma.user.create({
      data: {
        yggdrasilUuid: uuid,
        username,
        displayName: username,
        lastLoginAt: new Date(now - index * 2.7 * 60 * 60 * 1000),
        loginCount: 18 - index,
        banned: index === 6,
        bannedReason: index === 6 ? "演示数据：违规使用自动化脚本" : null,
        bannedAt: index === 6 ? new Date(now - 2 * day) : null
      }
    });
    users.push(user);
  }

  let sessionIndex = 0;
  for (let dayOffset = 6; dayOffset >= 0; dayOffset -= 1) {
    const sessionCount = [2, 3, 2, 5, 4, 6, 4][6 - dayOffset] ?? 3;
    for (let index = 0; index < sessionCount; index += 1) {
      const user = users[(sessionIndex + index) % users.length]!;
      const createdAt = new Date(
        now - dayOffset * day - (index + 1) * 45 * 60 * 1000
      );
      await prisma.launcherSession.create({
        data: {
          userId: user.id,
          tokenHash: crypto.randomBytes(32).toString("hex"),
          yggAccessTokenEnc: "demo.encrypted.token",
          yggClientTokenEnc: "demo.encrypted.client",
          clientTokenHash: crypto.randomBytes(32).toString("hex"),
          expiresAt:
            dayOffset === 0 || (dayOffset === 1 && index === 0)
              ? new Date(now + 3 * day)
              : new Date(createdAt.getTime() + 2 * 60 * 60 * 1000),
          lastUsedAt: createdAt,
          userAgent: "ChuyaLauncher/1.0.0 demo",
          launcherVersion: "1.0.0",
          createdAt
        }
      });
      sessionIndex += 1;
    }
  }

  await prisma.announcement.createMany({
    data: [
      {
        title: "初芽 · 第一片根系展开",
        body:
          "欢迎来到初芽。这里是一座由机械、藤蔓与旧世界遗迹共同生长的科技冒险世界。\n\n请使用皮肤站账号登录。首次进入前，建议在启动器设置中确认 Java 21 与内存分配。",
        category: "世界",
        pinned: true,
        sortOrder: 100
      },
      {
        title: "启动器外置登录已启用",
        body:
          "初芽不提供离线登录。若还没有账号，请在登录页选择“注册通行证”，完成邮箱验证后返回登录。",
        category: "重要",
        pinned: true,
        sortOrder: 90
      },
      {
        title: "整合包 1.21.1 / NeoForge 21.1.268",
        body:
          "当前推荐客户端版本为 Clark。启动器会列出 .minecraft 中已安装的版本，默认直接连接初芽服务器。",
        category: "版本",
        sortOrder: 10
      }
    ]
  });

  const audits = [
    ["admin:admin", "config.update", null, JSON.stringify(["serverName", "serverPort"])],
    ["admin:admin", "announcement.create", null, JSON.stringify({ title: "初芽 · 第一片根系展开" })],
    ["admin:admin", "user.ban", "北辰", JSON.stringify({ reason: "违规使用自动化脚本" })],
    ["player:Aster", "player.login", users[0]?.yggdrasilUuid ?? null, null],
    ["player:Mori", "player.login", users[3]?.yggdrasilUuid ?? null, null]
  ] as const;
  for (let index = 0; index < audits.length; index += 1) {
    const [actor, action, target, detail] = audits[index]!;
    await prisma.auditLog.create({
      data: {
        actor,
        action,
        target,
        detail,
        ipHash: crypto.randomBytes(16).toString("hex"),
        createdAt: new Date(now - index * 22 * 60 * 1000)
      }
    });
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        users: await prisma.user.count(),
        sessions: await prisma.launcherSession.count(),
        announcements: await prisma.announcement.count(),
        databaseUrl
      },
      null,
      2
    )
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
