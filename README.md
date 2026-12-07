# 初芽启动器

初芽服务器专用 Minecraft 启动器。项目由启动器、管理与外置登录后端、Blessing Skin 主题以及服务端守护模组组成。

## 目录

| 目录 | 说明 |
| --- | --- |
| `launcher/` | Electron + React + TypeScript 启动器，负责外置登录、角色校验、Java 选择、内存分配、版本选择与进服守护 |
| `server/` | Fastify + Prisma 后端，提供启动器账号会话、Blessing Skin/Yggdrasil 桥接与管理台 |
| `skin-theme/` | Blessing Skin 的「初芽」前端主题 |
| `companion-mod/` | NeoForge 客户端守护模组，负责进服约束与断线重连行为 |

## 快速开始

### 启动器

```powershell
cd launcher
npm ci
npm run dev
```

构建 Windows 安装包：

```powershell
npm run package
```

`resources/game/.minecraft` 与 `resources/runtime` 属于本地运行时载荷，不纳入 Git；发布前由 `scripts/copy-game.ps1` 等脚本注入。

### 后端

```powershell
cd server
Copy-Item .env.example .env
npm ci
npm run db:setup
npm run dev
```

生产部署参考 `server/deploy/`，并务必替换 `JWT_SECRET`、`TOKEN_ENCRYPTION_KEY` 与管理员凭据。

### 皮肤站主题

将 `skin-theme/public/theme-chuya` 与 `skin-theme/views` 按 Blessing Skin 主题结构部署；具体说明见 `skin-theme/FRONTEND-REPORT.md`。

### 守护模组

```powershell
cd companion-mod
./gradlew build
```

## 说明

- 本仓库为私有部署项目，不包含离线登录模式。
- `.env`、数据库、游戏资源、JDK 运行时、安装包与审计证据均由 `.gitignore` 排除。
- 后端与皮肤站地址目前使用 `sslip.io` 临时域名，后续替换正式域名时同步修改 `launcher/resources/config/launcher.json` 与服务端环境变量。
