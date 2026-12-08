# 初芽启动器 Round8E 历史交付报告（已过时）

> 历史文档：本报告中的 Clark 专用 payload / guard 强校验与安装版目录锁定已被
> “任意版本启动”更新移除。当前启动器不再运行 Clark 专用 bundle/guard 启动闸门；
> payload 注入仍由 `payload-materializer` 按文件哈希校验，外置登录与 authlib 校验保留。
> 当前行为请以 `README.md` 和当前源码为准。

> 当前状态（2026-12-08）：任意包含 `versions` 目录的 `.minecraft` 均可启动；启动前只
> 校验外置登录会话/角色、authlib-injector、Java、版本文件与原生库解压结果。下述
> `verifyServerBundle` / `verifyCompanionGuard` / `verifyServerLaunchPlan` 及
> `GAME_ROOT_UNMANAGED` 均为 Round8E 历史实现，已从当前源码删除。
>
> 当前载荷 `chuyaguard-1.0.0.jar` 已更新为 60,398 bytes /
> `E9A0706E6950FD1E7B29BCBB43D043EE97AF5508E6F166DF5A5601265A9150BF`，
> 与 `resources/game/payload.json` 的 `guardSha256` 一致；下表 guard 值为 Round8E 历史值。

> 状态：`internal-acceptance` / `productionReady=false`。本报告证明本机可复现的
> Round8E 内部验收结果，不等同于生产上线验收。当前包使用占位后端域名且未做代码签名，
> 不得直接分发给玩家。

## 1. 最终结论

Round8E 当时完成了托管游戏目录、启动前 payload 完整性、版本绑定 companion guard 与
NeoForge 启动计划四层校验，并用最终源码/构建冻结重新构建、安装和验收。Round8E 关闭了
独立审计在 Round8D 上发现的 GAME-ROOT-SWAP-GUARD-BYPASS P2：

| 项目 | 最终值 |
| --- | --- |
| 源码冻结 | 71 files / `b4e6a2a5284e3cae1e6e29f6661a58bd59dc51e19fdab6537d975e5e6c123257` |
| 构建冻结 | 32 files / `60fe8628c388f035284b710a983e7532d1b5f24261e69c924b1b1491f2674c67` |
| 载荷 | 14,476 files / 2,183,990,225 bytes / 242 Clark mods |
| 载荷 fileset | `da47d313a7e8e20203bf4c653f5737b61538c418be8fc0fa5ff746659acc8c15` |
| 载荷 digest | `0c67c7ba2bb0e7ff200b523484bd64caa1a117739b6b294a9f0b2f894fd4c07e` |
| payload marker | `56cdf9ad753965ec099bcad9a3b459b064d71758165759ac62bd678b24cc0e29` |
| companion guard（Round8E 历史值） | 45,975 bytes / `38EBB30183B3EC7F689179A39F6624575E41C8DC6DB002E9D079F17CB16437A7` |
| 安装器 | `release/ChuyaLauncher-INTERNAL-ACCEPTANCE-ROUND8E-Setup-1.0.0.exe` |
| 安装器大小 | 1,995,624,004 bytes |
| 安装器 SHA256 | `EF415BBB2FA6988F9DF63358672AAD3DFB9EE1F3CF79A474E0BBA70942B80FCB` |
| blockmap 大小 | 2,037,475 bytes |
| blockmap SHA256 | `F435D1045D2549101F853EB7EBCC9DB5234E1FDD97CC4A4A3C15126BA5158BA2` |
| 默认单测 | 19 files passed / 1 skipped；150 tests passed / 2 skipped |
| 构建内测试（含真实载荷） | 20 files / 152 tests passed |
| guard / bundle / root 定向测试 | 25/25 passed；另有 guard-integrity 14/14 |
| payload 校验 | 31 checks / 0 failures |
| PowerShell 回归 | host 46/46、installer evidence 4/4、payload-log evidence 9/9、XMP 11/11 |
| 安装验收 | 101 checks / 0 failures / status=PASS |
| 显式 fail-closed 证明 | fake root / 同大小篡改 Clark.json·Clark.jar / Vanilla 计划均 `SERVER_BUNDLE_INTEGRITY_FAILED`，spawnCalls=0 |
| 后端部署地址 | `https://launcher.103-79-184-61.sslip.io` |
| 发布渠道 | `internal-acceptance` |

