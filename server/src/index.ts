import { buildApp } from "./app";
import { prisma } from "./db";
import { env } from "./env";

async function main(): Promise<void> {
  const app = await buildApp();

  const close = async (signal: string): Promise<void> => {
    app.log.info({ signal }, "Shutting down");
    await app.close();
    await prisma.$disconnect();
    process.exit(0);
  };

  process.once("SIGINT", () => void close("SIGINT"));
  process.once("SIGTERM", () => void close("SIGTERM"));

  try {
    await app.listen({
      host: env.host,
      port: env.port
    });
    app.log.info(
      {
        admin: `${env.publicBaseUrl.replace(/\/$/, "")}/admin/`,
        environment: env.nodeEnv
      },
      "初芽后端已启动"
    );
  } catch (error) {
    app.log.error(error, "启动失败");
    await prisma.$disconnect();
    process.exit(1);
  }
}

void main();
