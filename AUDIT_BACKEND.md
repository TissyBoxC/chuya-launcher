# 初芽启动器后端独立审计报告

审计日期：2026-12-03  
审计对象：`D:\service\服务器mods\sproutlancher\server`  
审计范围：Fastify/Prisma 后端、Yggdrasil 外置登录桥接、管理台 API 与静态管理台、SQLite 迁移/种子、部署配置、生产安全基线。  
审计方式：源码静态审查 + 独立 SQLite 数据库 + Mock Yggdrasil 的隔离 HTTP 集成 + 安全探针 + 浏览器渲染验证。  
审计结论：**核心功能可用，但当前版本不可直接作为生产服务器启动器后端交付。存在 2 项发布阻断级问题、3 项生产前应修复问题和若干低风险项。**

> 本报告未修改 `server/**`、`launcher/**` 或 `companion-mod/**` 产品源码。审计产生的脚本、数据库、日志和截图均位于 `audit\backend\`。

---

## 一、结论摘要

严重度定义：**P1 = 生产发布前必须修复；P2 = 生产上线前应修复；P3 = 可迭代修复/运维加固。**

### 已确认通过的部分

- `server` TypeScript 检查通过；管理台 TypeScript 检查通过。
- 独立执行 `npm test`：**4 个测试文件、43 个测试全部通过**。
- 独立执行 `npm run build`：服务端构建、Prisma Client 生成、管理台 Vite 构建均成功。
- 在隔离数据库 `audit\backend\evidence\audit-backend.db` 上执行 `prisma migrate deploy`：2 个迁移全部应用成功；`prisma migrate status` 显示 schema up to date；seed 成功。
- 独立 Mock Yggdrasil HTTP 集成：**33 项检查 PASS、0 项 FAILED**，覆盖外置登录、刷新、错误映射、封禁/吊销、管理台接口、头像代理、CORS 与缓存头。
- 公开 bootstrap 正确返回：
  - `auth.mode = "yggdrasil"`
  - `auth.offlineLoginAllowed = false`
  - 注册 URL 为 `.../auth/register`
  - 忘记密码 URL 为 `.../auth/forgot`
  - 邮箱验证 `managedBy = "skin-site"`
  - `server.autoConnect = true`
  - `server.forceExitOnEsc = true`
  - `server.allowMultiplayerScreen = false`
  - `game.defaultVersion = "Clark"`、`minMemoryMb = 4096`、`maxMemoryMb = 16384`、`defaultMemoryMb = 8192`、`recommendedJavaMajor = 21`
- 管理台静态页面由后端实际提供；使用本机 Chrome 独立渲染 `http://127.0.0.1:3198/admin/` 成功，截图见 `audit\backend\evidence\admin-login-independent.png`。
- 生产模式弱密钥拒绝启动；证据见 `audit\backend\evidence\prod-weak-secret.log`。

### 发布阻断结论

当前版本**不能按现状直接上线**。至少以下两项必须修复并复测：

1. 生产环境允许配置明文 HTTP 的外置登录/皮肤站地址，玩家账号密码和 Yggdrasil token 存在明文传输风险。
2. 管理台登出接口不撤销 JWT；已完成登出后，同一枚 JWT 仍然可以访问管理接口。

此外还有头像代理 SSRF、非法超时环境变量导致登录不可用、生产依赖告警等生产前应修复问题。

---

## 二、审计环境与可复现证据

### 2.1 隔离数据库

使用独立数据库，不触碰产品默认数据库：

```powershell
cd D:\service\服务器mods\sproutlancher\server
$env:NODE_ENV='development'
$env:DATABASE_URL='file:../../audit/backend/evidence/audit-backend.db'
node scripts\ensure-sqlite-file.mjs
npx prisma migrate deploy
npx tsx prisma\seed.ts
```

证据：

- `audit\backend\evidence\migrate-isolated.log`
- `audit\backend\evidence\seed-isolated.log`
- `audit\backend\evidence\migrate-status-rerun.log`

验证结果：2 个迁移为 `20261202120000_init` 和 `20261202160000_fix_forgot_password_path`，seed 返回 `configId = "default"`、`announcementCount = 3`。

### 2.2 编译、单测与构建

