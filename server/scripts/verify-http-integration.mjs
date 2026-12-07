const devBase = process.env.AUDIT_DEV_BASE ?? "http://127.0.0.1:3198";
const prodBase = process.env.AUDIT_PROD_BASE ?? "http://127.0.0.1:3199";
const mockBase = process.env.AUDIT_MOCK ?? "http://127.0.0.1:3197";
const statusPort = Number(process.env.AUDIT_STATUS_PORT ?? 25566);
const devAdminUser = process.env.AUDIT_DEV_ADMIN_USER ?? "auditadmin";
const devAdminPassword =
  process.env.AUDIT_DEV_ADMIN_PASSWORD ?? "Audit-Admin-2026-Strong!";
const prodAdminUser = process.env.AUDIT_PROD_ADMIN_USER ?? "prodadmin";
const prodAdminPassword =
  process.env.AUDIT_PROD_ADMIN_PASSWORD ?? "Prod-Audit-Admin-2026-Strong!";

const results = [];

function record(id, name, pass, detail) {
  results.push({ id, name, pass: Boolean(pass), detail });
  console.log(
    `${pass ? "PASS" : "FAIL"} ${id} ${name} ${
      detail === undefined ? "" : JSON.stringify(detail)
    }`
  );
}

async function request(base, path, options = {}) {
  const response = await fetch(`${base}${path}`, options);
  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  return { response, status: response.status, text, body };
}

function jsonHeaders(token) {
  return {
    "content-type": "application/json",
    ...(token ? { authorization: `Bearer ${token}` } : {})
  };
}

function bearer(token) {
  return token ? { authorization: `Bearer ${token}` } : {};
}

async function adminLogin(base, username, password) {
  const login = await request(base, "/api/v1/admin/login", {
    method: "POST",
    headers: jsonHeaders(),
    body: JSON.stringify({ username, password })
  });
  if (login.status !== 200 || !login.body?.data?.token) {
    throw new Error(
      `admin login failed ${base}: HTTP ${login.status} ${JSON.stringify(login.body)}`
    );
  }
  return login.body.data.token;
}

async function metrics() {
  return (await request(mockBase, "/metrics")).body;
}