`release-report.json` 已交叉记录上述 `sourceFreeze`、`buildFreeze`、载荷 digest 与
安装器哈希；`SHA256SUMS.txt`、`release-report.json` 和 `install-verification.json`
三者的安装器哈希/大小一致。

## 2. Round8E 历史修复（相关闸门已移除）

### 2.1 P2：GAME-ROOT-SWAP-GUARD-BYPASS

独立审计在 Round8D 上证明：设置页允许把游戏目录换成伪造的 `Clark` 目录；玩家复制真实
`chuyaguard-1.0.0.jar` 后，旧的 guard 校验会通过，实际启动计划却是 Vanilla
（`net.minecraft.client.main.Main`、`guardOnClasspath=false`），companion 的禁止取消、
禁止返回主菜单、ESC 返回启动器与断线重连行为全部不生效。该路径不需要修改
`app.asar`，普通 UI 即可触发，因此是 P2。

Round8E 同时做四层收口：

1. **托管游戏目录**：新增 `src/main/game-root-policy.ts`。`isManagedGameRoot()` 先解析
   绝对路径，Windows 下统一小写后比较，只接受 `getUserGameRoot()` 或
   `getBundledGameRoot()`。packaged 模式下：
   - `resolveGameRootDuringBootstrap()` 忽略配置中的非管理路径，物化/使用托管用户目录；
   - `updateSettings()`、`chooseGameDirectory()`、`gameScanVersions()` 与启动入口均
     抛出 `GAME_ROOT_UNMANAGED` / “服务器专用启动器只能使用安装包注入的游戏目录。”；
   - `CHUYA_MINECRAFT_PATH` 只在开发模式读取；
   - 设置页目录按钮禁用并显示“目录已锁定”。
2. **启动前 payload 完整性**：新增 `src/main/bundle-integrity.ts`。`verifyServerBundle()`
   读取游戏根目录同级的 v3 `.payload-complete.json`，要求
   `versions/Clark/Clark.json`、`versions/Clark/Clark.jar` 与 payload 指定的 guard JAR
   均存在，逐项核对实际大小与 SHA-256，并要求 marker 中的 guard 哈希与
   `payload.json.guardSha256` 一致。缺失 marker、旧 marker、伪造根目录、同大小篡改、
   缺条目、畸形 JSON 或 guard 不一致均抛出
   `AppError('SERVER_BUNDLE_INTEGRITY_FAILED', '服务器游戏包完整性校验失败，已拒绝启动。请重启启动器修复游戏文件。')`。
3. **NeoForge 启动计划绑定**：`verifyServerLaunchPlan(plan.summary, clarkMods)` 要求
   `loader` 含 `neoforge`、主类恰为
   `cpw.mods.bootstraplauncher.BootstrapLauncher`、`modCount === payload.clarkMods`
   （当前 242）。Vanilla、错误主类或错误 mod 数量同样在 spawn 前失败。
4. **固定调用顺序**：`handleLaunch()` 现在是
   `buildLaunchPlan -> verifyServerBundle -> verifyCompanionGuard -> verifyServerLaunchPlan -> gameRunner.start`。
   最终安装器内只有一个 `gameRunner.start(...)` 调用点；四道校验都在它之前。

