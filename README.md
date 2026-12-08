<div align="center">

# 初芽启动器

**初芽 · 科技冒险整合包 Minecraft 启动器**

外置登录 · 皮肤站账号互通 · 任意版本启动 · 守护模组进服

[![CI](https://github.com/TissyBoxC/chuya-launcher/actions/workflows/ci.yml/badge.svg)](https://github.com/TissyBoxC/chuya-launcher/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/TissyBoxC/chuya-launcher?sort=semver)](https://github.com/TissyBoxC/chuya-launcher/releases)
![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11-0078D4)

</div>

---

## 项目简介

初芽启动器是为「初芽」设计的一套完整启动方案，保留皮肤站强制外置登录，同时支持启动任意完整的 Minecraft 版本，不提供离线登录。

玩家在皮肤站注册账号、验证邮箱、创建游戏角色，即可用同一个账号登录启动器，
选择 Java、分配内存、选择任意已配置版本后一键启动。服务器整合包中安装守护模组后，
启动器会把服务器地址与进服策略传给模组，由模组直接连接初芽服务器；其他版本可以正常启动。

守护模组启用时，进入游戏后没有「取消进服」和「返回主菜单」；ESC 直接回到启动器。

## 功能

| 模块 | 能力 |
| --- | --- |
| 账号 | Blessing Skin 外置登录（Yggdrasil）、邮箱验证、多角色选择、登录态持久化、皮肤站拖拽一键登录 |
| 启动 | 任意完整版本选择、按版本自动匹配 Java、内存分配、启动参数构建、原生库解压 |
| 进服 | 守护模组读取服务器配置后自动连接、ESC 返回启动器、掉线重连、禁止切换多人游戏界面 |
| 管理 | 管理员登录、玩家与会话管理、公告、审计日志、服务器状态、外置登录参数配置 |
| 界面 | 统一「深夜森林发光温室」主题：启动器、管理台、皮肤站 |

## 仓库结构

```text
chuya-launcher/
├── launcher/        Electron + React 启动器
├── server/          Fastify + Prisma 后端与管理台
├── skin-theme/      Blessing Skin 主题
├── companion-mod/   NeoForge 客户端守护模组
└── .github/         CI 与发版工作流
```

| 目录 | 技术栈 | 说明 |
| --- | --- | --- |
| `launcher/` | Electron 45 · React 19 · TypeScript · Vite | 主进程负责登录、会话、启动计划与游戏进程；渲染层只通过受限 IPC 通信 |
| `server/` | Fastify 5 · Prisma 6 · SQLite · React 管理台 | 启动器会话、Yggdrasil/OAuth 桥接、管理 API、审计 |
| `skin-theme/` | Twig · CSS · 原生 JS | Blessing Skin 视图与 `theme-chuya` 静态资源 |
| `companion-mod/` | Java 21 · NeoForge 21.1.268 | 客户端守护逻辑、断线重连界面与组合自检 |

## 快速开始

环境要求：Node.js 22+（推荐 24）、JDK 21、Windows 10/11。

### 启动器

```powershell
cd launcher
npm ci
npm run dev
```

常用命令：

```powershell
npm run typecheck      # 主进程 + 渲染层类型检查
npm test               # 单元测试
npm run build          # 无载荷构建，产物在 out/
npm run package        # 完整 NSIS 安装包，需要本地游戏载荷
```

> 游戏资源与 JRE 不进入 Git：`resources/game/.minecraft`、`resources/runtime`。
> 本地打包前用 `scripts/copy-game.ps1` 注入载荷，再执行 `npm run package`。

### 后端

```powershell
cd server
Copy-Item .env.example .env
npm ci
npm run db:setup
npm run dev
```

测试会自动初始化独立的测试数据库：

```powershell
npm test
```

生产部署参考 `server/deploy/`（systemd、Nginx、Blessing Skin 插件补丁）；
上线前务必替换 `JWT_SECRET`、`TOKEN_ENCRYPTION_KEY` 和管理员凭据。

### 皮肤站主题

把 `skin-theme/public/theme-chuya` 与 `skin-theme/views` 部署到 Blessing Skin 对应目录。
视图覆盖只包含初芽实际使用的页面，其余原版模板保持官方实现。

### 守护模组

```powershell
cd companion-mod
./gradlew build
```

`build` 会同时执行 `selfTest` 组合自检，产物位于 `build/libs/`。

服务器地址写在 `.minecraft/config/chuyaguard-common.toml` 的 `serverAddress`。
留空时整体回退启动器传入的 `-Dchuya.*`；填了地址则由配置文件全权决定。
连接失败原因分类、立即重连与 ESC 返回启动器的细节见 `companion-mod/README.md`。

## 架构

```text
┌──────────────┐   HTTPS    ┌──────────────┐  Yggdrasil/OAuth  ┌────────────────┐
│  启动器       │ ─────────▶ │  后端服务     │ ────────────────▶ │ Blessing Skin  │
│ (Electron)   │            │ (Fastify)    │                   │  + Janus       │
└──────┬───────┘            └──────┬───────┘                   └────────────────┘
       │ Java 进程                 │ SQLite
       ▼                           ▼
┌──────────────┐            ┌──────────────┐
│ Minecraft    │            │ 会话 / 配置   │
│ + 守护模组    │            │ 审计 / 公告   │
└──────────────┘            └──────────────┘
```

认证中心地址在开发模式来自 `CHUYA_BACKEND_URL`，在安装包中只读取
`resources/config/launcher.json`，渲染层无法修改，避免被引导到仿冒站点。

## 配置

| 位置 | 用途 |
| --- | --- |
| `launcher/resources/config/launcher.json` | 打包后的认证中心地址（生产只允许 HTTPS） |
| `launcher/src/shared/endpoints.ts` | 皮肤站、Yggdrasil、OAuth 与服务器地址的唯一来源 |
| `server/.env` | 后端密钥、数据库、管理员、CORS、超时等 |
| `companion-mod/gradle.properties` | 游戏版本、NeoForge 版本、模组元数据 |

## CI

| 工作流 | 触发 | 内容 |
| --- | --- | --- |
| `ci.yml` | push / PR | 启动器类型检查与测试、无载荷构建、后端类型检查与测试、管理台构建、守护模组编译与自检、Skin 主题检查 |
| `release.yml` | `v*` 标签或手动 | 校验版本、检查载荷、构建 NSIS 安装包与守护模组 JAR，上传为 Release 资产 |

守护模组依赖 NeoForge 重新编译 Minecraft 构件。CI 首次运行会从仓库的
`ci-toolchain` 预发布资产下载离线 Maven 镜像并缓存，随后配合
`.github/ci/companion-mirror.gradle` 完成依赖解析。镜像只包含构建期所需的
Maven 构件，不包含 Minecraft 客户端、服务端或整合包载荷；Minecraft 构件仍由
NeoFormRuntime 在构建时按官方来源获取。

完整安装包依赖受版权保护的整合包载荷与 JRE，因此默认只在发版工作流中构建；
需要从源码复现安装包时，先在 `launcher/resources` 注入载荷。`release.yml` 的
Windows 安装包 job 需要一台已注入载荷的 runner（推荐自托管 runner）；GitHub
托管 runner 不含这些文件，会以明确错误停止。守护模组与源码构建不受影响。

### 发版

推送 `v1.0.0` 形式的标签，或在 Actions 中手动运行 `Release` 并填写版本号，
即可触发发版。发布前请确认 `launcher/package.json` 版本与标签一致，并已注入
`launcher/resources/game/.minecraft` 与 `launcher/resources/runtime/win32-x64`。
`ci-toolchain` 预发布资产是 CI 的构建依赖，请勿删除。

## 安全

- 不提供离线登录，所有账号均来自皮肤站。
- 登录会话使用独立密钥，皮肤站令牌以 AES-256-GCM 加密存储。
- 管理台使用 bcrypt、JWT 撤销列表、登录限流与审计日志。
- 启动器启用 `contextIsolation`、`sandbox`、CSP 与渲染层 IPC 白名单。
- 已移除 Clark 专用 bundle/guard 启动闸门以支持任意版本；启动前仍校验认证配置、Java、
  游戏文件存在性与原生库解压结果，payload 注入由 `payload-materializer` 按文件哈希校验，
  并保留外置登录/authlib 校验。任意版本均可启动，但必须通过皮肤站外置登录。

发现安全问题请通过仓库私密漏洞报告渠道联系维护者，不要公开提交 Issue。

## 许可

本仓库源码公开，供学习、审查与协作使用；仓库未附带统一的开源许可证，默认保留所有权利。
整合包、JRE、游戏资源与品牌素材不随仓库分发。第三方组件遵循各自许可证，
声明见 `launcher/THIRD_PARTY_NOTICES.md`。
