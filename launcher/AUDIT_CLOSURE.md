# 初芽启动器 Round8E 历史审计关闭报告（已过时）

> 历史文档：本报告记录的 Clark 专用 payload / guard 强校验与安装版目录锁定已在
> “任意版本启动”更新中移除。当前启动器允许选择任意包含 `versions` 的 `.minecraft`，
> 仍强制皮肤站外置登录与游戏角色校验。Clark 专用 bundle/guard 启动闸门已删除；
> payload 注入仍由 `payload-materializer` 按文件哈希校验。请以 `README.md` 和当前源码为准。

> 当前状态（2026-12-08）：`GAME_ROOT_UNMANAGED`、`verifyServerBundle`、
> `verifyCompanionGuard`、`verifyServerLaunchPlan`、`isServerInstance` /
> `nonServerInstance` 均已从产品代码删除；`tests/bundle-integrity.test.ts` 与
> `tests/guard-integrity.test.ts` 也已删除。下文所有“已关闭”结论均为 Round8E 历史快照。
>
> 当前载荷 `chuyaguard-1.0.0.jar` 为 60,398 bytes /
> `E9A0706E6950FD1E7B29BCBB43D043EE97AF5508E6F166DF5A5601265A9150BF`，与
> `resources/game/payload.json` 的 `guardSha256` 一致；下文 guard 值为历史快照。

审计基线来自 `audit/launcher-closure/AUDIT_REPORT.md`（Round5 独立验收，19 项矩阵
及 AUD-01～AUD-11）、`launcher/.packaging/round6-independent-audit/security-repro.log`
（Round6 独立复审 4 项 FAIL）、Round8 独立需求审计，以及
`.packaging/round8-independent-audit/AUDIT_REPORT.md` 的 GUARD-BYPASS P2 /
RENDERER-ENV P3 / VERSION-BINDING-GUARD-BYPASS P2 / GAME-ROOT-SWAP-GUARD-BYPASS P2。
本报告只记录可复现的关闭状态；不把外部 E2E 或 server/companion 的代码变更冒领为
launcher_core 的成果。

## 1. 总结

Round8E 当时关闭了独立审计在 Round8D 上新增指出的 GAME-ROOT-SWAP-GUARD-BYPASS P2：
packaged 启动器现在只接受安装器管理的用户/安装包游戏目录，并在 spawn 前强校验 v3
payload marker、Clark.json / Clark.jar、guard 哈希与 NeoForge 启动计划。Round8D 的
版本绑定 P2、Round8C 的 guard 删除/替换 P2 与 packaged `ELECTRON_RENDERER_URL` P3
当时继续保持关闭。最终源码/构建冻结、真实载荷构建、安装、四次启动和卸载均已重跑。
以下为 Round8E 历史结果，不代表 2026-12-08 当前工作树：

- 源码：71 files / `b4e6a2a5284e3cae1e6e29f6661a58bd59dc51e19fdab6537d975e5e6c123257`
- 构建输入：32 files / `60fe8628c388f035284b710a983e7532d1b5f24261e69c924b1b1491f2674c67`
- payload：14,476 files / 2,183,990,225 bytes / 242 Clark mods
- guard（Round8E 历史值）：45,975 bytes / `38EBB30183B3EC7F689179A39F6624575E41C8DC6DB002E9D079F17CB16437A7`
- 安装器：1,995,624,004 bytes /
  `EF415BBB2FA6988F9DF63358672AAD3DFB9EE1F3CF79A474E0BBA70942B80FCB`
- blockmap：2,037,475 bytes /
  `F435D1045D2549101F853EB7EBCC9DB5234E1FDD97CC4A4A3C15126BA5158BA2`
- 安装验收：101 checks / 0 failures
- 构建内测试：20 files / 152 tests passed（含真实 2.18 GB 载荷）
- 默认单测：19 files passed / 1 skipped；150 tests passed / 2 skipped
- guard/bundle/root 定向测试：25/25；guard integrity：14/14
- PowerShell 回归：host 46/46、installer evidence 4/4、payload-log evidence 9/9、XMP 11/11
- 显式 fail-closed：伪造根目录、同大小篡改 Clark.json/Clark.jar、Vanilla 计划均
  `SERVER_BUNDLE_INTEGRITY_FAILED`，spawnCalls=0

## 2. Round8E 历史新增关闭项（相关闸门已移除）

