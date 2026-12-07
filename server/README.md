# 初芽启动器后端

初芽启动器后端负责三件事：

1. 向启动器下发服务器地址、整合包版本、Java/内存建议、维护状态和公告。
2. 把启动器登录请求桥接到自建皮肤站的 Yggdrasil API，全程禁止离线登录。
3. 提供管理台，用于维护公告、查看玩家、封禁账号、吊销登录会话和审计管理员动作。

本项目不保存玩家密码，不下载 Minecraft 游戏资源，也不提供离线账号入口。

## 目录

```text
server/
├─ admin/          管理台 React 源码
├─ public/admin/   构建后的管理台静态文件
├─ prisma/         SQLite 数据模型、迁移和初始化脚本
├─ scripts/        密钥生成、SQLite 备份、数据库文件检查
├─ src/            Fastify API
├─ tests/          Vitest 接口与安全测试
└─ deploy/         systemd 与 Nginx 示例
```

## 运行要求

- Node.js 22 或更高版本
- npm 10 或更高版本
- 可被后端访问的自建 Blessing Skin / littlesk Yggdrasil API
- 生产环境必须通过 HTTPS 反向代理对外提供服务；管理台配置的 Yggdrasil、
  注册、找回密码、头像地址也必须是 HTTPS

## 快速启动

```powershell
cd D:\service\服务器mods\sproutlancher\server
npm ci
Copy-Item .env.example .env
npm run secrets
```

`npm run secrets` 会生成：

- `JWT_SECRET`
- `TOKEN_ENCRYPTION_KEY`
- 随机管理员密码
- 对应 bcrypt 的 `ADMIN_PASSWORD_HASH`

把生成结果写入 `.env`。开发环境可保留 `ADMIN_PASSWORD` 明文；生产环境应优先使用
`ADMIN_PASSWORD_HASH`，首次登录后可从 `.env` 删除 `ADMIN_PASSWORD`。

开发环境初始化：

```powershell
npm run db:setup
npm run dev
```

生产环境构建与迁移：

```powershell
# Windows 上如果后端正在运行，先停止对应服务，否则 Prisma 引擎 DLL 会被占用。
npm run build
npm run db:migrate
npm start
```

`npm run db:migrate` 会按顺序应用当前 6 段迁移：

```text
20261202120000_init
20261202160000_fix_forgot_password_path
20261203030000_admin_jwt_revocation
20261203031000_generalize_forgot_password_path
20261203120000_fix_forgot_password_edges
20261203150000_chuya_production_defaults
```

最后两段会把任意自定义域名下的旧 `.../auth/password` 统一改为
`.../auth/forgot`，并修复尾斜杠、query、fragment 等 pathname 边界，适用于从旧版本
升级的部署。

默认管理台地址：`http://127.0.0.1:3000/admin/`

健康检查：

```powershell
Invoke-RestMethod http://127.0.0.1:3000/healthz
Invoke-RestMethod http://127.0.0.1:3000/api/v1/health
```

## 环境变量