因此，“把 `.minecraft` 换成伪造 Clark + 复制真实 guard JAR”不再能够通过：packaged
入口先拒绝非管理根目录；即使把伪造根目录伪装成管理目录，v3 marker 与实际
Clark.json / Clark.jar 哈希不符会抛 `SERVER_BUNDLE_INTEGRITY_FAILED`；即使 bundle
通过，Vanilla 计划也会被 `verifyServerLaunchPlan` 拒绝。所有失败都发生在
`gameRunner.start()` 之前。

`tests/game-root-policy.test.ts` 6 项覆盖用户/安装包根目录接受、任意目录拒绝、Windows
大小写/分隔符/尾分隔符与 `..` 归一化；`tests/bundle-integrity.test.ts` 13 项覆盖合法
bundle、缺失/伪造 marker、同大小篡改 Clark.json/Clark.jar、缺条目、旧版本、畸形
JSON、guard 不一致与合法/非法启动计划；`tests/electron-hardening.test.ts` 断言
bundle → guard → plan → spawn 顺序及 packaged 根目录门控。

### 2.2 P2：VERSION-BINDING-GUARD-BYPASS

独立审计发现，玩家在设置中选择 `1.21.1` 或 `neoforge-21.1.268` 时会带着
`--quickPlayMultiplayer` 启动，但这两个版本没有任何 companion mod；旧的
`verifyCompanionGuard(gameRoot, resourceRoot)` 只校验 Clark guard，仍然通过，导致
强制进服/ESC 需求被普通 UI 切换绕过。

Round8D 将校验与版本绑定：

- 签名改为 `verifyCompanionGuard(gameRoot, resourceRoot, versionId)`；
- 从 `payload.guardJar` 的 `versions/<id>/mods/chuyaguard-*.jar` 解析出唯一允许的
  服务器实例目录（当前 Clark）；
- `handleLaunch()` 在 `gameRunner.start(plan, ...)` 前传入玩家实际请求的
  `requestedVersionId`；
- `versionId !== expectedVersionFolder` 时立即抛出
  `AppError('GUARD_INTEGRITY_FAILED', '所选版本不包含初芽进服守卫，仅初芽服务器实例 Clark 可启动')`；
- 原有哈希、单副本、不安全路径、畸形 marker 检查全部保留。

UI/IPC 双层收口：

- `SettingsPage` 读取 `bootstrap.launcher.defaultVersion`，禁用其他版本并显示
  `（非初芽服务器实例）`，保留“重新扫描版本”；
- `HomePage` 在所选版本不是服务器实例时禁用启动按钮，title 说明只有服务器实例可启动；
- `appStore` 选择目录和重新扫描后优先选中 `defaultVersion`（回退 `Clark`）；
- 版本列表保留，只有服务器整合包可启动。

### 2.3 P2：初始化后删除/替换 guard 仍可启动（Round8C 关闭，保持）

新增 `src/main/guard-integrity.ts`，当前导出
`verifyCompanionGuard(gameRoot, resourceRoot, versionId)`；版本绑定检查见 2.2，以下为
Round8C 保留的完整性检查：

- 读取 `<resourceRoot>/game/payload.json`，要求 `guardJar` 是
  `versions/<id>/mods/chuyaguard-*.jar` 的安全相对路径；拒绝绝对路径、`..`、
  反斜杠、空片段、盘符和 NUL。
- 要求 `guardSha256` 符合 64 位十六进制；流式计算
  `<gameRoot>/<guardJar>` 的 SHA-256 并大小写无关比较。
- 扫描 `<gameRoot>/versions/*/mods/chuyaguard-*.jar`，必须恰好一份且正是 payload
  指定路径；任何额外副本拒绝。
- 文件缺失、不可读、哈希不匹配或 marker 畸形均抛出
  `AppError('GUARD_INTEGRITY_FAILED', '初芽进服守卫校验失败，已拒绝启动。请重启启动器修复游戏文件。')`。
- 不联网、不写文件。

