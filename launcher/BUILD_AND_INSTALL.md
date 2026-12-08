# 初芽启动器构建、安装与维护

> 历史文档：下文 Round8E 的 Clark 专用 payload / guard 校验和目录锁定说明已过时。
> 当前启动器允许任意包含 `versions` 的 `.minecraft`，仍强制外置登录；请以 `README.md`
> 和当前源码为准。
>
> 当前载荷 `chuyaguard-1.0.0.jar` 已更新为 60,398 bytes /
> `E9A0706E6950FD1E7B29BCBB43D043EE97AF5508E6F166DF5A5601265A9150BF`；下文 guard 值为
> Round8E 历史快照。

本文面向维护者。玩家只需要运行当前内部验收安装器。

## Round8E 历史交付（2026-12-03，已过时）

- 最终内部验收包：
  `release/ChuyaLauncher-INTERNAL-ACCEPTANCE-ROUND8E-Setup-1.0.0.exe`
  - 1,995,624,004 bytes
  - SHA256 `EF415BBB2FA6988F9DF63358672AAD3DFB9EE1F3CF79A474E0BBA70942B80FCB`
- blockmap：
  `release/ChuyaLauncher-INTERNAL-ACCEPTANCE-ROUND8E-Setup-1.0.0.exe.blockmap`
  - 2,037,475 bytes
  - SHA256 `F435D1045D2549101F853EB7EBCC9DB5234E1FDD97CC4A4A3C15126BA5158BA2`
- source freeze：71 files /
  `b4e6a2a5284e3cae1e6e29f6661a58bd59dc51e19fdab6537d975e5e6c123257`
- build freeze：32 files /
  `60fe8628c388f035284b710a983e7532d1b5f24261e69c924b1b1491f2674c67`
- payload：14,476 files / 2,183,990,225 bytes / 242 Clark mods
- payload marker SHA256：
  `56cdf9ad753965ec099bcad9a3b459b064d71758165759ac62bd678b24cc0e29`
- payload fileset SHA256：
  `da47d313a7e8e20203bf4c653f5737b61538c418be8fc0fa5ff746659acc8c15`
- payload digest SHA256：
  `0c67c7ba2bb0e7ff200b523484bd64caa1a117739b6b294a9f0b2f894fd4c07e`
- guard（Round8E 历史值）：45,975 bytes /
  `38EBB30183B3EC7F689179A39F6624575E41C8DC6DB002E9D079F17CB16437A7`
- Round8E 安装验收：101 checks / 0 failures，status=PASS。
- 四次 CDP 登录面 PNG/JSON 均为本轮新写入证据并通过；二次启动
  `copied=0`、`repaired=false`，materialization marker SHA256/mtime 不变。
- 该包使用当前部署后端 `https://launcher.103-79-184-61.sslip.io`，未签名，标记
  `NOT FOR PRODUCTION`；`releaseChannel=internal-acceptance`、
  `productionReady=false`。不得直接分发给玩家。

Round8E 当时在 Round8D 基础上关闭了独立审计的 GAME-ROOT-SWAP-GUARD-BYPASS P2，并保留
Round8D / Round8C 已关闭项。以下仅为历史记录；相关 Clark 专用闸门已在“任意版本启动”
更新中删除：

1. **托管游戏目录（Round8E 新增，GAME-ROOT-SWAP-GUARD-BYPASS P2）**：
   `isManagedGameRoot(candidate, userRoot, bundledRoot)` 先把候选路径解析为绝对路径；
   Windows 下统一小写后比较，只接受安装器管理的用户目录
   `getUserGameRoot()` 或安装包目录 `getBundledGameRoot()`。packaged 模式下：
   - `resolveGameRootDuringBootstrap()` 忽略配置中的非管理路径，只物化/使用托管用户目录；
   - `updateSettings()`、`chooseGameDirectory()`、`gameScanVersions()` 和启动入口均拒绝
     非管理路径，返回 `GAME_ROOT_UNMANAGED` 与
     “服务器专用启动器只能使用安装包注入的游戏目录。”；
   - `CHUYA_MINECRAFT_PATH` 在 packaged 模式下完全不读取；
   - 设置页选择目录按钮禁用并显示“目录已锁定”。
