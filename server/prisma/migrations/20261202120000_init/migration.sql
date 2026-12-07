-- CreateTable
CREATE TABLE "LauncherConfig" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT 'default',
    "serverName" TEXT NOT NULL DEFAULT '初芽',
    "serverTagline" TEXT NOT NULL DEFAULT '在机械与藤蔓之间，重写世界的生长法则',
    "serverHost" TEXT NOT NULL DEFAULT '127.0.0.1',
    "serverPort" INTEGER NOT NULL DEFAULT 25565,
    "serverDescription" TEXT NOT NULL DEFAULT '初芽 · 科技冒险整合包服务器',
    "yggdrasilBaseUrl" TEXT NOT NULL DEFAULT 'https://skin.example.com/api/yggdrasil',
    "skinSiteUrl" TEXT NOT NULL DEFAULT 'https://skin.example.com',
    "registrationUrl" TEXT NOT NULL DEFAULT 'https://skin.example.com/auth/register',
    "forgotPasswordUrl" TEXT NOT NULL DEFAULT 'https://skin.example.com/auth/forgot',
    "avatarUrlTemplate" TEXT NOT NULL DEFAULT 'https://mc-heads.net/avatar/{uuid}/128',
    "defaultVersion" TEXT NOT NULL DEFAULT 'Clark',
    "gameVersion" TEXT NOT NULL DEFAULT '1.21.1',
    "loaderVersion" TEXT NOT NULL DEFAULT 'NeoForge 21.1.268',
    "minMemoryMb" INTEGER NOT NULL DEFAULT 4096,
    "maxMemoryMb" INTEGER NOT NULL DEFAULT 16384,
    "defaultMemoryMb" INTEGER NOT NULL DEFAULT 8192,
    "recommendedJavaMajor" INTEGER NOT NULL DEFAULT 21,
    "autoConnect" BOOLEAN NOT NULL DEFAULT true,
    "forceExitOnEsc" BOOLEAN NOT NULL DEFAULT true,
    "allowMultiplayerScreen" BOOLEAN NOT NULL DEFAULT false,
    "maintenanceMode" BOOLEAN NOT NULL DEFAULT false,
    "maintenanceMessage" TEXT NOT NULL DEFAULT '初芽正在进行根系休整，请稍后回来。',
    "launcherMinVersion" TEXT NOT NULL DEFAULT '1.0.0',
    "announcementFallback" TEXT NOT NULL DEFAULT '欢迎来到初芽。请使用皮肤站账号登录，世界正在等待新的生长。',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "yggdrasilUuid" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "displayName" TEXT,
    "banned" BOOLEAN NOT NULL DEFAULT false,
    "bannedReason" TEXT,
    "bannedAt" DATETIME,
    "lastLoginAt" DATETIME,
    "lastIpHash" TEXT,
    "loginCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "LauncherSession" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "yggAccessTokenEnc" TEXT NOT NULL,
    "yggClientTokenEnc" TEXT NOT NULL,
    "clientTokenHash" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "revokedAt" DATETIME,
    "lastUsedAt" DATETIME,
    "ipHash" TEXT,
    "userAgent" TEXT,
    "launcherVersion" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "LauncherSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Announcement" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT '更新',
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "published" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "publishedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "actor" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "target" TEXT,
    "detail" TEXT,
    "ipHash" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE UNIQUE INDEX "User_yggdrasilUuid_key" ON "User"("yggdrasilUuid");

-- CreateIndex
CREATE INDEX "User_username_idx" ON "User"("username");

-- CreateIndex
CREATE INDEX "User_banned_idx" ON "User"("banned");

-- CreateIndex
CREATE UNIQUE INDEX "LauncherSession_tokenHash_key" ON "LauncherSession"("tokenHash");

-- CreateIndex
CREATE INDEX "LauncherSession_userId_idx" ON "LauncherSession"("userId");

-- CreateIndex
CREATE INDEX "LauncherSession_expiresAt_idx" ON "LauncherSession"("expiresAt");

-- CreateIndex
CREATE INDEX "Announcement_published_pinned_sortOrder_idx" ON "Announcement"("published", "pinned", "sortOrder");

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_action_idx" ON "AuditLog"("action");
