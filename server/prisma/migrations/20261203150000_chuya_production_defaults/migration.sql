-- 初芽当前生产地址的幂等初始化迁移。
-- 目标：
--   1. 全新数据库即使先 migrate deploy、后 seed，也能得到当前地址。
--   2. 已有数据库只覆盖明确属于旧占位值的字段，不覆盖管理员自定义的域名。

INSERT OR IGNORE INTO "LauncherConfig" (
  "id",
  "serverName",
  "serverTagline",
  "serverHost",
  "serverPort",
  "serverDescription",
  "yggdrasilBaseUrl",
  "skinSiteUrl",
  "registrationUrl",
  "forgotPasswordUrl",
  "avatarUrlTemplate",
  "defaultVersion",
  "gameVersion",
  "loaderVersion",
  "minMemoryMb",
  "maxMemoryMb",
  "defaultMemoryMb",
  "recommendedJavaMajor",
  "autoConnect",
  "forceExitOnEsc",
  "allowMultiplayerScreen",
  "maintenanceMode",
  "maintenanceMessage",
  "launcherMinVersion",
  "announcementFallback",
  "createdAt",
  "updatedAt"
) VALUES (
  'default',
  '初芽',
  '在机械与藤蔓之间，重写世界的生长法则',
  '103.79.184.61',
  25565,
  '初芽 · 科技冒险整合包服务器',
  'https://chuya.103-79-184-61.sslip.io/api/yggdrasil',
  'https://chuya.103-79-184-61.sslip.io',
  'https://chuya.103-79-184-61.sslip.io/auth/register',
  'https://chuya.103-79-184-61.sslip.io/auth/forgot',
  'https://chuya.103-79-184-61.sslip.io/avatar/{username}',
  'Clark',
  '1.21.1',
  'NeoForge 21.1.268',
  4096,
  16384,
  8192,
  21,
  true,
  true,
  false,
  false,
  '初芽正在进行根系休整，请稍后回来。',
  '1.0.0',
  '欢迎来到初芽。请使用皮肤站账号登录，世界正在等待新的生长。',
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
);

UPDATE "LauncherConfig"
SET "serverHost" = '103.79.184.61',
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "id" = 'default'
  AND ("serverHost" = '127.0.0.1' OR trim("serverHost") = '');

UPDATE "LauncherConfig"
SET "yggdrasilBaseUrl" = 'https://chuya.103-79-184-61.sslip.io/api/yggdrasil',
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "id" = 'default'
  AND (
    lower("yggdrasilBaseUrl") LIKE 'https://skin.example.com%'
    OR lower("yggdrasilBaseUrl") LIKE 'http://skin.example.com%'
    OR trim("yggdrasilBaseUrl") = ''
  );

UPDATE "LauncherConfig"
SET "skinSiteUrl" = 'https://chuya.103-79-184-61.sslip.io',
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "id" = 'default'
  AND (
    lower("skinSiteUrl") LIKE 'https://skin.example.com%'
    OR lower("skinSiteUrl") LIKE 'http://skin.example.com%'
    OR trim("skinSiteUrl") = ''
  );

UPDATE "LauncherConfig"
SET "registrationUrl" = 'https://chuya.103-79-184-61.sslip.io/auth/register',
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "id" = 'default'
  AND (
    lower("registrationUrl") LIKE 'https://skin.example.com%'
    OR lower("registrationUrl") LIKE 'http://skin.example.com%'
    OR trim("registrationUrl") = ''
  );

UPDATE "LauncherConfig"
SET "forgotPasswordUrl" = 'https://chuya.103-79-184-61.sslip.io/auth/forgot',
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "id" = 'default'
  AND (
    lower("forgotPasswordUrl") LIKE 'https://skin.example.com%'
    OR lower("forgotPasswordUrl") LIKE 'http://skin.example.com%'
    OR trim("forgotPasswordUrl") = ''
  );

UPDATE "LauncherConfig"
SET "avatarUrlTemplate" = 'https://chuya.103-79-184-61.sslip.io/avatar/{username}',
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "id" = 'default'
  AND (
    lower("avatarUrlTemplate") LIKE '%mc-heads.net%'
    OR lower("avatarUrlTemplate") LIKE 'https://skin.example.com%'
    OR lower("avatarUrlTemplate") LIKE 'http://skin.example.com%'
    OR trim("avatarUrlTemplate") = ''
  );