`handleLaunch()` 在启动计划构建完成、`gameRunner.start(plan, ...)` 之前调用该校验。
现有 catch 仍会清除 `launchInProgress` / `gameRunning`、刷新托盘并发出
`phase='error'` 启动状态。若 guard 被删除或篡改，Java 进程不会被创建。

`tests/guard-integrity.test.ts` 使用临时目录与真实 SHA-256 覆盖：

- 单份合法 guard 通过（含大写 hash 的大小写无关比较）；
- Clark + 合法 guard 通过；
- `1.21.1` / `neoforge-21.1.268` 即使存在合法 Clark guard 也按版本不匹配失败；
- 缺失 guard 失败；
- 同长度/不同内容篡改失败；
- 其他版本目录存在额外副本失败；
- absolute POSIX / absolute Windows / `..` / backslash 路径失败；
- JSON 畸形、hash 无效、缺字段、非对象 marker 失败。

`tests/electron-hardening.test.ts` 额外断言 guard 调用（包含 `requestedVersionId`）
位于 `gameRunner.start(plan)` 之前。

### 2.4 P3：packaged `ELECTRON_RENDERER_URL` 暴露

`src/main/index.ts` 现在只在一个位置读取该环境变量：

```text
const rendererUrl = !app.isPackaged ? process.env.ELECTRON_RENDERER_URL : undefined
```

同一个 `rendererUrl` 同时用于 `mainNavigationPolicy.devServerUrl` 与主窗口
`loadURL` 分支。packaged 安装包始终走本地
`out/renderer/index.html`，环境变量不能替换 renderer，也不会给自定义页面挂载
packaged preload。最终安装器内提取的 `out/main/index.js` 已复核包含该门控。

### 2.5 Accepted test-only hook：`CHUYA_CAPTURE_*`

`CHUYA_CAPTURE_PATH` / `CHUYA_CAPTURE_DELAY` 保持原样，因为
`scripts/verify-install.ps1` 依赖它们抓取主窗口截图。该能力被明确记录为内部验收专用
取证钩子（test-only hook），不作为 P0/P1；本轮没有删除或改变其行为。

### 2.6 既有修复保持

- 关闭“保持登录”时调用 `SessionStore.setEphemeral()` 删除 `session.bin`。
- `payload-materializer.ts` 对进度 IPC 做 250 ms 合并，避免 14,476 文件洪泛。
- 四次安装验收都做独立 CDP 登录面检查，要求 PNG/JSON fresh、PASS、命中
  「归巢 / 进入初芽 / 注册初芽通行证」且无本机地址。
- 101 项安装验收、payload 31 项校验、真实 Clark 启动计划、玩家数据保护、外置登录、
  `--quickPlay*` 剥离、托管后端 URL 与私网/回环拒绝策略均保留。

## 3. 需求实现摘要

### 3.1 专用启动器，不下载游戏资源

- 安装包内嵌 Clark `.minecraft`，首次启动注入到
  `%APPDATA%\ChuyaLauncher\game\.minecraft`。
- marker v3 保存逐文件 SHA-256；二次启动不重复复制，核心文件可检测并修复。
- `saves/`、`config/`、`options.txt`、`servers.dat`、TACZ 等玩家数据受保护。
- 启动器没有下载游戏/资源/模组的功能入口。
- 构建内真实载荷测试 20 files / 152 tests passed；首启 `copied=14476`，
  二启 `copied=0`。

### 3.2 Java、内存、版本

- 自动扫描 PATH、JAVA_HOME、常见 JDK 目录，并用 `java.exe -XshowSettings:properties`
  验证 Java 是否真正可运行；坏 JDK 会被跳过。
- 支持手动选择 `java.exe`，版本默认推荐 Java 21。
- 内存值经过有限数、范围和本机内存上限校验。
- 版本从载荷 `.minecraft/versions` 扫描，解析继承、classpath、natives；不访问外部下载源。
- 版本列表保留，但设置页和首页只允许 `bootstrap.launcher.defaultVersion`（当前 Clark）
  启动；其他版本标注 `（非初芽服务器实例）` 并禁用。扫描后自动选择默认服务器实例。

