-- Yggdrasil Connect OAuth 登录与刷新支持。
ALTER TABLE "LauncherConfig"
ADD COLUMN "oauthIssuerUrl" TEXT NOT NULL DEFAULT 'https://auth.chuya.103-79-184-61.sslip.io';

ALTER TABLE "LauncherConfig"
ADD COLUMN "oauthClientId" TEXT NOT NULL DEFAULT '1';

ALTER TABLE "LauncherSession"
ADD COLUMN "authMethod" TEXT NOT NULL DEFAULT 'password';

ALTER TABLE "LauncherSession"
ADD COLUMN "oauthRefreshTokenEnc" TEXT;

ALTER TABLE "LauncherSession"
ADD COLUMN "oauthIssuerUrl" TEXT;