```powershell
cd D:\service\服务器mods\sproutlancher\server
npx tsc -p tsconfig.json --noEmit
npx tsc -p admin\tsconfig.json --noEmit
npm test
npm run build
```

证据：

- `audit\backend\evidence\typecheck-server-rerun.log`
- `audit\backend\evidence\typecheck-admin-rerun.log`
- `audit\backend\evidence\unit-tests-rerun.log`
- `audit\backend\evidence\build-rerun.log`

结果：两项 TypeScript 检查 exit code 0；单测 43/43 通过；构建产物包含 `server\dist\index.js` 和实际管理台资源 `index-DeALP972.js`、`index-XZvtF3Ri.css`。

### 2.3 独立 HTTP 集成

审计使用：

- `audit\backend\mock-yggdrasil.mjs`：本地 Mock Yggdrasil，覆盖正确/错误密码、未验证邮箱、无角色、多角色、超大 chunked 响应、头像图片、重定向、内部资源端点。
- `audit\backend\integration-audit.mjs`：针对隔离开发实例 `127.0.0.1:3198` 的真实 HTTP 检查。
- `audit\backend\security-probes.mjs`：针对生产模式实例 `127.0.0.1:3199` 和非法环境变量实例 `127.0.0.1:3200` 的安全探针。

三个实例均绑定 `127.0.0.1`，使用 `audit\backend\evidence\` 下的独立 SQLite 文件，不触碰 `server/prisma/dev.db`。3198 使用 `NODE_ENV=development`；3199 使用 `NODE_ENV=production`；3200 使用 `NODE_ENV=development` 且显式设置 `REQUEST_TIMEOUT_MS=abc`、`STATUS_CACHE_MS=abc`。启动/停止命令及审计凭据不在报告中展开，避免把审计环境误用于生产。

核心证据：

- `audit\backend\evidence\integration-rerun.log`：33 PASS / 0 FAILED，末尾 `"ok": true`。
- `audit\backend\evidence\security-probes.log`：SEC-01、SEC-02、SEC-03、SEC-04 均记录为 FINDING。
- `audit\backend\evidence\bootstrap-selected-fields.json`：启动器实际读取字段样例。

验证覆盖范围：

- `/api/v1/health` 数据库 ready。
- `/api/v1/public/bootstrap` 外置登录契约与强制直连默认值。
- 管理员登录、配置读取、配置更新后 bootstrap 立即生效。
- 玩家外置登录、`/auth/me`、刷新。
- 错误密码、邮箱未验证、无 Minecraft 角色、多角色选择错误映射。
- 管理台用户列表、会话列表不泄露 session token / Yggdrasil token。
- 封禁后本地会话被拒绝；解封；单个会话吊销后立即失效。
- 管理台静态页、认证响应 `Cache-Control: no-store`、未知 CORS 来源无放行头。
- 头像代理正常拉取图片；玩家登出撤销本地会话。

### 2.4 管理台浏览器验证

使用本机 Chrome headless 独立访问隔离实例：

```powershell
& 'C:\Program Files\Google\Chrome\Application\chrome.exe' `
  --headless=new --disable-gpu --hide-scrollbars `
  --window-size=1440,960 `
  --screenshot='audit\backend\evidence\admin-login-independent.png' `
  'http://127.0.0.1:3198/admin/'
```

截图显示管理台登录页真实渲染成功，品牌、表单和样式资源均正常加载。此验证只覆盖登录页；后台各页面的 API 行为由上述 HTTP 集成覆盖。

---

## 三、缺陷清单

### BACK-01 [P1，发布阻断] 生产环境接受明文 HTTP 外置登录地址

**现象**

生产模式实例接受并持久化 `http://` 形式的 `yggdrasilBaseUrl`、`skinSiteUrl`、`registrationUrl`、`forgotPasswordUrl` 和 `avatarUrlTemplate`。安全探针 SEC-01 观察到：

```text
PUT /api/v1/admin/config -> HTTP 200
yggdrasilBaseUrl = http://127.0.0.1:3197/api/yggdrasil
skinSiteUrl      = http://skin.internal
```

生产环境应拒绝这组配置或返回 400；实际返回 200。

**根因**