> 下表仅记录 Round8E 当时状态。`GAME_ROOT_UNMANAGED`、`verifyServerBundle`、
> `verifyCompanionGuard`、`verifyServerLaunchPlan` 及对应测试已从当前工作树删除，
> 不再是当前启动行为。

| 审计项 | 严重度 | 状态 | 证据 |
| --- | --- | --- | --- |
| GAME-ROOT-SWAP-GUARD-BYPASS：伪造 Clark 目录 + 真实 guard 仍可 Vanilla 启动 | P2（需求完整性） | **CLOSED** | `isManagedGameRoot()` 只接受安装器管理的 user/bundled 根目录；packaged bootstrap 忽略非管理配置，`updateSettings`/`chooseGameDirectory`/`gameScanVersions`/launch 均以 `GAME_ROOT_UNMANAGED` 拒绝；`verifyServerBundle()` 强校验 v3 marker、Clark.json、Clark.jar 与 guard 哈希；`verifyServerLaunchPlan()` 拒绝 Vanilla；调用顺序 bundle → guard → plan → spawn；`tests/game-root-policy.test.ts` 6 项、`tests/bundle-integrity.test.ts` 13 项、`tests/electron-hardening.test.ts` 顺序断言；`test-results/round8e-hardening-proof.log` |
| VERSION-BINDING-GUARD-BYPASS：选择 `1.21.1` / `neoforge-21.1.268` 绕过 guard（Round8D 保持） | P2（需求完整性） | **CLOSED** | `verifyCompanionGuard(gameRoot, resourceRoot, versionId)` 用 `payload.guardJar` 的 `segments[1]`（Clark）绑定版本；`handleLaunch()` 在 `gameRunner.start` 前传入 `requestedVersionId`；两个非 Clark 版本均在 spawn 前抛 `GUARD_INTEGRITY_FAILED`；设置页/首页禁用非服务器实例并显示 `（非初芽服务器实例）` |
| GUARD-BYPASS：初始化后删除/替换 guard 仍可启动（Round8C 保持） | P2（需求完整性） | **CLOSED** | `verifyCompanionGuard()` 在 `handleLaunch()` 的 `gameRunner.start(plan, ...)` 前校验 payload 路径、SHA-256 与单副本；`tests/guard-integrity.test.ts` 14/14 覆盖版本接受/拒绝、合法、缺失、篡改、重复、绝对/`..`/反斜杠与畸形 payload；`tests/electron-hardening.test.ts` 断言调用顺序 |
| RENDERER-ENV：packaged 仍读取 `ELECTRON_RENDERER_URL` | P3 | **CLOSED** | `rendererUrl = !app.isPackaged ? process.env.ELECTRON_RENDERER_URL : undefined`；`devServerUrl` 与 `loadURL` 共用该值；最终安装器内 `out/main/index.js` 独立提取复核 |
| CAPTURE-HOOK：`CHUYA_CAPTURE_*` 在 packaged 仍生效 | P3（test-only） | **ACCEPTED / NOT P0-P1** | 保留给 `verify-install.ps1` 取证使用；已在构建/交付文档明确为 accepted test-only hook，不作为 P0/P1，玩家包不得主动设置 |

### 2.1 历史：游戏目录替换与 payload 完整性关闭细节

`src/main/game-root-policy.ts`：

- 对 candidate、userRoot、bundledRoot 分别做 `path.resolve`；Windows 下统一小写比较。
- 只接受 `getUserGameRoot()` 与 `getBundledGameRoot()`；大小写、`/`、尾分隔符与解析后
  等价的 `..` 变体不会误杀，但解析到其他目录的路径一律拒绝。
- packaged `resolveGameRootDuringBootstrap()` 忽略配置中的非管理路径并物化托管用户目录；
  `updateSettings()`、`chooseGameDirectory()`、`gameScanVersions()` 与启动入口均抛
  `AppError('GAME_ROOT_UNMANAGED', '服务器专用启动器只能使用安装包注入的游戏目录。')`。
- `CHUYA_MINECRAFT_PATH` 只在 `!app.isPackaged` 时读取；设置页选择目录按钮
  `disabled: isPackaged`，文案“目录已锁定”。

`src/main/bundle-integrity.ts`：

- marker 固定为游戏根目录同级的 `.payload-complete.json`，要求 `version=3`、files 数组
  非空、相对路径安全且不重复、size/SHA-256 格式合法、fileCount/totalBytes 自洽。
- 必需条目为 `versions/Clark/Clark.json`、`versions/Clark/Clark.jar` 与 payload
  `guardJar`；逐项核对实际存在、普通文件、大小与流式 SHA-256。
