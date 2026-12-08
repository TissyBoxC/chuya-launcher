# Chuya Guard

`Chuya Guard` 是“初芽”启动器的 NeoForge 客户端守护模组，目标环境：

- Minecraft **1.21.1**
- NeoForge **21.1.268**
- 客户端 Java **21**

它不是服务器专用模组。把 jar 放进任意 NeoForge 1.21.1 整合包的 `mods/` 后，可以在
`config/chuyaguard-common.toml` 中填写服务器地址；也可以继续由启动器通过
`-Dchuya.*` 参数传入地址。没有配置任何服务器地址时，模组完全惰性，不影响普通整合包。
启动器启动其他 Minecraft 版本时可以不安装本模组；外置登录仍由启动器本身强制执行。

模组负责三件事：

1. 启动时自动连接配置的服务器。
2. 连接失败/断线时显示失败原因分类（服务器未启动、网络异常、维护中等）以及
   **立即重连**按钮；即使关闭自动重连，按钮仍然可用。
3. 游戏中按 ESC 直接退出游戏并返回启动器；不会出现“返回主菜单”或“取消进服”的出口。

> 外置登录、账号注册、皮肤站角色选择由启动器负责。本模组不提供离线登录，也不保存账号密码。
>
> 本模组是客户端体验与提示层，不是反作弊：玩家可以修改本地 TOML 或删除 JAR。
> 需要强制准入时，请在服务端配置白名单、模组校验或其他服务端策略。

## 安装

构建完成后，将：

```text
companion-mod/build/libs/chuyaguard-1.0.0.jar
```

放入目标客户端版本目录的 `mods/`，例如：

```text
.minecraft/versions/<版本名>/mods/chuyaguard-1.0.0.jar
```

也可以放入全局 `.minecraft/mods/`。只需要安装在客户端，不需要服务端安装。

## 配置服务器地址

第一次启动后，NeoForge 会生成：

```text
.minecraft/config/chuyaguard-common.toml
```

编辑其中的 `serverAddress`：

```toml
enabled = true
serverAddress = "mc.example.com:25565"
serverName = "初芽"
autoConnect = true
autoReconnect = true
reconnectDelaySeconds = 5
exitOnPause = true
allowMultiplayerScreen = false
```

`serverAddress` 支持三种写法：

| 写法 | 示例 |
| --- | --- |
| 域名或 IPv4，使用默认端口 25565 | `mc.example.com` |
| 域名/IP + 端口 | `mc.example.com:25570` |
| 方括号 IPv6 + 端口 | `[2001:db8::1]:25565` |

也可以在游戏的 **模组 → Chuya Guard → 配置** 中直接修改这些选项。NeoForge 会自动生成配置界面。

### 配置优先级

1. `enabled = false` 时模组完全不接管界面（显式关闭优先）。
2. `serverAddress` 非空时，配置文件是**唯一权威来源**：地址、端口、服务器名、重连延迟、
   `autoConnect`、`autoReconnect`、`exitOnPause`、`allowMultiplayerScreen` 全部取配置值，
   启动器 `-Dchuya.*` 不再生效。
3. `serverAddress` 留空时，**整体回退**到启动器传入的 `-Dchuya.*`：host、port、serverName、
   reconnectDelaySeconds，以及 `forceConnect` / `autoReconnect` / `exitOnPause` /
   `allowMultiplayerScreen` 四个开关全部以启动器参数为准。NeoForge 首次启动生成的 TOML
   默认值（例如 `autoConnect = true`）不会覆盖启动器下发的策略。
4. 两者都没有服务器地址时，模组完全惰性，不注册任何界面拦截，普通整合包行为不变。

> 这意味着：用启动器启动时，即使 `config/chuyaguard-common.toml` 已生成，后台下发的
> `autoConnect=false`、`exitOnPause=false`、`allowMultiplayerScreen=true` 等策略仍然有效；
> 手动安装时只需在 TOML 中填入 `serverAddress`，即可脱离启动器独立使用。

## 启动器参数（兼容旧版）

启动器仍可继续传递以下 JVM 系统属性：

