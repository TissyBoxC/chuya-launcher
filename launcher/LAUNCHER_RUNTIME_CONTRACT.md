# 启动器运行时契约

本文档记录启动器与发行打包、后端 bootstrap、companion-mod 之间的稳定契约。修改任何一项都必须同步更新对应组件和测试。

## 1. 认证中心地址（只读）

### 开发模式

- 优先读取环境变量 `CHUYA_BACKEND_URL`。
- 未设置时使用当前部署地址 `https://launcher.103-79-184-61.sslip.io`。
- `CHUYA_DEMO=1` 或 `--demo` 启用演示后端（仅开发构建）。

### 打包模式

只读取安装目录下的：

```text
<安装目录>\resources\config\launcher.json
```

文件格式必须严格为：

```json
{
  "backendUrl": "https://launcher.103-79-184-61.sslip.io",
  "environment": "production"
}
```

仓库内保留了一份当前部署的默认文件（`resources/config/launcher.json`），用于 `npm run package`
和 `npm run package:dir` 直接生成可用目录包；正式发版时 `build-release.ps1` 会用
`-BackendUrl` 提供的地址覆盖它。

规则：

- 生产打包模式 `backendUrl` 必须是完整的 `https://` 地址；只有非打包开发模式允许 `http://`（可用 `CHUYA_BACKEND_URL=http://127.0.0.1:8787` 指向本地后端）。
- 配置文件允许带 UTF-8 BOM（兼容 Windows PowerShell 5.1 的 `Set-Content -Encoding UTF8`）；启动器读取时会先剥离 BOM。
- 禁止用户名、密码、查询参数、锚点。
- `environment` 必须为 `production`。
- 禁止 `localhost`、`*.localhost`、`127.x`、`0.0.0.0`、`::`、`::1` 等回环/未指定地址。
- 文件缺失抛 `LAUNCHER_CONFIG_MISSING`；格式或内容非法抛 `LAUNCHER_CONFIG_INVALID`。
- 打包模式绝不回退到 localhost 或开发默认值。

`SettingsStore` 构造时注入该受管 URL。持久化设置中的 `backendUrl` 会被强制覆盖，`LauncherSettingsPatch` 不包含该字段，渲染层没有任何修改认证中心地址的入口。

### 发行打包

`scripts/build-release.ps1` 必须接收必填参数：

```powershell
-BackendUrl https://真实后端域名
```

脚本在 electron-builder 运行前生成 `resources/config/launcher.json`，`package.json` 的 `build.extraResources` 将其映射为 `resources/config/launcher.json`。打包结束后脚本会恢复构建前已有的配置文件（若原本不存在才删除）；安装包内的副本必须保留。

## 2. 后台启动策略

`GET /api/v1/public/bootstrap` 的 `data.server` 和 `data.launcher` 均支持以下布尔字段：

```json
{
  "autoConnect": true,
  "forceExitOnEsc": true,
  "allowMultiplayerScreen": false
}
```

启动器会将这些字段翻译为 JVM 系统属性：

| 后台字段 | JVM 参数 |
| --- | --- |
| `autoConnect` | `-Dchuya.forceConnect=<true/false>` |
| `autoConnect` | `-Dchuya.autoReconnect=<true/false>` |
| `forceExitOnEsc` | `-Dchuya.exitOnPause=<true/false>` |
| `allowMultiplayerScreen` | `-Dchuya.allowMultiplayerScreen=<true/false>` |

启动器不再向游戏进程注入 `--quickPlayMultiplayer`。直接进服由 `companion-mod` 读取上述属性并执行，
这样同一个启动器也可以启动未安装守护模组的任意版本。

版本 JSON 中已有的全部 `--quickPlay*`（含 `--quickPlayXxx=value`）、`--server`
及其 `=` 形式参数都会先被移除，防止旧整合包参数绕过守护模组策略。

### companion-mod 契约

`companion-mod` 必须读取并执行：

- `chuya.forceConnect`：标题页是否立即发起初始直连。
- `chuya.autoReconnect`：断线后是否自动重连。
- `chuya.exitOnPause`：游戏中按 ESC 时是否直接退出客户端并返回启动器。
- `chuya.allowMultiplayerScreen`：是否允许打开多人游戏界面。