### 3.3 外置登录、登录保存、无离线入口

- 仅使用后台配置的 Blessing Skin/Yggdrasil 外置登录，没有离线用户名登录入口。
- 登录凭证通过 Electron `safeStorage`/Windows DPAPI 加密保存为 `session.bin`；
  不保存明文密码。
- “保持登录状态”关闭时只保存在内存，并删除此前可能存在的 `session.bin`。
- 注册、邮箱验证、找回密码、账户中心在受控认证窗口中打开后台配置的皮肤站地址；
  登录页文案为“打开初芽皮肤站完成注册与邮箱验证”。
- 安装包后端地址只从 `resources/config/launcher.json` 读取；生产强制 HTTPS，拒绝
  `localhost`、回环与未指定地址，不回退 localhost。

### 3.4 启动动画与强制进服

- `SplashScreen` 与四阶段 `LaunchOverlay` 保留。
- `autoConnect=true` 时通过 `-Dchuya.forceConnect`、`-Dchuya.autoReconnect`
  交给 companion mod 发起直连；启动器不再注入 `--quickPlayMultiplayer`。
- 同时下发 `-Dchuya.forceConnect`、`-Dchuya.autoReconnect`、
  `-Dchuya.exitOnPause`、`-Dchuya.allowMultiplayerScreen`。
- 版本 JSON 中的全部 `--quickPlay*`（含 `=`）、`--server`/`--server=` 先被剥离；
  启动器不再追加任何 quickPlay 直连参数，只下发后台授权的 `-Dchuya.*`，
  且这些属性不会被额外 JVM 参数覆盖。
- companion guard 移除 ConnectScreen 取消按钮、拦截暂停 ESC、断线重连并锁定多人菜单。
- 游戏进程退出后主进程自动重新显示启动器窗口。
- 历史（Round8E，已移除）：当时只有 Clark 服务器实例可以通过
  `verifyCompanionGuard(gameRoot, resourceRoot, versionId)`，选择 `1.21.1` 或
  `neoforge-21.1.268` 会在 spawn 前以 `GUARD_INTEGRITY_FAILED` 失败。该闸门会阻碍
  任意版本启动，现已删除。
- 当前仍强制外置登录与 authlib 注入；payload 注入由 `payload-materializer` 做文件
  哈希校验，不再以 Clark 专用 bundle/guard 校验阻塞启动。

### 3.5 初芽品牌与后端

- UI 使用“深色墨绿 + 青绿荧光 + 根系/机械”的初芽视觉，不复制 PCL2。
- 首页、公告、档案、设置；服务器名“初芽”，Clark / 1.21.1 / NeoForge 21.1.268。
- `server/` 继续提供后台 bootstrap、管理台、外置登录代理及公告/状态接口；
  launcher 只消费后台配置。

## 4. 最终验证证据

### 4.1 测试与构建

```text
typecheck: PASS
default tests: 19 files passed / 1 skipped; 150 tests passed / 2 skipped
guard tests: 14/14 PASS
guard/bundle/root targeted: 25/25 PASS
build tests with real payload: 20 files / 152 tests PASS
payload verification: 31 checks / 0 failures
host policy: 46/46 PASS
installer evidence regression: 4/4 scenarios PASS
payload log evidence regression: 9/9 scenarios PASS
XMP cleanup regression: 11/11 PASS
hardening proof: PASS; fake/tampered/Vanilla cases spawnCalls=0
```

构建日志：`test-results/round8e-final-build-release.log`

### 4.2 四次启动与登录面

```text
first-run:         repaired=false copied=14476 skipped=0     protected=0
second-run:        repaired=false copied=0     skipped=14476 protected=10199
repair-run:        repaired=true  copied=2     skipped=14474 protected=10199
stale-marker-run:  repaired=true  copied=1     skipped=14475 protected=10199
```