2. **启动前 payload 完整性（Round8E 新增）**：`verifyServerBundle()` 读取游戏根目录
   同级的 v3 `.payload-complete.json`，要求 `versions/Clark/Clark.json`、
   `versions/Clark/Clark.jar` 与 payload 指定的 guard JAR 均存在，且实际大小与
   SHA-256 与 marker、`payload.json` 的 `guardSha256` 一致。缺失 marker、伪造根目录、
   同大小篡改、缺条目、旧版本 marker、畸形 JSON 或 guard 哈希不一致都会抛出
   `SERVER_BUNDLE_INTEGRITY_FAILED`。随后 `verifyServerLaunchPlan()` 还要求启动计划
   `loader` 含 `neoforge`、主类恰为
   `cpw.mods.bootstraplauncher.BootstrapLauncher`、`modCount === payload.clarkMods`；
   Vanilla 或错误 NeoForge 计划同样在 spawn 前失败。
3. **版本绑定 guard 校验（VERSION-BINDING-GUARD-BYPASS P2）**：
   `verifyCompanionGuard(gameRoot, resourceRoot, versionId)` 从 `payload.guardJar` 的
   `versions/<id>/mods/...` 解析出唯一允许的服务器实例目录（Clark）。
   `handleLaunch()` 在 `gameRunner.start()` 前把玩家实际请求的 `requestedVersionId`
   传入；若选择 `1.21.1`、`neoforge-21.1.268` 或其他任何非 Clark 版本，立即抛出
   `GUARD_INTEGRITY_FAILED`，消息为“所选版本不包含初芽进服守卫，仅初芽服务器实例
   Clark 可启动”，不会创建 Java 进程。
4. **启动前 guard 完整性校验（Round8C 保持关闭）**：`handleLaunch()` 在构建完启动
   计划后、调用 `gameRunner.start()` 前读取安装包 `resources/game/payload.json`，
   校验 `guardJar` 安全相对路径与 `guardSha256`；流式计算目标 guard JAR 的
   SHA-256，并扫描 `versions/*/mods/chuyaguard-*.jar` 确认只有一份且正是 payload
   指定路径。缺失、不可读、哈希不符、额外副本或畸形 marker 都会抛出
   `GUARD_INTEGRITY_FAILED`，不会生成 Java 进程。
5. **packaged renderer 环境变量隔离（Round8C 保持关闭）**：只有 `!app.isPackaged`
   时才读取 `process.env.ELECTRON_RENDERER_URL`；同一取值同时用于
   `mainNavigationPolicy.devServerUrl` 与 `loadURL`。packaged 包始终加载
   `file://.../out/renderer/index.html`。
6. **UI 只允许服务器实例**：设置页从 bootstrap 读取
   `launcher.defaultVersion`，禁用其他版本并标注 `（非初芽服务器实例）`；首页在
   所选版本不是服务器实例时禁用启动按钮并在 title 说明；appStore 扫描后优先选择
   `defaultVersion`（回退 `Clark`）。版本列表保留，但只有服务器整合包可启动。

Round8E 当时的 `handleLaunch()` 顺序为：

```text
buildLaunchPlan
  -> verifyServerBundle
  -> verifyCompanionGuard(gameRoot, resourceRoot, requestedVersionId)
  -> verifyServerLaunchPlan(plan.summary, bundle.payload.clarkMods)
  -> gameRunner.start(plan, ...)
```

当时任一步失败都会在 `gameRunner.start()` 之前返回错误，不创建 Java 进程。当前源码
已删除这些校验，仅保留外置登录/authlib 与 payload-materializer 文件哈希校验。