- `server/src/lib/validation.ts:3-9` 的 `httpUrl` 明确允许 `http://` 和 `https://`。
- `server/src/lib/validation.ts:46-56` 中 `yggdrasilBaseUrl`、`skinSiteUrl`、`registrationUrl`、`forgotPasswordUrl`、`avatarUrlTemplate` 全部使用该宽松规则。
- `server/src/services/yggdrasil.ts:78-83` 也只要求 HTTP(S)，没有生产环境 HTTPS 约束。

**影响**

如果管理员误填公网 HTTP 地址，玩家密码、`accessToken`、`clientToken` 以及启动器会话在传输链路上可被中间人窃听或篡改。即使 Nginx 本身使用 HTTPS，后端到皮肤站的这一段仍可能是明文。

**修复建议**

1. 生产模式默认只允许 `https://`。
2. 允许内网 HTTP 时必须使用显式开关，例如 `ALLOW_INSECURE_SKIN_SITE=true`，并且默认关闭。
3. 在管理台配置保存前做服务端二次校验，不能只依赖前端表单。
4. 对 `localhost`、私网地址和域名分别明确策略，避免“开发方便”变成生产漏洞。

证据：`audit\backend\evidence\security-probes.log` 的 SEC-01。

---

### BACK-02 [P1，发布阻断] 管理台登出不撤销 JWT

**现象**

安全探针 SEC-02：

```text
GET  /api/v1/admin/session  -> 200
POST /api/v1/admin/logout   -> 200 {"loggedOut":true}
GET  /api/v1/admin/session  -> 200
```

登出接口返回成功，但复用登出前的同一枚 Bearer JWT 仍可访问管理接口。

**根因**

- `server/src/routes/admin.ts:234-237`：`/logout` 仅返回 `{ loggedOut: true }`，没有服务端撤销动作。
- `server/src/routes/admin.ts:95-114`：管理接口只用 `request.jwtVerify()` 校验签名和过期时间。
- `server/src/app.ts:128-136`：JWT 使用 HS256，没有 `jti` 黑名单或服务端会话表。
- 默认 `ADMIN_JWT_EXPIRES_IN` 为 8h（`server/src/env.ts:122`），因此泄露的 JWT 在登出后仍可能有效最长约 8 小时。

**影响**

管理员浏览器被恶意扩展、XSS、日志泄漏或终端被其他人短暂使用后，即使点击“退出登录”，攻击者仍可持旧 JWT 调用管理接口，进行配置修改、封禁/解封、查看玩家和会话等操作。

**修复建议**

1. 引入管理员服务端会话表或 `jti` 黑名单：登出写入撤销记录，校验时检查。
2. 或改用短期 access token + refresh token，登出撤销 refresh token。
3. 管理台前端登出同时清理 `sessionStorage`（当前前端已清理），但这不能替代服务端撤销。
4. 为管理员 JWT 增加 `jti`、`iat`、`exp`，并记录登出审计事件。

证据：`audit\backend\evidence\security-probes.log` 的 SEC-02；`audit\backend\evidence\integration-rerun.log` 末尾也有同样预期发现记录。

---

### BACK-03 [P2，生产前修复] 头像代理可被用于 SSRF / 跟随重定向读取内部资源

**现象**

安全探针 SEC-03 将头像模板配置为 Mock 服务的 `/redirect/...`：

```text
GET /api/v1/public/avatar/0123456789abcdef0123456789abcdef?username=AuditPlayer
HTTP 200
Content-Type: image/png
Body: INTERNAL_SECRET_FROM_LOCALHOST
```

这不是某个真实内部服务的泄露证明，而是证明头像代理会跟随重定向并原样返回内部 HTTP 响应。配置头像模板后，该端点可请求 localhost、私网、链路本地地址或跟随跳转到这些地址。

**根因**

- `server/src/routes/public.ts:120-138`：只检查初始 URL 协议是 `http:` 或 `https:`。
- `server/src/routes/public.ts:148-156`：`fetch` 使用 `redirect: "follow"`，没有对每一跳解析后的 IP 做限制。
- `server/src/routes/public.ts:157-169`：先信任上游 `content-type`，然后 `arrayBuffer()` 读取完整响应，最后才检查大小。
- 头像模板、`serverHost` 等配置来自管理员；普通玩家不能直接改配置，但这仍是管理员账号被攻破后的横向探测能力，也违反“配置只应访问明确外部资源”的边界。
- 同类风险还存在于服务器状态查询：`server/src/services/server-status.ts:78-115` 对管理员配置的 `serverHost` 直接建立 TCP 连接，公开 `/api/v1/public/status` 会触发该连接。