| 变量 | 必填 | 说明 |
| --- | --- | --- |
| `NODE_ENV` | 是 | `development`、`production` 或 `test` |
| `HOST` / `PORT` | 否 | 监听地址和端口，默认 `0.0.0.0:3000` |
| `DATABASE_URL` | 是 | SQLite 地址，默认 `file:./dev.db` |
| `JWT_SECRET` | 是 | 管理台 JWT 签名密钥，生产至少 32 字符 |
| `TOKEN_ENCRYPTION_KEY` | 是 | AES-256-GCM 加密皮肤站令牌的密钥 |
| `ADMIN_USERNAME` | 否 | 管理员用户名，默认 `admin` |
| `ADMIN_PASSWORD` | 二选一 | 开发用管理员密码 |
| `ADMIN_PASSWORD_HASH` | 二选一 | 生产推荐，bcrypt 哈希 |
| `ADMIN_JWT_EXPIRES_IN` | 否 | 管理台 JWT 时长，默认 `8h` |
| `SESSION_TTL_DAYS` | 否 | 启动器会话天数，1–90，默认 7 |
| `CORS_ORIGINS` | 否 | 额外允许跨域的管理台来源，逗号分隔 |
| `PUBLIC_BASE_URL` | 否 | 对外公开地址，用于部署日志和文档 |
| `TRUST_PROXY` | 否 | Nginx 后建议设为 `127.0.0.1` |
| `REQUEST_TIMEOUT_MS` | 否 | 皮肤站请求超时，默认 15 秒 |
| `STATUS_CACHE_MS` | 否 | Minecraft 状态查询缓存，默认 15 秒 |
| `STATUS_ALLOW_PRIVATE_NETWORK` | 否 | 是否允许状态查询访问回环/私网地址；开发/测试默认 `true`，生产默认 `false` |
| `SERVICE_ALLOW_PRIVATE_NETWORK` | 否 | 是否允许 Yggdrasil/皮肤站/注册/找回密码/头像 URL 指向回环或私网；开发/测试默认 `true`，生产默认 `false` |
| `LOG_LEVEL` | 否 | Pino 日志级别，默认 `info` |

生产环境启动时会强制检查密钥和管理员密码。弱密钥、默认密码或长度不足会直接拒绝启动。
`PORT`、`SESSION_TTL_DAYS`、`REQUEST_TIMEOUT_MS`、`STATUS_CACHE_MS` 只接受十进制整数，
`ADMIN_JWT_EXPIRES_IN` 只接受 `30m`、`8h` 这类时长，`STATUS_ALLOW_PRIVATE_NETWORK`
只接受标准布尔值。任何非法值都会在启动阶段直接报错，不会出现“健康检查正常但登录不可用”。

生产环境启动时还会校验数据库中已保存的服务 URL：Yggdrasil、皮肤站、注册、找回密码和
头像地址只要出现明文 HTTP、内嵌凭据或非 HTTP(S) 协议，就会拒绝启动。管理台保存配置时
同样会二次校验并返回 `INSECURE_SERVICE_URL`。
生产环境还默认拒绝字面量回环、私网和保留地址（IPv4、IPv6、IPv4-mapped IPv6、NAT64）。
如果皮肤站只能通过内网访问，请显式设置 `SERVICE_ALLOW_PRIVATE_NETWORK=true`。

> 修改 `JWT_SECRET` 会使所有管理员 JWT 失效；修改 `TOKEN_ENCRYPTION_KEY` 会使已有启动器会话无法解密。
> 换密钥前先让玩家重新登录。

## Blessing Skin / Yggdrasil 配置

### 1. 皮肤站地址

在管理台“启动器配置 → 外置登录”中填写初芽当前地址：

- `Yggdrasil API 根地址`：`https://chuya.103-79-184-61.sslip.io/api/yggdrasil`
- `皮肤站主页`：`https://chuya.103-79-184-61.sslip.io`
- `注册页面`：`https://chuya.103-79-184-61.sslip.io/auth/register`
- `忘记密码页面`：`https://chuya.103-79-184-61.sslip.io/auth/forgot`
- `头像地址模板`：`https://chuya.103-79-184-61.sslip.io/avatar/{username}`

这些值由 `prisma/seed.ts` 显式写入。即使数据库是从旧版
`skin.example.com` 占位配置升级而来，重新执行 `npm run db:seed` 也会覆盖成当前地址。
正式域名确定后，只需在管理台修改这组地址，不需要重新打包启动器。

后端会自己追加标准路径：

```text
POST {base}/authserver/authenticate
POST {base}/authserver/refresh
POST {base}/authserver/validate
POST {base}/authserver/invalidate
```

也兼容误填为 `.../authserver` 或 `.../sessionserver` 的地址。

### 2. 必须创建 Minecraft 角色

玩家只有在皮肤站中拥有 Minecraft 角色后，Yggdrasil 才会返回
`selectedProfile`。没有角色时登录会返回：

```text
MC_PROFILE_REQUIRED
该皮肤站账号尚未创建 Minecraft 角色，请先在皮肤站创建角色后再登录。
```