四次运行分别生成新的：

```text
.packaging/install-verify-evidence/first-run-login-surface.png/.json
.packaging/install-verify-evidence/second-run-login-surface.png/.json
.packaging/install-verify-evidence/repair-run-login-surface.png/.json
.packaging/install-verify-evidence/stale-marker-run-login-surface.png/.json
```

四组 JSON 均为 `status=PASS`，PNG 均晚于本次启动时间且为有效 PNG，命中
「归巢 / 进入初芽 / 注册初芽通行证」，`foundTokens=0`。

二次启动同时满足：

- `copied=0`、`repaired=false`；
- marker SHA256 `9C3CA33780E99D529421EB3BA0755E78B9B5E2C6E4EF8775B6D1F4BCEA72291A`；
- marker lastWriteUtc `2026-12-03T09:20:47.6669449Z` 与前一轮一致；
- `second-run-login-surface-check=PASS`；
- `second-run-login-surface-fresh=PASS`；
- `second-run-login-surface-no-localhost=PASS`；
- `second-run-login-surface-screenshot-png=PASS`。

`second-run.png` 等主窗口截图不作为登录界面证据；只认 `*-login-surface.png/.json`。

### 4.3 安装验收

- `release/install-verification.json`
- `status=PASS`
- `generatedAt=2026-12-03T09:32:28Z`（本机 Asia/Singapore 时间 17:32:28）
- 101 checks / 0 failures
- 安装 exit=0；卸载 exit=0；卸载后用户数据与存档保留

最终安装器内 `resources/app.asar`：

- 55,756,272 bytes
- SHA256 `549AA791156F06D061285231A96AD5D41090C0D4AA7F1AA2A3E89A68821F4BF8`
- 安装日志记录的已安装 `app.asar` 同为 55,756,272 bytes

包内 `out/main/index.js` 已独立提取并复核：

```text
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
const rendererUrl = !electron.app.isPackaged ? process.env.ELECTRON_RENDERER_URL : void 0;
devServerUrl: rendererUrl
mainWindow.loadURL(rendererUrl)
```

主进程 bundle 为 160,398 bytes /
`37F6AD3553D3CAA16A99223FC9A99931773F407F32852B300B86AD33ABF3A853`；
四个调用点索引依次为 141987 < 142080 < 142201 < 142269，`gameRunner.start(` 只有一个
调用点，`ELECTRON_RENDERER_URL` 只读取一次。显式 fail-closed 证据见
`test-results/round8e-hardening-proof.log`。该日志同时验证安装后真实载荷：
`markerFileCount=14476`、`clarkMods=242`；同大小篡改真实 Clark.json
（73,476 → 73,476 bytes）与 Clark.jar（26,836,906 → 26,836,906 bytes）均得到
`SERVER_BUNDLE_INTEGRITY_FAILED`、`spawnCalls=0`。

包内 renderer 同时确认：非服务器实例的 `<option>` 使用
`disabled: !version.runnable || nonServerInstance`，并输出 `（非初芽服务器实例）`；
首页 `launchDisabled` 包含 `!isServerInstance`；设置页目录按钮
`disabled: isPackaged` 且文案为“目录已锁定”。renderer 资产
`index-CMZSKNec.js` 为 1,126,682 bytes /
`26192B12A9AE11284DE2DA5DFC05F45AE8A31BB56D9946CF880FB0546AF1B053`。

## 5. 可复现验证

在 `D:\service\服务器mods\sproutlancher\launcher` 执行：

```powershell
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

冻结与发布：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\generate-source-freeze.ps1
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\generate-build-freeze.ps1
$env:CHUYA_JAVA_PATH='D:\service\DreamPhone1.3-UI\source\JDK21\bin\java.exe'
$env:CHUYA_REAL_PAYLOAD=(Resolve-Path 'resources\game\.minecraft').Path
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\build-release.ps1 `
  -BackendUrl https://launcher.103-79-184-61.sslip.io -InternalAcceptance