**影响**

- 读取内网 HTTP 服务返回的图片/文本内容。
- 对内网端口做探测（结合错误/超时差异）。
- 通过跟随重定向绕过初始域名限制。
- 大响应或慢响应造成内存/连接资源消耗。

**修复建议**

1. 生产环境头像模板只允许 HTTPS 和明确允许的域名。
2. DNS 解析后拒绝 `127.0.0.0/8`、`10.0.0.0/8`、`172.16.0.0/12`、`192.168.0.0/16`、`169.254.0.0/16`、IPv6 ULA/link-local。
3. 使用 `redirect: "manual"`，逐跳验证目标 URL 和解析后的 IP。
4. 只允许 `image/png`、`image/jpeg`、`image/webp` 等明确图片 MIME。
5. 使用流式读取并设置硬上限，不能先完整 `arrayBuffer()` 再截断。
6. 给公开头像端点增加按 IP/URL 的限流和缓存大小上限。

证据：`audit\backend\evidence\security-probes.log` 的 SEC-03；Mock 端点实现见 `audit\backend\mock-yggdrasil.mjs`。

---

### BACK-04 [P2，生产前修复] 非法超时/缓存环境变量变成 `NaN`，服务仍启动但登录不可用

**现象**

以 `REQUEST_TIMEOUT_MS=abc`、`STATUS_CACHE_MS=abc` 启动的实例：

```text
GET /healthz       -> 200
GET /api/v1/health -> 200
POST /api/v1/auth/login -> 503
error.code = SKIN_SITE_UNAVAILABLE
```

服务本身“健康”，但外置登录请求在到达 Mock 皮肤站前就被异常超时参数破坏。

**根因**

`server/src/env.ts:128-135`：

```ts
requestTimeoutMs: Math.max(3000, Number.parseInt(process.env.REQUEST_TIMEOUT_MS ?? "15000", 10)),
statusCacheMs: Math.max(3000, Number.parseInt(process.env.STATUS_CACHE_MS ?? "15000", 10))
```

`Number.parseInt("abc")` 返回 `NaN`，`Math.max(3000, NaN)` 仍为 `NaN`；后续 `AbortSignal.timeout(NaN)` 不可靠，错误被统一映射为 `SKIN_SITE_UNAVAILABLE`。

**影响**

生产配置写错一个数字时，部署看起来成功、健康检查也正常，但所有玩家登录失败，排障成本高，且可能在发布期间造成全服不可用。

**修复建议**

复用 `boundedInteger` 或新增严格的 `positiveInteger`：非法值在启动时直接抛错；合法值做上下限约束；启动日志打印最终生效值（不打印密钥）。

证据：`audit\backend\evidence\security-probes.log` 的 SEC-04。

---

### BACK-05 [P2，生产前修复] 依赖树存在高危安全公告

独立执行：

```powershell
cd D:\service\服务器mods\sproutlancher\server
npm audit --omit=dev --registry=https://registry.npmjs.org --json
```

结果：**5 个 high、2 个 moderate、0 个 critical**。

关键项：

- `@fastify/static@8.3.0` 为直接生产依赖（`server/package.json:35`），命中多个路径穿越/路由守卫绕过公告，包括 `GHSA-83w8-p2f5-377r`、`GHSA-pr96-94w5-mx2h`、`GHSA-x428-ghpx-8j92`、`GHSA-8pvw-jcv7-9cmj`。npm 给出的可用修复版本为 `@fastify/static@11.0.0`，属于 semver major。
- Prisma 工具链相关告警涉及 `@prisma/config`、`deepmerge-ts`、`effect`，npm 给出的修复为 `prisma@7.10.1` 的 semver major 升级。

当前管理台静态目录配置没有启用目录列表，已进行的路径探测也未证明可直接利用，因此这里不把“运行时已被利用”写成已证实事实；但生产包不应保留高危依赖公告，尤其 `@fastify/static` 是直接暴露在 HTTP 文件服务路径上的组件。