`CHUYA_CAPTURE_PATH` / `CHUYA_CAPTURE_DELAY` 保留为内部验收脚本依赖的取证钩子。
这是已记录的 test-only hook，仅在构建方控制的安装验收环境中使用；按本轮要求不作为
P0/P1 问题处理。真实玩家包仍不应主动设置这些变量。

## 产物

- 安装器：`release/ChuyaLauncher-INTERNAL-ACCEPTANCE-ROUND8E-Setup-1.0.0.exe`
- 增量块映射：`release/ChuyaLauncher-INTERNAL-ACCEPTANCE-ROUND8E-Setup-1.0.0.exe.blockmap`
- 校验文件：`release/SHA256SUMS.txt`
- 构建报告：`release/release-report.json`
- payload 校验：`release/payload-verification.json`
- 安装验收：`release/install-verification.json`

安装器内包含启动器、`authlib-injector.jar` 和完整 Clark `.minecraft` 载荷。安装完成后，
启动器首次运行时把游戏文件注入用户目录；后续启动只做完整性修复，不重复完整复制。

每次 `build-release` 会在打包前清理输出目录中的旧安装器、旧 blockmap、旧
`install-verification.json`、`win-unpacked` 和 NSIS 中间文件；打包完成后再删除
`win-unpacked`、`builder-debug.yml` 与 `*.nsis.7z`。最终产物目录只保留当前安装器、
其 blockmap 与报告文件。`SHA256SUMS.txt` 至少包含当前安装器本体及其 blockmap；
`release-report.json` 的 `artifacts` 数组列出每个产物的路径、字节数和 SHA256，并记录
`sourceFreeze` 与 `buildFreeze`。

## 构建环境

- Windows 10/11 x64
- Node.js 与 npm
- 项目依赖已通过 `npm install` 安装
- 本地 Electron 发行目录：`node_modules/electron/dist`
- 至少 15 GB 可用磁盘空间（构建中间文件、安装器和测试副本）
- 完整 JDK 21（`java.exe` 和同目录 `javac.exe` 都必须可运行）

构建脚本显式使用本地 Electron 发行目录，避免构建时重新下载 Electron。
在无法直接访问 GitHub 的网络中，脚本默认用 `npmmirror.com` 镜像获取
electron-builder 的 NSIS/winCodeSign 工具链；如维护者已有本地缓存，也可通过
`ELECTRON_BUILDER_BINARIES_MIRROR` 覆盖镜像地址。

真实载荷测试需要一个完整 JDK。`build-release.ps1` 在启用真实载荷测试时会：

1. 优先验证 `CHUYA_JAVA_PATH` 指向的 `java.exe` 以及同目录 `javac.exe`；
2. 未设置时依次尝试 `%JAVA_HOME%\bin\java.exe` 和
   `D:\service\DreamPhone1.3-UI\source\JDK21\bin\java.exe`；
3. 如果显式路径无效，立即以清晰错误失败，不会静默退回损坏的
   `C:\Program Files\Java\jdk-21.0.10`。

本机验证使用：

```powershell
$env:CHUYA_JAVA_PATH='D:\service\DreamPhone1.3-UI\source\JDK21\bin\java.exe'
$env:CHUYA_REAL_PAYLOAD=(Resolve-Path 'resources\game\.minecraft').Path
```

## 一键构建

在 PowerShell 中执行：

```powershell
cd D:\service\服务器mods\sproutlancher\launcher
$env:CHUYA_JAVA_PATH='D:\service\DreamPhone1.3-UI\source\JDK21\bin\java.exe'
$env:CHUYA_REAL_PAYLOAD=(Resolve-Path 'resources\game\.minecraft').Path
npm run verify-payload
npm run build-release -- -BackendUrl https://launcher.103-79-184-61.sslip.io -InternalAcceptance
Remove-Item Env:\CHUYA_JAVA_PATH, Env:\CHUYA_REAL_PAYLOAD
```

