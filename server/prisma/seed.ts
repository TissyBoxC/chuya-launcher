import { PrismaClient } from "@prisma/client";
import { seedLauncherConfig } from "./seed-data";

const prisma = new PrismaClient();

async function main() {
  const config = await seedLauncherConfig(prisma);

  const announcementCount = await prisma.announcement.count();
  if (announcementCount === 0) {
    await prisma.announcement.createMany({
      data: [
        {
          title: "初芽 · 第一片根系展开",
          body:
            "欢迎来到初芽。这里是一座由机械、藤蔓与旧世界遗迹共同生长的科技冒险世界。\n\n" +
            "请使用皮肤站账号登录。首次进入前，建议在启动器设置中确认 Java 21 与内存分配。",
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
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        configId: config.id,
        announcementCount: await prisma.announcement.count(),
        database: process.env.DATABASE_URL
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