同一个皮肤站账号拥有多个角色时，请把登录框中的“皮肤站账号”填写为要进入游戏的
**角色名**，而不是邮箱。后端会从皮肤站返回的角色列表中精确匹配该角色并绑定令牌；
如果使用邮箱登录多个角色，会返回 `MC_PROFILE_SELECTION_REQUIRED` 并提示改用角色名。

### 3. 注册与邮箱验证

初芽启动器不自行实现账号数据库，也不会伪造注册接口。账号注册和邮箱验证由
Blessing Skin 完成：

1. 在 Blessing Skin 管理页开启注册。
2. 配置 SMTP，并开启邮箱验证。
3. 确认未验证邮箱的账号不能创建 Minecraft 角色或不能通过 Yggdrasil 登录。
4. 把皮肤站注册页和找回密码页填入初芽管理台。
5. 在启动器内点击“注册初芽通行证”，在隔离窗口完成注册和邮箱验证。

这样玩家密码只进入皮肤站认证流程，不会写入初芽数据库。启动器侧的“记住登录”
只保存加密后的启动器会话，不保存明文密码。

### 4. authlib-injector

启动器用同一 `Yggdrasil API 根地址` 注入 authlib-injector。该地址必须同时满足：

- 后端服务器可以访问
- 玩家电脑可以访问
- 生产环境使用 HTTPS；只有开发/测试且显式允许时才可使用 localhost HTTP
- 不能被 CDN/登录页拦截，必须直接返回 Yggdrasil JSON

Blessing Skin 的 Yggdrasil Connect 插件会在用户中心提供可拖拽按钮，拖拽内容格式为：

```text
authlib-injector:yggdrasil-server:<encodeURIComponent(Yggdrasil 根地址)>
```

初芽启动器支持把该按钮直接拖入窗口。启动器只会接受与后端 bootstrap 配置一致
（或同一皮肤站 origin 且路径为 `/api/yggdrasil`）的 HTTPS 地址，避免把皮肤站
密码发送到未知服务器。

## 登录与会话安全

- 不存在离线登录 API，公开配置明确返回 `offlineLoginAllowed: false`。
- 登录 UUID、角色和 accessToken 只接受皮肤站响应，不信任客户端上传值。
- 启动器会话令牌是 32 字节随机值；数据库只保存 HMAC-SHA256 哈希。
- 皮肤站 accessToken/clientToken 使用 AES-256-GCM 加密后入库。
- 刷新时会再次访问皮肤站；被封禁或过期的账号无法继续启动。
- 管理台可以查看、单个吊销或按玩家批量吊销启动器会话。
- 管理员 JWT 使用数据库 `AdminSession` 记录 `jti` 哈希；点击“退出登录”会在服务端立即撤销，
  旧 JWT 复用返回 `401 ADMIN_SESSION_REVOKED`，重启后仍然失效。
- 吊销和封禁会尽力调用皮肤站 `invalidate`；皮肤站暂时不可达时，本地会话仍会立即失效。
- 认证和管理接口返回 `Cache-Control: no-store`。
- 生产日志默认隐藏 `Authorization`、Cookie 和 `Set-Cookie`。

### 网络资源访问边界

- 头像代理只允许 `image/png`、`image/jpeg`、`image/webp`，流式读取上限 2 MB，
  缓存总字节上限 64 MB；生产环境拒绝回环、私网、链路本地和保留地址。
- 头像重定向逐跳重新校验，禁止跳转到非 HTTP(S) 协议或内网地址。
- `/api/v1/public/status` 的 Minecraft 状态查询在生产环境默认拒绝回环/私网目标，
  避免该端点成为内网端口探测器；如服务器只能内网访问，请显式设置
  `STATUS_ALLOW_PRIVATE_NETWORK=true`，并确保 `serverHost` 指向可信地址。
- Yggdrasil、皮肤站、注册、找回密码和头像服务 URL 在生产环境默认拒绝字面量回环/私网/保留地址；
  如确实自建内网皮肤站，请显式设置 `SERVICE_ALLOW_PRIVATE_NETWORK=true`。