启动器把后台 `autoConnect` 同时映射到 `forceConnect` 和 `autoReconnect`，两者当前保持
同一策略。companion 仍允许后续拆分：直接启动和断线重试不再相互依赖。

如果后台未下发这些字段，启动器使用安全默认值：`autoConnect=true`、
`forceExitOnEsc=true`、`allowMultiplayerScreen=false`。

### 行为矩阵（companion 修复后）

| 组合 | 初始直连 | 断线重试 | 多人菜单 | ConnectScreen ESC | 暂停 ESC |
| --- | --- | --- | --- | --- | --- |
| `autoConnect=true`, `forceExitOnEsc=true`, `allowMultiplayer=false` | 是 | 是 | 拦截 | 停止客户端 | 停止客户端 |
| `autoReconnect=false`, `allowMultiplayer=false` | 按 forceConnect | 否 | 拦截 | 停止客户端 | 按 exitOnPause |
| `autoReconnect=false`, `allowMultiplayer=true` | 按 forceConnect | 否 | 允许 | 按 allowMultiplayer | 按 exitOnPause |

断线且 `autoReconnect=false`、`allowMultiplayerScreen=false` 时，companion 显示不可关闭
的重连页；玩家按 ESC 退出客户端并返回启动器，不会退回标题页或多人菜单。

### 后备配置禁止启动

当后端不可达时，主进程会生成 `source: "fallback"` 的本地 bootstrap。非演示模式下：

- `handleLaunch` 直接抛 `BACKEND_UNAVAILABLE`，不启动游戏。
- 首页启动按钮禁用并提示“认证中心配置未加载，已拒绝启动”。
- 渲染层 `appStore.launch()` 同样拒绝。

这保证不会使用 `127.0.0.1:25565` 等后备服务器地址进入游戏，也不存在离线登录路径。

## 3. 外置登录（Yggdrasil / Blessing Skin）

- 启动器通过后台 bootstrap 的 `data.auth.yggdrasilBaseUrl` 获取皮肤站 Yggdrasil 根地址。
- 启动参数注入 `-javaagent:authlib-injector.jar=<yggdrasilBaseUrl>`。
- 登录、注册、忘记密码、账户中心均打开后台配置的皮肤站地址。
- 启动器自身只实现外置登录，不提供离线用户名登录。
- 注册默认路径为 `/auth/register`，找回密码默认路径为 `/auth/forgot`；相对路径会基于 `skinSiteUrl` 解析后在隔离窗口打开。
- 支持从 Blessing Skin 用户中心拖动“外置登录”按钮到启动器窗口。按钮 payload 必须为
  `authlib-injector:yggdrasil-server:<url>`，启动器只接受 HTTPS 且与当前认证中心配置一致（或皮肤站同源
  `/api/yggdrasil`）的地址；拖入其他域名会被拒绝，且不会把密码发送到拖入地址。
- 登录成功后会读取 Yggdrasil `selectedProfile` / `availableProfiles`。单角色自动选中；多角色会在登录页弹窗选择，
  选中的角色 UUID 会作为启动器会话与 authlib-injector 使用的角色身份。

## 4. 启动输入边界

渲染层 `LaunchInput` 只包含：

- `versionId`：必须是当前已扫描版本白名单中的目录名。
- `memoryMb`：有限数值，且位于后台 `minMemoryMb` 与 `maxMemoryMb` 之间。

主进程不信任渲染层传入的 Java 路径、服务器地址、端口、认证令牌或任意 JVM 参数；这些全部来自主进程设置或后台 bootstrap。版本 ID 会拒绝 `../`、绝对路径、反斜杠和非法字符。

## 5. 游戏载荷

`resources/game/.minecraft` 首次启动时注入到 `%APPDATA%\ChuyaLauncher\game\.minecraft`，详细策略见 `PAYLOAD_POLICY.md`。marker 版本为 3，按 SHA-256 清单校验源和目标文件，保护玩家数据不被覆盖。