async function devChecks() {
  const healthz = await request(devBase, "/healthz");
  record("DEV-01", "healthz", healthz.status === 200 && healthz.body?.ok === true, {
    status: healthz.status
  });

  const health = await request(devBase, "/api/v1/health");
  record(
    "DEV-02",
    "database health",
    health.status === 200 && health.body?.database === "ok",
    { status: health.status, database: health.body?.database }
  );

  const bootstrap = await request(devBase, "/api/v1/public/bootstrap");
  const b = bootstrap.body?.data;
  record(
    "DEV-03",
    "bootstrap external-only auth and force-connect contract",
    bootstrap.status === 200 &&
      b?.auth?.mode === "yggdrasil" &&
      b?.auth?.offlineLoginAllowed === false &&
      b?.auth?.registrationUrl?.endsWith("/auth/register") &&
      b?.auth?.forgotPasswordUrl?.endsWith("/auth/forgot") &&
      b?.auth?.emailVerification?.managedBy === "skin-site" &&
      b?.server?.autoConnect === true &&
      b?.server?.forceExitOnEsc === true &&
      b?.server?.allowMultiplayerScreen === false,
    {
      mode: b?.auth?.mode,
      offline: b?.auth?.offlineLoginAllowed,
      registration: b?.auth?.registrationUrl,
      forgot: b?.auth?.forgotPasswordUrl,
      policy: b?.server
    }
  );

  const adminToken = await adminLogin(devBase, devAdminUser, devAdminPassword);
  const adminHeaders = jsonHeaders(adminToken);

  const config = await request(devBase, "/api/v1/admin/config", {
    headers: jsonHeaders(adminToken)
  });
  record(
    "DEV-04",
    "admin config readable",
    config.status === 200 &&
      typeof config.body?.data?.autoConnect === "boolean" &&
      typeof config.body?.data?.forceExitOnEsc === "boolean" &&
      typeof config.body?.data?.allowMultiplayerScreen === "boolean",
    { status: config.status }
  );

  const update = await request(devBase, "/api/v1/admin/config", {
    method: "PUT",
    headers: adminHeaders,
    body: JSON.stringify({
      yggdrasilBaseUrl: `${mockBase}/api/yggdrasil`,
      skinSiteUrl: mockBase,
      registrationUrl: `${mockBase}/auth/register`,
      forgotPasswordUrl: `${mockBase}/auth/password`,
      avatarUrlTemplate: `${mockBase}/image/{uuid}`,
      serverHost: "127.0.0.1",
      serverPort: statusPort
    })
  });
  record(
    "DEV-05",
    "admin config persists mock endpoints and normalizes forgot password",
    update.status === 200 &&
      update.body?.data?.yggdrasilBaseUrl === `${mockBase}/api/yggdrasil` &&
      update.body?.data?.forgotPasswordUrl === `${mockBase}/auth/forgot`,
    {
      status: update.status,
      forgot: update.body?.data?.forgotPasswordUrl
    }
  );

  const updatedBootstrap = await request(devBase, "/api/v1/public/bootstrap");
  record(
    "DEV-06",
    "bootstrap reflects admin config immediately",
    updatedBootstrap.body?.data?.auth?.yggdrasilBaseUrl ===
      `${mockBase}/api/yggdrasil`,
    updatedBootstrap.body?.data?.auth?.yggdrasilBaseUrl
  );

  const status = await request(devBase, "/api/v1/public/status");
  record(
    "DEV-07",
    "Minecraft status query works in development",
    status.status === 200 &&
      status.body?.data?.online === true &&
      status.body?.data?.playersOnline === 12 &&
      status.body?.data?.playersMax === 60 &&
      status.body?.data?.address === `127.0.0.1:${statusPort}`,
    {
      status: status.status,
      online: status.body?.data?.online,
      players: status.body?.data?.playersOnline,
      address: status.body?.data?.address
    }
  );

  const login = await request(devBase, "/api/v1/auth/login", {
    method: "POST",
    headers: jsonHeaders(),
    body: JSON.stringify({
      username: "AuditPlayer",
      password: "correct-password",
      clientToken: "integration-client-token",
      launcherVersion: "1.0.0-integration"
    })
  });
  const playerToken = login.body?.data?.sessionToken;
  record(
    "DEV-08",
    "external login succeeds",
    login.status === 200 &&
      typeof playerToken === "string" &&
      playerToken.length === 43 &&
      login.body?.data?.minecraft?.selectedProfile?.name === "AuditPlayer",
    {
      status: login.status,
      tokenLength: playerToken?.length,
      user: login.body?.data?.user?.username
    }
  );

  const me = await request(devBase, "/api/v1/auth/me", {
    headers: jsonHeaders(playerToken)
  });
  record(
    "DEV-09",
    "auth/me returns player",
    me.status === 200 &&
      me.body?.data?.user?.uuid === "0123456789abcdef0123456789abcdef",
    { status: me.status, uuid: me.body?.data?.user?.uuid }
  );

  const refresh = await request(devBase, "/api/v1/auth/refresh", {
    method: "POST",
    headers: jsonHeaders(),
    body: JSON.stringify({
      sessionToken: playerToken,
      launcherVersion: "1.0.0-integration-refresh"
    })
  });
  record(
    "DEV-10",
    "refresh returns new external token",
    refresh.status === 200 &&
      refresh.body?.data?.minecraft?.accessToken === "audit-access-refreshed",
    { status: refresh.status }
  );

  const badPassword = await request(devBase, "/api/v1/auth/login", {
    method: "POST",
    headers: jsonHeaders(),
    body: JSON.stringify({ username: "AuditPlayer", password: "bad-password" })
  });
  record(
    "DEV-11",
    "invalid credential mapping",
    badPassword.status === 401 &&
      badPassword.body?.error?.code === "MC_AUTH_INVALID_CREDENTIALS",
    { status: badPassword.status, code: badPassword.body?.error?.code }
  );

  const unverified = await request(devBase, "/api/v1/auth/login", {
    method: "POST",
    headers: jsonHeaders(),
    body: JSON.stringify({
      username: "AuditPlayer",
      password: "unverified-email"
    })
  });
  record(
    "DEV-12",
    "email verification mapping",
    unverified.status === 403 &&
      unverified.body?.error?.code === "MC_EMAIL_NOT_VERIFIED",
    { status: unverified.status, code: unverified.body?.error?.code }
  );

  const noProfile = await request(devBase, "/api/v1/auth/login", {
    method: "POST",
    headers: jsonHeaders(),
    body: JSON.stringify({ username: "NoProfile", password: "correct-password" })
  });
  record(
    "DEV-13",
    "missing profile mapping",
    noProfile.status === 403 &&
      noProfile.body?.error?.code === "MC_PROFILE_REQUIRED",
    { status: noProfile.status, code: noProfile.body?.error?.code }
  );

  const multi = await request(devBase, "/api/v1/auth/login", {
    method: "POST",
    headers: jsonHeaders(),
    body: JSON.stringify({
      username: "multi@example.com",
      password: "correct-password"
    })
  });
  record(
    "DEV-14",
    "multi-profile selection contract",
    multi.status === 409 &&
      multi.body?.error?.code === "MC_PROFILE_SELECTION_REQUIRED" &&
      Array.isArray(multi.body?.error?.details?.availableProfiles),
    { status: multi.status, code: multi.body?.error?.code }
  );

  const users = await request(devBase, "/api/v1/admin/users?query=AuditPlayer", {
    headers: jsonHeaders(adminToken)
  });
  const user = users.body?.data?.items?.find(
    (item) => item.username === "AuditPlayer"
  );
  record("DEV-15", "admin user list", users.status === 200 && Boolean(user?.id), {
    status: users.status,
    userId: user?.id
  });

  const sessions = await request(
    devBase,
    "/api/v1/admin/sessions?status=active",
    { headers: jsonHeaders(adminToken) }
  );
  record(
    "DEV-16",
    "admin session list hides secrets",
    sessions.status === 200 &&
      sessions.body?.data?.items?.length >= 1 &&
      !sessions.text.includes(playerToken) &&
      !sessions.text.includes("audit-access-initial") &&
      !sessions.text.includes("yggAccessTokenEnc"),
    { status: sessions.status, count: sessions.body?.data?.items?.length }
  );

  const adminLogout = await request(devBase, "/api/v1/admin/logout", {
    method: "POST",
    headers: bearer(adminToken)
  });
  const adminReuse = await request(devBase, "/api/v1/admin/session", {
    headers: bearer(adminToken)
  });
  record(
    "DEV-17",
    "admin logout revokes JWT immediately",
    adminLogout.status === 200 &&
      adminLogout.body?.data?.revoked === true &&
      adminReuse.status === 401 &&
      adminReuse.body?.error?.code === "ADMIN_SESSION_REVOKED",
    {
      logout: adminLogout.status,
      reuse: adminReuse.status,
      code: adminReuse.body?.error?.code
    }
  );

  const adminToken2 = await adminLogin(devBase, devAdminUser, devAdminPassword);
  const adminHeaders2 = jsonHeaders(adminToken2);

  const ban = await request(devBase, `/api/v1/admin/users/${user.id}/ban`, {
    method: "PATCH",
    headers: adminHeaders2,
    body: JSON.stringify({ banned: true, reason: "integration ban" })
  });
  const bannedMe = await request(devBase, "/api/v1/auth/me", {
    headers: jsonHeaders(playerToken)
  });
  record(
    "DEV-18",
    "banning player revokes active launcher session",
    ban.status === 200 &&
      ban.body?.data?.banned === true &&
      bannedMe.status === 401 &&
      bannedMe.body?.error?.code === "SESSION_INVALID",
    {
      ban: ban.status,
      me: bannedMe.status,
      code: bannedMe.body?.error?.code
    }
  );

  await request(devBase, `/api/v1/admin/users/${user.id}/ban`, {
    method: "PATCH",
    headers: adminHeaders2,
    body: JSON.stringify({ banned: false })
  });

  const secondLogin = await request(devBase, "/api/v1/auth/login", {
    method: "POST",
    headers: jsonHeaders(),
    body: JSON.stringify({
      username: "AuditPlayer",
      password: "correct-password",
      clientToken: "integration-revoke-token"
    })
  });
  const secondToken = secondLogin.body?.data?.sessionToken;
  const activeSessions = await request(
    devBase,
    "/api/v1/admin/sessions?status=active",
    { headers: jsonHeaders(adminToken2) }
  );
  const secondSession = activeSessions.body?.data?.items?.find(
    (item) => item.user?.username === "AuditPlayer"
  );
  const revoke = await request(
    devBase,
    `/api/v1/admin/sessions/${secondSession?.id}/revoke`,
    { method: "POST", headers: bearer(adminToken2) }
  );
  const revokedMe = await request(devBase, "/api/v1/auth/me", {
    headers: jsonHeaders(secondToken)
  });
  record(
    "DEV-19",
    "admin session revoke cuts player access",
    secondLogin.status === 200 &&
      revoke.status === 200 &&
      revokedMe.status === 401,
    {
      login: secondLogin.status,
      revoke: revoke.status,
      me: revokedMe.status
    }
  );

  const avatar = await request(
    devBase,
    "/api/v1/public/avatar/0123456789abcdef0123456789abcdef?username=AuditPlayer"
  );
  record(
    "DEV-20",
    "avatar proxy fetches configured image",
    avatar.status === 200 &&
      avatar.response.headers.get("content-type")?.startsWith("image/"),
    {
      status: avatar.status,
      type: avatar.response.headers.get("content-type")
    }
  );

  await request(devBase, "/api/v1/admin/config", {
    method: "PUT",
    headers: adminHeaders2,
    body: JSON.stringify({ avatarUrlTemplate: `${mockBase}/not-image/{uuid}` })
  });
  const notImage = await request(
    devBase,
    "/api/v1/public/avatar/0123456789abcdef0123456789abcdef?username=AuditPlayer",
    { headers: {} }
  );
  record(
    "DEV-21",
    "avatar proxy rejects non-image MIME",
    notImage.status === 404,
    { status: notImage.status }
  );
  await request(devBase, "/api/v1/admin/config", {
    method: "PUT",
    headers: adminHeaders2,
    body: JSON.stringify({ avatarUrlTemplate: `${mockBase}/image/{uuid}` })
  });

  const adminPage = await request(devBase, "/admin/");
  record(
    "DEV-22",
    "admin static page renders",
    adminPage.status === 200 && adminPage.text.includes("初芽"),
    { status: adminPage.status }
  );

  let lastStatus;
  for (let attempt = 0; attempt < 61; attempt += 1) {
    lastStatus = await request(devBase, "/api/v1/public/status");
  }
  record(
    "DEV-23",
    "public status rate limit",
    lastStatus?.status === 429 &&
      lastStatus?.body?.error?.code === "RATE_LIMITED",
    { status: lastStatus?.status, code: lastStatus?.body?.error?.code }
  );
}

