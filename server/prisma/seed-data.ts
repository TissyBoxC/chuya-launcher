import type { PrismaClient } from "@prisma/client";
import { CHUYA_PRODUCTION_CONFIG } from "../src/lib/default-config";

/**
 * 初芽启动器的生产默认配置。
 *
 * 这里刻意使用显式常量而不是依赖 Prisma schema 的默认值：生产部署会先
 * `prisma migrate deploy`，再执行 seed；只有把当前地址写进 update，才能
 * 覆盖旧数据库中遗留的 skin.example.com / 127.0.0.1 占位值。
 */
export { CHUYA_PRODUCTION_CONFIG };

export async function seedLauncherConfig(prisma: PrismaClient) {
  return prisma.launcherConfig.upsert({
    where: { id: "default" },
    create: {
      id: "default",
      ...CHUYA_PRODUCTION_CONFIG
    },
    update: {
      ...CHUYA_PRODUCTION_CONFIG
    }
  });
}