- marker 中的 guard 哈希必须与 `payload.json.guardSha256` 一致。
- `verifyServerLaunchPlan()` 要求 loader 含 `neoforge`、主类恰为
  `cpw.mods.bootstraplauncher.BootstrapLauncher`、`modCount === payload.clarkMods`
  （当前 242）。
- 任一失败均抛 `AppError('SERVER_BUNDLE_INTEGRITY_FAILED', '服务器游戏包完整性校验失败，已拒绝启动。请重启启动器修复游戏文件。')`。

`src/main/index.ts` 的启动顺序：

```text
buildLaunchPlan
  -> verifyServerBundle(currentSettings.gameRoot, getResourceRoot())
  -> verifyCompanionGuard(currentSettings.gameRoot, getResourceRoot(), requestedVersionId)
  -> verifyServerLaunchPlan(plan.summary, bundle.payload.clarkMods)
  -> gameRunner.start(plan, ...)
```

最终安装器 bundle 中只有一个 `gameRunner.start(` 调用点，四个调用索引严格递增。
因此审计探针的“伪造 Clark + 真实 guard”路径现在会先在托管根目录检查失败；即使绕过
根目录检查，也会因缺少/不匹配 v3 marker 或 Clark 文件哈希失败；即使 bundle 通过，
Vanilla 计划也会被启动计划校验拒绝。

### 2.2 历史：版本绑定关闭细节

`src/main/guard-integrity.ts` 的签名与逻辑：

- `verifyCompanionGuard(gameRoot, resourceRoot, versionId)`；
- `readGuardPayload()` 解析 `guardJar=versions/<id>/mods/chuyaguard-*.jar`；
- `expectedVersionFolder = segments[1]`（Clark）；
- `versionId !== expectedVersionFolder` 时抛
  `AppError('GUARD_INTEGRITY_FAILED', '所选版本不包含初芽进服守卫，仅初芽服务器实例 Clark 可启动')`；
- 版本检查发生在扫描副本与读取 guard 之前，更在 `gameRunner.start(plan, ...)` 之前。

`src/main/index.ts` 的 `handleLaunch()` 调用：

```text
await verifyCompanionGuard(
  currentSettings.gameRoot,
  getResourceRoot(),
  requestedVersionId
)
const running = await gameRunner.start(plan, ...)
```

UI：

- `SettingsPage` 读取 `bootstrap.launcher.defaultVersion`，`disabled={!version.runnable || nonServerInstance}`，
  非默认版本追加 `（非初芽服务器实例）`；重新扫描按钮保留。
- `HomePage` 的 `launchDisabled` 包含 `!isServerInstance`，title 为
  “仅初芽服务器实例（Clark）可启动；其他版本不包含初芽进服守卫。”
- `appStore` 选目录/重新扫描后优先 `bootstrap.launcher.defaultVersion`，回退 `Clark`。

### 2.3 Guard 关闭细节（Round8C 保持）

`src/main/guard-integrity.ts`：

- 读取 `<resourceRoot>/game/payload.json`。
- `guardJar` 必须严格为 `versions/<id>/mods/chuyaguard-*.jar`；拒绝绝对路径、
  `..`、空片段、反斜杠、盘符与 NUL。
- `guardSha256` 必须匹配 `/^[A-Fa-f0-9]{64}$/`。
- 流式 SHA-256 校验 `<gameRoot>/<guardJar>`，大小写无关比较。
- 扫描 `<gameRoot>/versions/*/mods/chuyaguard-*.jar`，必须恰好一份且路径等于 payload。
- 缺失、不可读、哈希不符、重复副本、畸形 payload 全部抛
  `AppError('GUARD_INTEGRITY_FAILED', '初芽进服守卫校验失败，已拒绝启动。请重启启动器修复游戏文件。')`。
- 不联网、不写文件。

调用点位于 `handleLaunch()` 构建完 `plan` 后、`gameRunner.start(plan, ...)` 前。
校验失败时现有 catch 会清除 `launchInProgress` / `gameRunning`、刷新托盘并发出
`phase='error'` 状态；不会创建 Java 进程。因此“启动时 guard 被删除或字节篡改”现在
明确 fail-closed。

### 2.4 Renderer 环境变量关闭细节（Round8C 保持）

最终源码只在 `!app.isPackaged` 时读取 `ELECTRON_RENDERER_URL`，并复用同一个
`rendererUrl`：

