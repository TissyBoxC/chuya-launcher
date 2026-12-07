-- Blessing Skin uses /auth/forgot, not /auth/password.
UPDATE "LauncherConfig"
SET "forgotPasswordUrl" = 'https://skin.example.com/auth/forgot'
WHERE "id" = 'default'
  AND "forgotPasswordUrl" IN (
    'https://skin.example.com/auth/password',
    'http://skin.example.com/auth/password'
  );