证据：`audit\backend\evidence\npm-audit-prod-official-rerun2.log`、`audit\backend\evidence\npm-ls-rerun.log`、`audit\backend\evidence\static-path-probes.log`。

修复建议：升级 `@fastify/static`，评估 Prisma major 升级；升级后重新跑 `npm test`、登录集成和 `/admin/` 静态资源检查。

---

### BACK-06 [P3，代码级风险，未构造确定性竞态] 登录封禁检查与会话创建不是同一事务

`server/src/routes/auth.ts:45-106` 的顺序是：

1. 查询现有用户并检查 `banned`；
2. `upsert` 用户；
3. 再次检查 `user.banned`；
4. 调用 `createLauncherSession`。

如果管理员恰好在第 3 步之后、第 4 步之前封禁账号，可能出现“封禁已经写入、但本次登录仍创建会话”的窗口。后续 `/auth/me` 或刷新会撤销该会话，但登录响应可能短暂携带可用的 Minecraft token。

本次未构造出稳定复现的并发竞态，因此只列为代码级 P3，而不是已证实的生产攻击。建议把“检查封禁 + 创建会话”放进事务，或在创建会话后再次在同一事务内校验用户状态。

---

### BACK-07 [P3，升级部署注意事项] 忘记密码迁移只覆盖示例域名

`server/prisma/migrations/20261202160000_fix_forgot_password_path/migration.sql` 只把：

- `https://skin.example.com/auth/password`
- `http://skin.example.com/auth/password`

替换为 `/auth/forgot`。已经在旧版本中使用自定义域名配置 `/auth/password` 的部署，升级后仍可能保留旧路径。

新数据库 seed 正确，当前默认值为 `/auth/forgot`。建议迁移按 pathname 做通用替换，或在管理台保存配置时显式校验/迁移。

---

### BACK-08 [P3，资源上限不完整] Yggdrasil 响应在 chunked 场景下仍可能被完整读入内存

`server/src/services/yggdrasil.ts:455-463` 在有 `content-length` 时检查 2MB 上限，但随后直接 `await response.text()`，只在读取完成后 `.slice()`。如果上游用 chunked 编码且不提供 `content-length`，完整响应会先进入内存。

独立探针 `audit\backend\chunked-response-probe.ts` 向本地上游发送 5,242,896 字节、无 `Content-Length` 的 chunked JSON；后端最终返回 `502 SKIN_SITE_INVALID_RESPONSE`，但本次进程 RSS 增加约 41,144,320 字节（约 39.2 MiB），说明大响应确实先被完整读入后才被拒绝。详见 `audit\backend\evidence\chunked-response-probe.log`。建议改为流式读取并在超过上限时立即 abort。

---

### BACK-09 [P3，可运维性/资源风险] 公开端点未统一限流，头像缓存上限偏高

`server/src/app.ts:112-126` 注册 rate-limit 时使用 `global: false`，只有玩家登录/刷新/登出和管理员登录等少数路由显式配置了 `rateLimit`。`server/src/routes/public.ts` 的 bootstrap、status、announcements、avatar 没有路由级限流。

其中头像代理尤其值得注意：攻击者可制造大量不同 UUID 的请求，触发向外部头像源请求；`server/src/routes/public.ts:170-179` 的缓存最多 500 项，每项最高 2MB，理论上可占用约 1GB 进程内存。

建议对公开端点增加统一或路由级限流，并限制头像缓存总字节数而不只是条目数。

---

## 四、需求映射与跨端阻断项

### 4.1 后端已经提供的契约

- 外置登录：bootstrap 固定返回 `auth.mode = "yggdrasil"`、`offlineLoginAllowed = false`；登录、刷新、登出 API 不使用本地密码。
- 注册/邮箱验证：后端只提供 `registrationUrl` 和 `emailVerification.managedBy = "skin-site"`，不实现本地注册/邮件发送。实际注册与邮箱验证必须在 Blessing Skin/littlesk 皮肤站完成（`server/src/services/settings.ts:85-98`）。
- Java/内存/版本选择：后端提供 `defaultVersion`、`gameVersion`、`loaderVersion`、`minMemoryMb`、`maxMemoryMb`、`defaultMemoryMb`、`recommendedJavaMajor`（`server/src/services/settings.ts:100-108`），但不会扫描玩家 `.minecraft`、不会枚举本机 Java、不会拼装 JVM 参数；这些属于启动器端职责。
- 强制直连：后端默认返回 `autoConnect=true`、`forceExitOnEsc=true`、`allowMultiplayerScreen=false`，但管理员后台可以修改，且后端无法强制 Minecraft 客户端进程行为。启动器必须真正执行这些字段。