```text
const rendererUrl = !app.isPackaged ? process.env.ELECTRON_RENDERER_URL : undefined
devServerUrl: rendererUrl
mainWindow.loadURL(rendererUrl)
```

打包后的主进程不存在“环境变量替换 renderer、preload 仍挂载”的路径。

## 3. 既有审计项状态（保持关闭）

| 审计项 | 严重度 | Round8E 状态 | 证据 |
| --- | --- | --- | --- |
| R8-P2-1 关闭“保持登录”后 session.bin 残留 | P2 | **CLOSED** | `SessionStore.setEphemeral()` 删除持久化文件；`tests/session-store.test.ts` 覆盖 save→setEphemeral→load=null + ENOENT |
| R8-P2-2 截图证据假阳性 | P2 | **CLOSED** | 每次启动前删除旧截图；四次启动独立 CDP 登录面；Round8E 四组 PNG/JSON fresh 且 PASS |
| R8-P2-3 文档夸大私网拦截 | P2 | **CLOSED** | 文档明确：安装包 backend URL 只拒绝回环/未指定；bootstrap/auth 使用更严格策略；DNS 解析级私网仍为 P3 |
| R8-P2-4 注册入口文案误导 | P2 | **CLOSED** | 登录页为“打开初芽皮肤站完成注册与邮箱验证” |
| R8-P2-5 注入进度 IPC 洪泛导致登录页延迟 | P2 | **CLOSED** | `payload-materializer.ts` 250 ms 合并；`tests/payload-materializer.test.ts` 回归；四次运行均在 Payload ready 后快速出现登录页 |
| R8-P2-6 默认 JDK 损坏导致构建静默失败 | P2 | **CLOSED** | `build-release.ps1` 硬校验 `java.exe` + `javac.exe`，显式无效路径立即失败 |
| AUD-01 生产回环地址绕过 | P1 | **CLOSED** | host-policy TS/PS5/PS7 矩阵与 build-release URL 校验 |
| AUD-02 companion 策略耦合 | P2 | **CLOSED（独立代理）** | companion `behavior-matrix.log` 80 checks / 0 failures |
| AUD-03 Logger JSON 脱敏失效 | P2 | **CLOSED** | `tests/logger.test.ts` 9 tests |
| AUD-04 server HTTPS 私网配置面 | P2 | **CLOSED（独立后端审计）** | `server/.packaging/round6-independent-audit/AUDIT_REPORT.md`：PASS；DNS 解析级列为 P3 |
| AUD-05 登录首屏 loopback 遮蔽 | P3 | **CLOSED** | 首屏策略单测、安装首屏 foundTokens=0 |
| AUD-06 安装器哈希证据链 | P3 | **CLOSED** | Round8E 101 项真包验收与三方哈希交叉核对 |
| AUD-07 健康端点无限流 | P3 | **CLOSED（独立后端审计）** | `/healthz` 第 121 次 429；`/api/v1/health` 第 61 次 429 |
| AUD-08 迁移 pathname/IPv6 helper 残余 | P3 | **CLOSED（独立后端审计）** | 迁移 10/10、IPv6 45/45 PASS |
| AUD-09 Electron 导航/CSP 硬化 | P3 | **CLOSED** | navigation/CSP/wiring tests；生产 CSP 无 localhost/ws |
| AUD-10 冻结可复现性与旧文档 | P3 | **CLOSED** | source 71/build 32；Ordinal 排序；Round8E 冻结用于真包 |
| AUD-11 载荷 creator 绝对路径 | P3 | **CLOSED** | 41 XMP、0 命中；verify-payload 31 checks |
| R7-01 缺 host 继承 loopback | P1 | **CLOSED** | `tests/backend.test.ts` fail-closed |
| R7-02 UI 掩蔽后主进程连接 loopback | P1 | **CLOSED** | packaged 主进程独立拒绝 |
| R7-03 quickPlaySingleplayer/Realms 未剥离 | P1 | **CLOSED（历史）** | Round8E 时真实 Clark JSON 注入 9 种形态后仅剩授权 multiplayer；后续“任意版本启动”更新已改为剥离全部 `--quickPlay*`，不再追加任何 quickPlay 直连 |
| R7-04 packaged 接受 loopback Yggdrasil | P1 | **CLOSED** | `tests/launch-plan.test.ts` packaged 拒绝 |
| R7-05 IPv4-translated 私网绕过 | P2 | **CLOSED** | `::ffff:0:192.168.1.1` 等被拒绝 |
| R7-06 反斜杠/单斜杠认证 URL 绕过 | P2 | **CLOSED** | `https:\127.0.0.1`、`https:/10.0.0.8`、`//10.0.0.8` 均拒绝 |
| R7-07 extraJvmArgs 覆盖 `-Dchuya.*` | P2 | **CLOSED** | 过滤后仅保留受信任属性 |