| 属性 | 默认值 | 说明 |
| --- | --- | --- |
| `-Dchuya.serverHost=...` | 空 | 服务器域名或 IP；配置文件的 `serverAddress` 非空时不使用 |
| `-Dchuya.serverPort=25565` | `25565` | 服务器端口 |
| `-Dchuya.forceConnect=true` | 跟随 `autoReconnect` | 是否在启动时自动直连服务器；与断线重试解耦 |
| `-Dchuya.autoReconnect=true` | 有 host 时为 `true` | 断线后是否自动重试；不控制启动直连、菜单拦截或 ESC 策略 |
| `-Dchuya.exitOnPause=true` | 有 host 时为 `true` | ESC 暂停时是否退出客户端 |
| `-Dchuya.allowMultiplayerScreen=false` | 有 host 时为 `false` | 是否允许打开原版多人服务器列表 |
| `-Dchuya.reconnectDelaySeconds=5` | `5` | 重连倒计时，限制 1–120 秒 |
| `-Dchuya.serverName=初芽` | `初芽` | 重连界面显示名 |

## 连接失败提示

连接失败后，界面会显示：

- 失败分类标题，例如“服务器未启动或端口未开放”“网络连接异常”“服务器正在维护或暂未开放”；
- 一条可操作的建议；
- 服务器返回的原始错误详情（截断到可读长度）；
- **立即重连**按钮，点击后立即开始下一次连接，不必等待倒计时；
- 自动重连倒计时（若 `autoReconnect = true`）；
- 按 ESC 退出游戏并返回启动器的提示。

当前内置分类：

| 分类 | 典型原因 |
| --- | --- |
| 服务器未启动 | `Connection refused`、端口未开放 |
| 网络异常 | 超时、DNS 解析失败、连接重置、网络不可达 |
| 服务器维护 | `Server closed`、重启中、维护中、白名单限制 |
| 版本不匹配 | 客户端/服务端版本或模组不一致 |
| 登录验证失败 | 外置登录会话失效、`Invalid session` |
| 服务器已满 | 在线人数达到上限 |
| 已被封禁 | 账号被服务器封禁 |
| 未知错误 | 服务端返回了无法识别的信息 |

## 行为细节

- 进入标题页时替换为“初芽 · 正在连接”界面并开始直连。
- 连接界面移除原版“取消”按钮，连接期间按 ESC 会结束客户端进程。
- 原版多人服务器列表被替换为初芽重连界面（除非 `allowMultiplayerScreen = true`）。
- 连接失败/断线界面被替换为带失败原因和“立即重连”按钮的界面。
- `autoReconnect = false` 时不会自动倒计时重连，但“立即重连”按钮仍然可用。
- 重连界面没有“返回主菜单”按钮；ESC 会正常结束客户端进程。
- 游戏内按 ESC：原版暂停菜单事件被取消，随后调用 `Minecraft.stop()`，不会出现“断开连接”按钮。
- 聊天、背包等界面按 ESC：先按原版规则关闭当前界面；下一次在无界面状态按 ESC 才退出。
- 未配置服务器地址时，模组不接管任何界面。

## 构建

环境要求：JDK 21、Gradle 9.x。

```powershell
cd companion-mod
gradle build
```

构建与自测：

```powershell
gradle selfTest
```

产物：

```text
build/libs/chuyaguard-1.0.0.jar
```

自测覆盖：

- 配置优先级、地址解析、IPv4/IPv6、端口和布尔值回退；
- 旧版 `-Dchuya.*` 参数兼容；
- 菜单拦截、取消按钮移除、ESC 停止、断线不退回标题等组合；
- 连接失败原因分类（中英文关键词）；
- 自动重连关闭时“立即重连”按钮仍然存在；
- 真实 `DisconnectedScreen` 的 `DisconnectionDetails.reason()` 提取。

## 验证边界

- 编译、资源打包、JAR 内容、配置解析和纯 Java 行为自测可在本机离线验证。
- “游戏内 ESC 退出”“真实服务器断线重连”依赖完整 Minecraft 客户端、NeoForge 模组加载环境以及可连接的服务器；需要在部署后的测试客户端验证。
- 实现使用 1.21.1 的 `ScreenEvent.Opening`、`ConnectScreen.startConnecting`、`DisconnectionDetails.reason()` 和 `Minecraft.stop()` 官方 API。

## 许可

本项目代码为 All Rights Reserved（与初芽项目保持一致）。NeoForge 和 Minecraft 的依赖遵循各自许可；本仓库不包含其源码或游戏资源。