Remove-Item Env:\CHUYA_JAVA_PATH, Env:\CHUYA_REAL_PAYLOAD
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\verify-install.ps1 `
  -InstallerPath release\ChuyaLauncher-INTERNAL-ACCEPTANCE-ROUND8E-Setup-1.0.0.exe `
  -ExpectedBackendUrl https://launcher.103-79-184-61.sslip.io
```

## 6. 证据索引

- `test-results/round8e-typecheck.log`
- `test-results/round8e-final-unit-tests.log`
- `test-results/round8e-guard-bundle-tests.log`
- `test-results/round8e-guard-integrity-tests.log`
- `test-results/round8e-hardening-proof.log`
- `test-results/round8e-final-build-release.log`
- `test-results/round8e-final-verify-install.log`
- `test-results/round8e-src-freeze.log`
- `test-results/round8e-build-freeze.log`
- `test-results/round8e-freeze-validation.log`
- `test-results/round8e-host-policy-tests.log`
- `test-results/round8e-installer-evidence-tests.log`
- `test-results/round8e-payload-log-evidence-tests.log`
- `test-results/round8e-xmp-cleanup-tests.log`
- `test-results/round8e-final-consistency.log`
- `test-results/round8e-release-summary.json`
- `test-results/src-freeze-manifest.json`
- `test-results/build-freeze-manifest.json`
- `test-results/round8-release-summary.json`（当前同步为 Round8E 摘要）
- `release/release-report.json`
- `release/payload-verification.json`
- `release/install-verification.json`
- `release/SHA256SUMS.txt`
- `.packaging/install-verify-evidence/`：四组启动日志、四组主窗口截图、四组 CDP 登录面证据
- `.packaging/round8e-evidence/`：最终安装器内 `app.asar`、提取后的主进程、
  renderer 哈希与 `package-evidence-round8e.json`
- `server/.packaging/round6-independent-audit/AUDIT_REPORT.md`：后端独立审计

## 7. 发布边界

- 当前安装包使用服务器部署地址 `https://launcher.103-79-184-61.sslip.io`；后续配置正式域名后统一替换。
- 安装器和可执行文件未签名，可能触发 SmartScreen；正式发布必须配置代码签名。
- 正式构建必须替换为真实 HTTPS 后端域名，重新冻结、重新构建、重新执行
  `verify-install.ps1`；不得直接改名或复用当前安装包。
- 真实皮肤站账号、SMTP 邮箱验证、真实服务器和游戏内强制连接需要外部环境完成最终 E2E。
- 历史（Round8E，已移除）：当时 packaged 启动前校验绑定托管游戏目录、v3 payload
  marker、Clark 文件哈希、所选版本、guard 与 NeoForge 启动计划。该 Clark 专用闸门
  已删除；当前仅保留外置登录/authlib 校验和 payload-materializer 的文件哈希校验。
  第三方启动器绕过仍需在服务端另行强制。
- 已知非阻断 P3：
  - 启动器/后端不做 DNS 解析级私网固定（如 `127.0.0.1.nip.io` 可解析到回环）；
    安装包 backend 策略的私网字面量也未拦截；
  - 后端公告分页 `page` 无上界；
  - 安装后启动器与用户 game 目录合计占用约 4.17 GB 磁盘。

## 8. 历史说明

`Round8D`、`Round8C`、`Round8B` 安装器与 `round8d-*`/`round8c-*`/`round8b-*` 证据只用于
追溯上一版验收，已被 Round8E 取代。独立审计报告
`.packaging/round8-independent-audit/AUDIT_REPORT.md` 保留原名，是 Round8C
GUARD-BYPASS/RENDERER-ENV、Round8D 版本绑定 P2 与 Round8E 游戏目录替换 P2 的问题来源；
其旧产物哈希和结论不代表 Round8E 当前交付。
