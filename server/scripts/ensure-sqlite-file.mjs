import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const databaseUrl = process.env.DATABASE_URL || "file:./dev.db";

if (!databaseUrl.startsWith("file:")) {
  console.log("[db] 非 SQLite DATABASE_URL，跳过本地文件预创建。");
  process.exit(0);
}

const rawPath = decodeURIComponent(databaseUrl.slice("file:".length));
const resolved = path.isAbsolute(rawPath)
  ? rawPath
  : path.resolve(root, "prisma", rawPath);

fs.mkdirSync(path.dirname(resolved), { recursive: true });
if (!fs.existsSync(resolved)) {
  fs.writeFileSync(resolved, Buffer.alloc(0));
  console.log(`[db] 已预创建 SQLite 文件：${resolved}`);
} else {
  console.log(`[db] SQLite 文件已存在：${resolved}`);
}