- 公开 bootstrap、status、announcements、avatar 以及 `/healthz`、`/api/v1/health` 均有按来源限流。

### 关于游戏服务器封禁

初芽后端封禁会立即切断启动器会话，并尽力注销皮肤站令牌。若要在已进入游戏的客户端上
做到即时踢出，还需要 Minecraft 服务端插件/白名单与皮肤站或初芽后端账号状态联动。
这不是本启动器后端单独能够替代的服务端能力。

## 管理台

功能页面：

- 总览：玩家、活跃会话、封禁数、公告数、服务器状态、七日登录曲线。
- 公告：新建、编辑、置顶、发布/下线、删除。
- 玩家：搜索、查看登录次数、封禁/解封。
- 登录会话：按状态筛选、搜索玩家、查看客户端版本、单个吊销。
- 启动器配置：服务器、外置登录、Java/内存、强制直连、维护模式。
- 审计日志：管理员登录、配置变更、公告操作、封禁、会话吊销。

修改配置后，启动器下次拉取 `/api/v1/public/bootstrap` 即生效，不需要重新打包安装器。

## 生产部署

### 反向代理

参考 `deploy/nginx.conf.example`。关键点：

- 只暴露 HTTPS。
- 后端建议监听 `127.0.0.1:3000`，由 Nginx 反代。
- 设置 `TRUST_PROXY=127.0.0.1`，确保限流和审计拿到真实 IP。
- 管理台与 API 建议同域；非同域时把完整来源写入 `CORS_ORIGINS`。

### Linux systemd

参考 `deploy/chuya-launcher-server.service`：

```bash
sudo useradd --system --home /opt/chuya-launcher --shell /usr/sbin/nologin chuya
sudo mkdir -p /opt/chuya-launcher/server
sudo chown -R chuya:chuya /opt/chuya-launcher
sudo cp deploy/chuya-launcher-server.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now chuya-launcher-server
sudo journalctl -u chuya-launcher-server -f
```

### Windows 服务

可以用 NSSM 或“任务计划程序”把以下命令注册为开机服务：

```powershell
node D:\service\服务器mods\sproutlancher\server\dist\index.js
```

工作目录必须设置为 `server` 目录，否则 `.env` 和 SQLite 相对路径会不正确。
使用 NSSM 的示例：

```powershell
nssm install ChuyaLauncherServer "C:\Program Files\nodejs\node.exe" "D:\service\服务器mods\sproutlancher\server\dist\index.js"
nssm set ChuyaLauncherServer AppDirectory "D:\service\服务器mods\sproutlancher\server"
nssm set ChuyaLauncherServer AppStdout "D:\service\服务器mods\sproutlancher\server\logs\server.log"
nssm set ChuyaLauncherServer AppStderr "D:\service\服务器mods\sproutlancher\server\logs\server-error.log"
nssm start ChuyaLauncherServer
```

### SQLite 备份

在线热备份：

```powershell
npm run db:backup
```

备份写入 `server/backups/chuya-backup-时间戳.db`，使用 SQLite `VACUUM INTO`，不需要停服。
建议同时把 `.env` 和上传的公告图片/品牌素材纳入受控备份。

恢复时停止服务，把备份文件替换回 `prisma/dev.db`（或 `.env` 中配置的数据库路径），然后启动。

## 构建、测试与验收

```powershell
npm run typecheck
npm test
npm run build
```

当前测试覆盖：

