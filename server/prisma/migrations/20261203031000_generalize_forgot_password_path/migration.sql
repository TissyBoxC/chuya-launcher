-- Blessing Skin deployments can use custom domains. Convert any legacy
-- /auth/password suffix to the standard /auth/forgot endpoint.
UPDATE "LauncherConfig"
SET "forgotPasswordUrl" =
    substr("forgotPasswordUrl", 1, length("forgotPasswordUrl") - length('/auth/password')) ||
    '/auth/forgot'
WHERE "forgotPasswordUrl" LIKE '%/auth/password';