async function prodChecks() {
  const health = await request(prodBase, "/api/v1/health");
  record(
    "PROD-01",
    "production health and database",
    health.status === 200 && health.body?.database === "ok",
    { status: health.status }
  );

  const adminToken = await adminLogin(
    prodBase,
    prodAdminUser,
    prodAdminPassword
  );
  const adminHeaders = jsonHeaders(adminToken);

  const beforeMetrics = await metrics();
  const status = await request(prodBase, "/api/v1/public/status");
  const afterMetrics = await metrics();
  record(
    "PROD-02",
    "production status endpoint blocks private server target",
    status.status === 200 &&
      status.body?.data?.online === false &&
      status.body?.data?.error === "服务器暂时无法连接" &&
      afterMetrics.statusConnections === beforeMetrics.statusConnections,
    {
      status: status.status,
      online: status.body?.data?.online,
      error: status.body?.data?.error,
      statusConnectionsBefore: beforeMetrics.statusConnections,
      statusConnectionsAfter: afterMetrics.statusConnections
    }
  );

  const insecureConfig = await request(prodBase, "/api/v1/admin/config", {
    method: "PUT",
    headers: adminHeaders,
    body: JSON.stringify({
      yggdrasilBaseUrl: `${mockBase}/api/yggdrasil`,
      skinSiteUrl: mockBase,
      registrationUrl: `${mockBase}/auth/register`,
      forgotPasswordUrl: `${mockBase}/auth/forgot`,
      avatarUrlTemplate: `${mockBase}/image/{uuid}`
    })
  });
  record(
    "PROD-03",
    "production rejects plaintext HTTP service URLs",
    insecureConfig.status === 400 &&
      insecureConfig.body?.error?.code === "INSECURE_SERVICE_URL",
    { status: insecureConfig.status, code: insecureConfig.body?.error?.code }
  );

  const privateHost = await request(prodBase, "/api/v1/admin/config", {
    method: "PUT",
    headers: adminHeaders,
    body: JSON.stringify({ serverHost: "127.0.0.1" })
  });
  record(
    "PROD-04",
    "production rejects literal private status host",
    privateHost.status === 400 &&
      privateHost.body?.error?.code === "VALIDATION_ERROR",
    { status: privateHost.status, code: privateHost.body?.error?.code }
  );

  const avatarTemplate = await request(prodBase, "/api/v1/admin/config", {
    method: "PUT",
    headers: adminHeaders,
    body: JSON.stringify({
      avatarUrlTemplate: `https://127.0.0.1:3197/redirect/{uuid}`
    })
  });
  const beforeAvatarMetrics = await metrics();
  const avatar = await request(
    prodBase,
    "/api/v1/public/avatar/0123456789abcdef0123456789abcdef?username=AuditPlayer"
  );
  const afterAvatarMetrics = await metrics();
  const redirectHitsBefore = beforeAvatarMetrics.httpRequests.filter((request) =>
    request.url.startsWith("/redirect/")
  ).length;
  const redirectHitsAfter = afterAvatarMetrics.httpRequests.filter((request) =>
    request.url.startsWith("/redirect/")
  ).length;
  record(
    "PROD-05",
    "production blocks private avatar target at config or before connecting",
    (avatarTemplate.status === 400 ||
      (avatarTemplate.status === 200 && avatar.status === 404)) &&
      !avatar.text.includes("INTERNAL_SECRET_FROM_LOCALHOST") &&
      redirectHitsAfter === redirectHitsBefore,
    {
      configStatus: avatarTemplate.status,
      configCode: avatarTemplate.body?.error?.code,
      avatarStatus: avatar.status,
      body: avatar.text.slice(0, 80),
      redirectHitsBefore,
      redirectHitsAfter
    }
  );

  const logout = await request(prodBase, "/api/v1/admin/logout", {
    method: "POST",
    headers: bearer(adminToken)
  });
  const reuse = await request(prodBase, "/api/v1/admin/session", {
    headers: bearer(adminToken)
  });
  record(
    "PROD-06",
    "production admin logout revokes JWT",
    logout.status === 200 &&
      reuse.status === 401 &&
      reuse.body?.error?.code === "ADMIN_SESSION_REVOKED",
    {
      logout: logout.status,
      reuse: reuse.status,
      code: reuse.body?.error?.code
    }
  );

  const traversal = await request(
    prodBase,
    "/admin/..%2f..%2fpackage.json"
  );
  record(
    "PROD-07",
    "admin static path traversal blocked",
    traversal.status !== 200,
    { status: traversal.status }
  );
}

async function main() {
  await devChecks();
  await prodChecks();

  const failed = results.filter((result) => !result.pass);
  console.log(
    JSON.stringify(
      {
        ok: failed.length === 0,
        devBase,
        prodBase,
        mockBase,
        total: results.length,
        passed: results.length - failed.length,
        failed: failed.map((result) => result.id),
        results
      },
      null,
      2
    )
  );
  if (failed.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error.stack ?? String(error));
  process.exitCode = 1;
});
