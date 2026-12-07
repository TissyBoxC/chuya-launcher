import crypto from "node:crypto";
import bcrypt from "bcryptjs";

const jwtSecret = crypto.randomBytes(48).toString("base64url");
const encryptionKey = crypto.randomBytes(48).toString("base64url");
const adminPassword = crypto.randomBytes(18).toString("base64url");
const adminPasswordHash = await bcrypt.hash(adminPassword, 12);

console.log("# 将以下内容写入生产环境 .env；ADMIN_PASSWORD 仅用于首次登录，可随后删除。");
console.log(`JWT_SECRET=${jwtSecret}`);
console.log(`TOKEN_ENCRYPTION_KEY=${encryptionKey}`);
console.log(`ADMIN_PASSWORD=${adminPassword}`);
console.log(`ADMIN_PASSWORD_HASH=${adminPasswordHash}`);
console.log("# 修改 JWT_SECRET 或 TOKEN_ENCRYPTION_KEY 会使现有启动器会话全部失效。");