## 4. Round8E 历史关闭证据

### 4.1 四次启动与登录面

```text
[2026-12-03T09:20:47.669Z] [bootstrap] Payload ready: repaired=false copied=14476 skipped=0 protected=0
[2026-12-03T09:24:02.521Z] [bootstrap] Payload ready: repaired=false copied=0 skipped=14476 protected=10199
[2026-12-03T09:26:41.568Z] [bootstrap] Payload ready: repaired=true copied=2 skipped=14474 protected=10199
[2026-12-03T09:29:42.074Z] [bootstrap] Payload ready: repaired=true copied=1 skipped=14475 protected=10199
```

四次运行分别生成：

```text
.packaging/install-verify-evidence/first-run-login-surface.png/.json
.packaging/install-verify-evidence/second-run-login-surface.png/.json
.packaging/install-verify-evidence/repair-run-login-surface.png/.json
.packaging/install-verify-evidence/stale-marker-run-login-surface.png/.json
```

第二次运行同时满足 `copied=0`、marker SHA/mtime 不变、fresh CDP 登录面、
`foundTokens=0`、PNG 魔数有效。`second-run.png` 等主窗口截图不作为登录证据。

### 4.2 游戏目录替换 / payload 篡改 fail-closed

`tests/game-root-policy.test.ts` 6/6 通过：托管用户根目录与安装包根目录接受；任意
下载目录拒绝；Windows 大小写、`/`、尾分隔符与等价 `..` 变体接受；非 Windows 保持
大小写敏感。

`tests/bundle-integrity.test.ts` 13/13 通过：合法 v3 bundle 接受；缺失 marker、伪造
Clark 根目录、同大小篡改 Clark.json、同大小篡改 Clark.jar、缺条目、旧 marker、畸形
JSON、guard 不一致全部拒绝；合法 NeoForge 计划接受，Vanilla、错误主类、错误 mod
数量全部拒绝。

`test-results/round8e-hardening-proof.log` 明确记录：

```text
fake-Clark-root-with-real-guard-but-no-marker -> SERVER_BUNDLE_INTEGRITY_FAILED spawnCalls=0
same-size-tampered-Clark.json (73 -> 73 bytes) -> SERVER_BUNDLE_INTEGRITY_FAILED spawnCalls=0
same-size-tampered-Clark.jar (40 -> 40 bytes) -> SERVER_BUNDLE_INTEGRITY_FAILED spawnCalls=0
vanilla-launch-plan -> SERVER_BUNDLE_INTEGRITY_FAILED spawnCalls=0
managed-user-root -> true; managed-bundled-root -> true; arbitrary-downloaded-root -> false
packaged order: bundleCallIndex=141987 < guardCallIndex=142080 < planCallIndex=142201 < spawnCallIndex=142269
gameRunner.start.count=1
```

因此 Round8D 审计探针的“伪造 Clark + 真实 guard JAR → Vanilla quick-play”路径在
Round8E 中 fail-closed，且失败发生在 spawn 之前。

同一日志还使用安装后真实载荷复验：`markerFileCount=14476`、`clarkMods=242`；
同大小篡改真实 Clark.json（73,476 → 73,476 bytes）与 Clark.jar
（26,836,906 → 26,836,906 bytes）均返回 `SERVER_BUNDLE_INTEGRITY_FAILED`，
`spawnCalls=0`。

### 4.3 Guard 版本绑定与删除/篡改 fail-closed

`tests/guard-integrity.test.ts` 14/14 通过，包含：

```text
Clark + valid guard -> accepted
1.21.1 even with valid Clark guard -> GUARD_INTEGRITY_FAILED before spawn
neoforge-21.1.268 even with valid Clark guard -> GUARD_INTEGRITY_FAILED before spawn
missing guard -> GUARD_INTEGRITY_FAILED
tampered bytes -> GUARD_INTEGRITY_FAILED
duplicate copy -> GUARD_INTEGRITY_FAILED
absolute / .. / backslash guardJar -> GUARD_INTEGRITY_FAILED
malformed payload.json -> GUARD_INTEGRITY_FAILED
```