- 公开 bootstrap 明确禁止离线登录
- 公告为空时使用管理台兜底文案
- 服务器状态在线/离线
- 状态查询生产环境 SSRF 防护（回环/私网/SRV 目标）
- Yggdrasil authenticate/refresh/validate/invalidate
- `/authserver`、`/sessionserver` 前缀兼容
- 单角色自动登录、多角色 409 `availableProfiles`、`profileId`/`profileName` 重试绑定
- 缺少角色、错误密码、邮箱未验证、204 空响应
- 生产默认地址与 seed 幂等覆盖旧占位值
- 会话令牌与皮肤站令牌加密
- 会话过期、封禁、刷新和吊销
- 管理员登出服务端撤销 JWT、重启后仍失效
- 管理台会话查看/撤销、批量撤销、封禁联动
- 配置校验、公告 CRUD、审计
- CORS 拒绝未知来源
- 认证响应禁止缓存
- 严格数值/布尔环境变量解析
- 头像代理私网、重定向、MIME 与大小限制

当前验收基线：8 个测试文件、116 项测试全部通过；生产构建成功；`npm audit --omit=dev`
与全量 `npm audit` 均为 0 漏洞；四段迁移在全新 SQLite 与模拟老库上均验证通过。
完整记录见 `PROOF-assets/backend-verification.md` 与 `PROOF-assets/security-hardening.md`。

### 手工冒烟测试

启动服务后：

```powershell
$bootstrap = Invoke-RestMethod http://127.0.0.1:3000/api/v1/public/bootstrap
$bootstrap.data.auth.offlineLoginAllowed  # 必须为 False
$bootstrap.data.server.address

$body = @{ username = "admin"; password = "你的管理员密码" } | ConvertTo-Json
$login = Invoke-RestMethod -Method Post -Uri http://127.0.0.1:3000/api/v1/admin/login `
  -ContentType "application/json" -Body $body
$headers = @{ Authorization = "Bearer $($login.data.token)" }
Invoke-RestMethod -Headers $headers http://127.0.0.1:3000/api/v1/admin/sessions
Invoke-RestMethod -Headers $headers http://127.0.0.1:3000/api/v1/admin/config
```

## API 摘要

公开：

```text
GET  /healthz
GET  /api/v1/health
GET  /api/v1/public/bootstrap
GET  /api/v1/public/status
GET  /api/v1/public/announcements
GET  /api/v1/public/avatar/:uuid
```

玩家认证：

```text
POST /api/v1/auth/login
POST /api/v1/auth/refresh
POST /api/v1/auth/logout
GET  /api/v1/auth/me
```

管理台（Bearer JWT）：

```text
GET   /api/v1/admin/overview
GET   /api/v1/admin/config
PUT   /api/v1/admin/config
GET   /api/v1/admin/users
PATCH /api/v1/admin/users/:id/ban
GET   /api/v1/admin/sessions
POST  /api/v1/admin/sessions/:id/revoke
POST  /api/v1/admin/users/:id/sessions/revoke
GET   /api/v1/admin/announcements
POST  /api/v1/admin/announcements
PUT   /api/v1/admin/announcements/:id
DELETE /api/v1/admin/announcements/:id
GET   /api/v1/admin/audit
```

## 常见问题

**登录返回“尚未创建 Minecraft 角色”**

在 Blessing Skin 中为该账号创建角色，角色名必须符合 Minecraft 用户名规则。

**启动器显示认证中心不可达**

检查 `PUBLIC_BASE_URL`、HTTPS 证书、后端 `/api/v1/health`，以及启动器设置的 API 地址。
如果使用 Nginx，确认没有把 `/api/*` 改写成登录页。

**皮肤站登录成功但启动器无法进入服务器**

确认 `yggdrasilBaseUrl`、`authlib-injector.jar` 和 Minecraft 服务端 `online-mode` 配置一致。
服务端应使用皮肤站认证，而不是原版 Mojang 会话。

**管理台跨域失败**

同域部署无需配置 CORS。分离部署时把管理台完整来源写入 `CORS_ORIGINS`，不要填 `*`。

**想更换皮肤站**

在管理台修改 Yggdrasil、皮肤站、注册、找回密码和头像地址。启动器检测到认证中心变化后
会清除旧会话并要求重新登录。

---

本项目为初芽服务器私有项目。Minecraft 是 Mojang Synergies AB 的商标；本项目与 Mojang
或 Microsoft 无隶属关系。authlib-injector 遵循其自身开源许可证。