### 4.2 启动器端已知风险（跨端，不是后端 API 的证明）

独立启动器审计的复现证据 `audit\launcher\evidence\repros.log` 显示：

- 启动器的 bootstrap 归一化会丢弃 `forceExitOnEsc` 和 `allowMultiplayerScreen` 字段，只保留了部分 `forceConnect` 信息。
- 启动器 fallback 测试仍出现 `/auth/password` 旧路径期望（参见 `audit\launcher\repros\product-repros.test.ts` 与 `audit\launcher\evidence\repros.log`）。

这意味着：**即使后端正确下发强制直连和找回密码页面，启动器当前实现也可能无法实现用户要求的“ESC 返回启动器、不能返回普通多人游戏界面、注册/找回密码正确跳转”。** 这是最终产品验收的独立阻断项，不能只修后端。

另外，发行版启动器不能允许玩家把认证中心/后端地址改成任意值；否则玩家可能被诱导连接到恶意 Yggdrasil 站点并泄露皮肤站密码。后端会把管理员配置下发给启动器，但地址锁定必须由启动器端实现。

### 4.3 皮肤站注册/邮箱验证的边界

用户需求中的“支持在启动器注册账户、验证邮箱”不是由本仓库后端本地完成的。后端的设计是：

- 启动器打开皮肤站注册页；
- 皮肤站负责账号、密码、邮箱验证和 SMTP；
- 后端只负责把皮肤站的 Yggdrasil 认证结果桥接成启动器会话。

这对自建 Blessing Skin/littlesk 是合理方案，但必须在上线前用真实皮肤站做一次端到端验证；本报告只使用 Mock Yggdrasil，无法证明真实皮肤站插件、邮箱验证策略和多角色行为与本后端完全一致。

### 4.4 本次审计未覆盖

- 真实 Blessing Skin/littlesk 的网络、版本差异、插件策略和 SMTP 邮件实际送达。
- 启动器 Electron/UI 全流程、Java 运行时、实际 Minecraft 启动和 Windows exe 安装包。
- 长时间压测、SQLite 多进程并发、备份文件恢复演练。
- 管理台各页面的完整人工点击回归；本次仅独立验证登录页渲染，后台操作通过 HTTP 集成验证。

---

## 五、上线前修复清单

按优先级执行：

1. **BACK-01**：生产环境强制 HTTPS；如保留内网 HTTP，必须显式开发开关。
2. **BACK-02**：实现管理员 JWT 服务端撤销/黑名单，登出后旧 token 立即失效。
3. **BACK-03**：头像代理禁止私网/回环地址、禁止自动跟随重定向、限制 MIME 和流式大小。
4. **BACK-04**：所有数值环境变量严格解析，非法值启动失败。
5. **BACK-05**：升级 `@fastify/static`，评估 Prisma major 升级并复测。
6. 将后端绑定到 `127.0.0.1`，由 Nginx 终止 TLS；设置 `TRUST_PROXY=127.0.0.1`。
7. 使用真实 Blessing Skin/littlesk 配置 `yggdrasilBaseUrl`、`skinSiteUrl`、`registrationUrl`、`forgotPasswordUrl`，验证注册、邮箱验证、登录、刷新、找回密码。
8. 把 `serverHost` 从默认 `127.0.0.1` 改为真实初芽服务器地址，并验证 `/api/v1/public/status`。
9. 联调启动器：确认 `forceExitOnEsc`、`allowMultiplayerScreen`、注册/找回密码和 `.minecraft` 版本/Java/内存逻辑。
10. 为游戏服增加白名单/插件级封禁联动；后端封禁只能保证启动器会话和后续刷新被切断，不能替代已进入游戏客户端的实时踢出。
11. 修改 `JWT_SECRET` 前注意：`sessionPepper` 由 `JWT_SECRET` 派生（`server/src/env.ts:136-139`），轮换 JWT_SECRET 不仅会使管理员 JWT 失效，也会使已有玩家会话 hash 不再匹配；README 第 98 行当前只提到管理员 JWT，建议补充“所有玩家需重新登录”的运维说明。
12. 为 BACK-01/02/03/04 增加回归测试：生产 HTTP 拒绝、登出后 JWT 返回 401、私网/重定向头像拒绝、非法数值环境变量启动失败。