`tests/electron-hardening.test.ts` 同时确认：

```text
await verifyCompanionGuard(
  currentSettings.gameRoot,
  getResourceRoot(),
  requestedVersionId
)
  occurs before
const running = await gameRunner.start(plan, ...)
```

所以选择 `1.21.1` / `neoforge-21.1.268`、初始化完成后删除 guard、用同长度不同内容
替换 guard、或在其他版本放额外副本，都会在启动进程前被拒绝。

### 4.4 最终安装器

```text
Installer: 1,995,624,004 bytes
SHA256:    EF415BBB2FA6988F9DF63358672AAD3DFB9EE1F3CF79A474E0BBA70942B80FCB
Blockmap:  2,037,475 bytes
SHA256:    F435D1045D2549101F853EB7EBCC9DB5234E1FDD97CC4A4A3C15126BA5158BA2
App asar:  55,756,272 bytes
SHA256:    549AA791156F06D061285231A96AD5D41090C0D4AA7F1AA2A3E89A68821F4BF8
Main JS:   160,398 bytes
SHA256:    37F6AD3553D3CAA16A99223FC9A99931773F407F32852B300B86AD33ABF3A853
```

包内独立提取的主进程确认：

```text
async function verifyServerBundle(gameRoot, resourceRoot) { ... }
async function verifyCompanionGuard(gameRoot, resourceRoot, versionId) { ... }
await verifyServerBundle(
  currentSettings.gameRoot,
  getResourceRoot()
);
await verifyCompanionGuard(
  currentSettings.gameRoot,
  getResourceRoot(),
  requestedVersionId
);
verifyServerLaunchPlan(plan.summary, bundle.payload.clarkMods);
const running = await gameRunner.start(plan, ...)
```

包内 renderer 同时确认非服务器实例 `<option>` 被禁用并标注
`（非初芽服务器实例）`，首页 `launchDisabled` 包含 `!isServerInstance`，设置页目录
按钮为 `disabled: isPackaged` / “目录已锁定”。

## 5. 仍不能宣称通过的外部项

- 真实 Blessing Skin/littlesk 账号登录、注册、邮箱验证、密码重置。
- 真实 Yggdrasil 皮肤/档案加载和生产皮肤站 TLS。
- 真实 Minecraft 服务器直连、断线重连、ESC 返回启动器的线上 E2E。
- 正式 HTTPS 后端域名、代码签名和 SmartScreen 信誉。
- DNS 解析级私网固定与安装包 backend 私网字面量拦截（P3）。
- 玩家使用第三方启动器绕过客户端 companion guard 的场景；该场景必须由服务端强制解决。

## 6. 最终验证命令

```powershell
cd D:\service\服务器mods\sproutlancher\launcher
npm run typecheck
npm test -- --reporter=verbose
npx vitest run tests/game-root-policy.test.ts tests/bundle-integrity.test.ts tests/electron-hardening.test.ts --reporter=verbose
npx vitest run tests/guard-integrity.test.ts --reporter=verbose
$env:CHUYA_REAL_PAYLOAD=(Resolve-Path 'resources\game\.minecraft').Path
$env:CHUYA_JAVA_PATH='D:\service\DreamPhone1.3-UI\source\JDK21\bin\java.exe'
npx vitest run tests/real-payload.test.ts --reporter=verbose
Remove-Item Env:\CHUYA_REAL_PAYLOAD, Env:\CHUYA_JAVA_PATH
npm run verify-payload
```

预计结果：typecheck exit 0；默认单测 150 passed / 2 skipped；guard 14/14；
guard/bundle/root 25/25；真实载荷 2/2；payload 31 checks / 0 failures；PowerShell
host 46/46、installer evidence 4/4、payload-log evidence 9/9、XMP 11/11。
最终安装器与 101-check 验收见 `FINAL_HANDOFF.md`。

## 7. 历史说明

`Round8D`、`Round8C`、`Round8B` 安装器、`round8d-*`/`round8c-*`/`round8b-*` 日志与旧
摘要均为历史证据，已被 Round8E 取代。
`.packaging/round8-independent-audit/AUDIT_REPORT.md` 保留原名，作为 Round8C
GUARD-BYPASS/RENDERER-ENV、Round8D 版本绑定 P2 与 Round8E 游戏目录替换 P2 修复的
问题来源；其旧安装器哈希和旧结论不代表 Round8E 当前交付。