`-BackendUrl` 是启动器唯一允许访问的初芽后端 API 根地址，构建时写入安装包
`resources/config/launcher.json`，玩家端没有修改入口。该参数必填，没有默认值、
环境变量回退或占位域名回退；构建结束后脚本会恢复工作区中已有的 `resources/config/launcher.json`
（仓库默认文件使用当前 IP 派生地址，方便直接执行 `npm run package`）。
该 JSON 必须写成无 BOM 的 UTF-8；启动器虽然兼容读取 BOM，但构建端不得主动产生
BOM（Windows PowerShell 5.1 的 `Set-Content -Encoding UTF8` 会带 BOM，需用
`[System.IO.File]::WriteAllText(..., [System.Text.UTF8Encoding]::new($false))`）。

生产构建只接受 `https://`，并拒绝 `localhost`、回环地址与未指定地址，以及带账号密码
或查询参数的地址。正式发布前必须换成实际部署的 HTTPS 域名，绝不能用占位域名交付玩家。
私网字面量与 DNS 解析级私网固定目前仍是已知 P3，详见“已知边界”。

内部验收构建额外加 `-InternalAcceptance`，并使用 `example.com` 占位地址：

```powershell
npm run build-release -- -BackendUrl https://launcher.103-79-184-61.sslip.io -InternalAcceptance
```

此时产物命名为 `ChuyaLauncher-INTERNAL-ACCEPTANCE-ROUND8E-Setup-1.0.0.exe`，会生成
`NOT-FOR-PRODUCTION.txt`，且 `release-report.json` 标记
`releaseChannel=internal-acceptance`、`productionReady=false`、`warning=NOT FOR PRODUCTION`。
不带 `-InternalAcceptance` 时，`example.com` 占位域名会被直接拒绝。

仅当你需要在本机或隔离环境验证非生产链路时，才可显式使用 `-AllowInsecureHttp` 允许
`http://`。该开关不得与 `-InternalAcceptance` 同时使用；产物会命名为
`ChuyaLauncher-INSECURE-HTTP-ROUND8E-Setup-1.0.0.exe`，报告标记
`releaseChannel=insecure-http-test`、`productionReady=false`。正常生产构建永远不接受 HTTP。

只验证 URL 与配置生成、不执行完整打包时，可使用内部维护参数 `-ValidateConfigOnly`。

`build-release` 依次执行：

1. 校验 `src` 冻结清单：文件集合必须完全一致，逐文件 size/SHA256 与 aggregate 都必须匹配。
2. 校验 build-freeze 清单：脚本、构建配置、payload 标记、authlib、品牌资源、guard JAR 与
   companion-mod 源 JAR 逐项哈希；payload 另做 14,476 文件的全量文件集 SHA256。
3. 验证 payload 结构、文件数、字节数、guard 哈希与私有文件排除规则。
4. 校验并写入生产只读后端地址配置。
5. 在 `.packaging/test-temp` 中运行单元/集成测试；默认包含真实 payload 测试，并校验完整 JDK。
6. 执行 TypeScript 类型检查与应用构建。
7. 使用本地 Electron 发行版构建 Windows x64 NSIS 安装器。
8. 生成 `SHA256SUMS.txt` 和 `release-report.json`；报告包含 `sourceFreeze` 与 `buildFreeze`。

只要任一步失败，脚本就会以非零退出码结束，不会把失败构建标为发布版。

## 构建冻结