---

## 六、证据索引

| 证据 | 路径 |
| --- | --- |
| 服务端类型检查 | `audit\backend\evidence\typecheck-server-rerun.log` |
| 管理台类型检查 | `audit\backend\evidence\typecheck-admin-rerun.log` |
| 单测 43/43 | `audit\backend\evidence\unit-tests-rerun.log` |
| 构建 | `audit\backend\evidence\build-rerun.log` |
| 隔离迁移 | `audit\backend\evidence\migrate-isolated.log` |
| 隔离 seed | `audit\backend\evidence\seed-isolated.log` |
| 迁移状态 | `audit\backend\evidence\migrate-status-rerun.log` |
| 33 项 HTTP 集成 | `audit\backend\evidence\integration-rerun.log` |
| 安全探针结果 | `audit\backend\evidence\security-probes.log` |
| bootstrap 字段样例 | `audit\backend\evidence\bootstrap-selected-fields.json` |
| 依赖审计 | `audit\backend\evidence\npm-audit-prod-official-rerun2.log` |
| 已安装依赖 | `audit\backend\evidence\npm-ls-rerun.log` |
| Yggdrasil chunked 响应探针 | `audit\backend\evidence\chunked-response-probe.log` |
| 生产弱密钥拒绝启动 | `audit\backend\evidence\prod-weak-secret.log` |
| 静态路径穿越探测 | `audit\backend\evidence\static-path-probes.log` |
| 管理台独立截图 | `audit\backend\evidence\admin-login-independent.png` |
| 审计 Mock | `audit\backend\mock-yggdrasil.mjs` |
| 审计 HTTP 集成脚本 | `audit\backend\integration-audit.mjs` |
| 审计安全探针脚本 | `audit\backend\security-probes.mjs` |
| Yggdrasil chunked 探针脚本 | `audit\backend\chunked-response-probe.ts` |

### 关键源码位置

- 生产 URL 校验：`server/src/lib/validation.ts:3-9`、`server/src/lib/validation.ts:46-56`
- 管理员 JWT 登出：`server/src/routes/admin.ts:95-114`、`server/src/routes/admin.ts:234-237`
- 管理员 JWT 配置：`server/src/app.ts:128-136`
- 头像代理：`server/src/routes/public.ts:120-188`
- 非法数值环境变量：`server/src/env.ts:128-135`
- 登录封禁检查与会话创建：`server/src/routes/auth.ts:45-106`
- Yggdrasil 响应大小限制：`server/src/services/yggdrasil.ts:455-463`
- 迁移硬编码：`server/prisma/migrations/20261202160000_fix_forgot_password_path/migration.sql`
- 启动器契约：`server/src/services/settings.ts:60-108`
- 静态文件服务与 CSP：`server/src/app.ts:83-100`、`server/src/app.ts:170-180`

---

## 七、最终判定

| 维度 | 结论 |
| --- | --- |
| 后端基础功能 | **通过（Mock 集成）** |
| 构建、迁移、单测 | **通过** |
| 外置登录桥接 | **通过 Mock 验证，待真实皮肤站联调** |
| 生产安全基线 | **不通过** |
| 强制直连产品要求 | **后端有字段，但启动器端未证明执行；跨端阻断** |
| 注册/邮箱验证 | **皮肤站负责，必须做真实端到端验收** |
| 总体交付 | **不可直接生产交付；修复 P1/P2 后重新审计** |

本次审计未发现需要立即下线的 P0 级远程代码执行或未授权数据库读取；但 BACK-01 与 BACK-02 属于认证链路上的发布阻断问题，不能因为“测试全绿”而跳过。
