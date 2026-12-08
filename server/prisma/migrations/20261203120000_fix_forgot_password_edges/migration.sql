-- Blessing Skin's legacy password-reset endpoint may appear as:
--   /auth/password
--   /auth/password/
--   /auth/password?from=launcher
--   /auth/password#reset
-- and with a query/fragment after the trailing slash. Migrate only the
-- pathname suffix to /auth/forgot while preserving the query and fragment.

-- .../auth/password/?query  -> .../auth/forgot?query
UPDATE "LauncherConfig"
SET "forgotPasswordUrl" = replace(
    "forgotPasswordUrl",
    '/auth/password/?',
    '/auth/forgot?'
)
WHERE lower("forgotPasswordUrl") LIKE '%/auth/password/?%'
  AND substr("forgotPasswordUrl", 1, instr("forgotPasswordUrl", '?') - 1)
      LIKE '%/auth/password/';

-- .../auth/password/#fragment  -> .../auth/forgot#fragment
UPDATE "LauncherConfig"
SET "forgotPasswordUrl" = replace(
    "forgotPasswordUrl",
    '/auth/password/#',
    '/auth/forgot#'
)
WHERE lower("forgotPasswordUrl") LIKE '%/auth/password/#%'
  AND substr("forgotPasswordUrl", 1, instr("forgotPasswordUrl", '#') - 1)
      LIKE '%/auth/password/';

-- .../auth/password?query  -> .../auth/forgot?query
UPDATE "LauncherConfig"
SET "forgotPasswordUrl" = replace(
    "forgotPasswordUrl",
    '/auth/password?',
    '/auth/forgot?'
)
WHERE lower("forgotPasswordUrl") LIKE '%/auth/password?%'
  AND substr("forgotPasswordUrl", 1, instr("forgotPasswordUrl", '?') - 1)
      LIKE '%/auth/password';

-- .../auth/password#fragment  -> .../auth/forgot#fragment
UPDATE "LauncherConfig"
SET "forgotPasswordUrl" = replace(
    "forgotPasswordUrl",
    '/auth/password#',
    '/auth/forgot#'
)
WHERE lower("forgotPasswordUrl") LIKE '%/auth/password#%'
  AND substr("forgotPasswordUrl", 1, instr("forgotPasswordUrl", '#') - 1)
      LIKE '%/auth/password';

-- .../auth/password/  -> .../auth/forgot
UPDATE "LauncherConfig"
SET "forgotPasswordUrl" =
    substr(
      "forgotPasswordUrl",
      1,
      length("forgotPasswordUrl") - length('/auth/password/')
    ) || '/auth/forgot'
WHERE lower("forgotPasswordUrl") LIKE '%/auth/password/';

-- .../auth/password  -> .../auth/forgot
UPDATE "LauncherConfig"
SET "forgotPasswordUrl" =
    substr(
      "forgotPasswordUrl",
      1,
      length("forgotPasswordUrl") - length('/auth/password')
    ) || '/auth/forgot'
WHERE lower("forgotPasswordUrl") LIKE '%/auth/password';