构建前由维护者显式生成并冻结：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\generate-source-freeze.ps1
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\generate-build-freeze.ps1
```

生成 `launcher/test-results/build-freeze-manifest.json`，当前覆盖 32 个直接影响最终包内容的
输入文件：

- `scripts/build-release.ps1`、`verify-install.ps1`、`verify-payload.ps1`、`copy-game.ps1`
- `scripts/generate-build-freeze.ps1`、`generate-source-freeze.ps1`、`freeze-common.ps1`
- `scripts/host-policy.ps1`、`test-host-policy.ps1`
- `scripts/xmp-cleanup.ps1`、`clean-payload-xmp.ps1`、`test-xmp-cleanup.ps1`
- `scripts/installer-evidence.ps1`、`test-installer-evidence.ps1`
- `scripts/payload-log-evidence.ps1`、`test-payload-log-evidence.ps1`
- `scripts/check-login-surface.mjs`
- `test-results/src-freeze-manifest.json`
- `package.json`、`package-lock.json`、`electron.vite.config.ts`、`tsconfig*.json`、`vitest.config.ts`
- `resources/game/payload.json`、`resources/authlib-injector.jar`、payload 内 guard JAR、`build/icon.ico`
- `resources/brand/**`

source freeze 当前覆盖：

```text
launcher/src/** + launcher/tests/**
```

当前为 71 个文件。不要只冻结 `src/`；测试替换也必须触发构建失败。

另外记录：

- `payloadDigest.files` / `payloadDigest.bytes` / `payloadDigest.markerSha256`
- `payloadDigest.guardSha256`
- `payloadDigest.fileSetSha256`：对 `resources/game/.minecraft` 下全部 14,476 个文件的
  `相对路径:字节数:SHA256` 行做 UTF-8 SHA-256
- `externalFiles`：`../companion-mod/build/libs/chuyaguard-1.0.0.jar`，必须与 payload 内
  guard JAR 哈希一致

只验证冻结、不打包：

```powershell
powershell -ExecutionPolicy Bypass -File scripts\build-release.ps1 `
  -BackendUrl https://launcher.103-79-184-61.sslip.io -InternalAcceptance -ValidateFreezeOnly
```

`build-release` 会重新计算所有冻结哈希并写入 `release-report.json` 的 `buildFreeze` 字段；
任何脚本、配置或 payload 文件变化都会使构建失败，必须重新生成冻结清单并走完整验收。

## 安装验收

在安装器已生成后执行：

```powershell
cd D:\service\服务器mods\sproutlancher\launcher
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\verify-install.ps1 `
  -InstallerPath release\ChuyaLauncher-INTERNAL-ACCEPTANCE-ROUND8E-Setup-1.0.0.exe `
  -ExpectedBackendUrl https://launcher.103-79-184-61.sslip.io
```

验收脚本会：

- 静默安装到 `D:\service\temp\chuya-install-verify\app`。
- 使用隔离的 `--user-data-dir`，不污染真实玩家数据。
- 验证安装后的 exe、authlib-injector、payload、Clark 与 guard 文件。
- 对安装器和 blockmap 的 SHA256/大小与 `release-report.json`、`SHA256SUMS.txt` 三方交叉核对。
- 依次执行首启注入、二次启动快路径、半截复制修复、旧 marker 修复四次启动。
- 每次启动前删除同名旧截图和旧登录面证据；主窗口截图必须晚于本次启动时间并带 PNG 魔数，
  否则判 FAIL。主窗口截图只用于证明启动/注入/动画帧，不作为登录界面证据。
- 每次启动使用独立 CDP 端口，读取真实登录页 DOM，断言出现
  「归巢 / 进入初芽 / 注册初芽通行证」且可见文本不含 `localhost`、`127.0.0.1`、
  `0.0.0.0`、`[::]`、`::1` 等本机标识；保存 `<label>-login-surface.png` 与
  `<label>-login-surface.json`，并要求 PNG/JSON 均晚于本次启动时间。
- 从安装包内 `payload.json` 派生文件数/字节数/guard 哈希，并与 `release-report.json`
  的 `payload` 交叉核对，避免硬编码多真值。
- 验证存档、`options.txt` 与版本内用户配置不被覆盖。
- 保存截图、日志和 `install-verification.json`；默认随后静默卸载并验证用户数据仍保留。

当前 Round8E 真包验收结果为 101 checks / 0 failures。四次 CDP 登录面截图均为真实
“归巢”登录页；`second-run.png` 等主窗口截图不得被描述为登录界面证据。

测试目录与真实用户目录完全分离。脚本不会对真实 `%APPDATA%\ChuyaLauncher` 做写入或删除。

## 玩家数据与升级

默认游戏数据目录：

```text
%APPDATA%\ChuyaLauncher\game\.minecraft
清理标记：%APPDATA%\ChuyaLauncher\game\.payload-complete.json
应用日志：%APPDATA%\ChuyaLauncher\logs
```

升级启动器时直接运行新版安装器覆盖安装。启动器仍使用同一用户数据目录；payload 清单
指纹变化时只补齐/更新核心文件，玩家数据保护规则见 `PAYLOAD_POLICY.md`。

如修复后仍无法启动，可先退出启动器并备份整个
`%APPDATA%\ChuyaLauncher\game\.minecraft`，再删除 `.payload-complete.json` 后重新启动以
触发校验与修复。**不要**通过删除玩家目录来“重装”。

## 卸载与备份

优先使用 Windows“应用和功能”或安装目录内的卸载器。当前安装器设置了
`deleteAppDataOnUninstall=false`，卸载程序不会主动删除用户数据。

完整备份至少包含：

```text
%APPDATA%\ChuyaLauncher\game\.minecraft\saves
%APPDATA%\ChuyaLauncher\game\.minecraft\options.txt
%APPDATA%\ChuyaLauncher\game\.minecraft\config
%APPDATA%\ChuyaLauncher\game\.minecraft\versions\Clark\config
%APPDATA%\ChuyaLauncher\game\.minecraft\versions\Clark\kubejs
%APPDATA%\ChuyaLauncher\game\.minecraft\versions\Clark\tacz
```

## 已知边界

- payload marker v3 记录源元数据指纹与每个文件的 SHA-256 清单；目标目录中的非用户保护
  文件每次启动都会按内容哈希复核，同大小篡改可被检测并修复。代价是大载荷启动时会读取
  目标文件做完整性校验；发布包本身仍必须通过 `SHA256SUMS.txt` 校验。
- 历史（Round8E，已移除）：启动前 guard 校验当时是**启动器本地**的完整性闸门。该闸门
  会阻止任意版本启动，现已删除；payload 注入仍由 `payload-materializer` 按文件哈希校验。
  第三方启动器绕过客户端仍需由服务端白名单、插件或反作弊策略强制。
- 历史（Round8E）：托管 gameRoot 当时只在 packaged 模式强制。当前启动器允许任意包含
  `versions` 目录的 `.minecraft`；`CHUYA_MINECRAFT_PATH` 仍只在开发模式读取。
- 当前环境没有可用的初芽皮肤站、SMTP 邮箱验证环境与真实 Minecraft 服务器，因此真实
  Yggdrasil 登录、皮肤加载、注册邮件验证、自动直连、断线重连和游戏内 ESC 退出只能验证
  JAR/启动参数/安装流程，不能宣称已完成线上端到端验收。
- `CHUYA_CAPTURE_PATH` / `CHUYA_CAPTURE_DELAY` 是为 `verify-install.ps1` 保留的取证钩子；
  已接受为 test-only hook，不列为 P0/P1。生产运维不得主动设置这些变量。
- **P3 已知项**：后端地址策略只拒绝回环与未指定地址，私网字面量
  （如 `192.168.x.x`、`10.x.x.x`）和 DNS 解析到私网的域名未被拦截；后端公告分页
  `page` 参数没有上界；安装后启动器与用户 game 目录合计占用约 4.17 GB 磁盘。
- 安装器和未签名可执行文件在部分机器上会触发 SmartScreen；正式发布应由维护者配置
  代码签名证书。

## 历史说明

`Round8D`、`Round8C`、`Round8B` 安装器、`round8d-*`/`round8c-*`/`round8b-*` 日志、
旧摘要和旧截图只用于追溯上一版验收过程，均已被 Round8E 取代，不得作为当前交付、
当前哈希或当前安装验收依据。独立审计报告
`.packaging/round8-independent-audit/AUDIT_REPORT.md` 保留原名，它是 Round8C 两项
修复、Round8D 版本绑定修复与 Round8E 游戏目录替换 P2 的问题来源和历史基线，不代表
Round8E 的最终构建状态。
