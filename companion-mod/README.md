# Chuya Guard

`Chuya Guard` 是“初芽”服务器专用启动器配套的 NeoForge 客户端模组，目标环境：

- Minecraft **1.21.1**
- NeoForge **21.1.268**
- 客户端 Java **21**

它实现启动器需要的三项硬约束：

1. 启动器通过 JVM 参数指定服务器后，客户端跳过标题页并直接连接。
2. 连接失败或中途断线时自动重连，不提供“返回主菜单”的按钮。
3. 玩家按 ESC 打开暂停菜单时直接退出游戏，启动器检测到进程结束后恢复窗口；聊天、背包等界面里的 ESC 仍按原版逻辑先关闭当前界面。

## 安装

构建完成后，将：

```text
companion-mod/build/libs/chuyaguard-1.0.0.jar
```

放入目标客户端版本目录的 `mods/`，例如：

```text
.minecraft/versions/Clark/mods/chuyaguard-1.0.0.jar
```

如果整合包通过 `.minecraft/mods` 加载模组，也可以放到全局 `mods/` 目录。只需安装到客户端，不需要服务端安装。

## 启动参数

启动器需要把以下 JVM 系统属性传给游戏：

| 属性 | 默认值 | 说明 |
| --- | --- | --- |
| `-Dchuya.serverHost=...` | 空 | 服务器域名或 IP；留空时模组完全惰性 |
| `-Dchuya.serverPort=25565` | `25565` | 服务器端口 |
| `-Dchuya.forceConnect=true` | 跟随 `autoReconnect` | 是否在启动时自动直连服务器；与断线重试解耦 |
| `-Dchuya.autoReconnect=true` | 有 host 时为 `true` | 断线后是否自动重试；不控制启动直连、菜单拦截或 ESC 策略 |
| `-Dchuya.exitOnPause=true` | 有 host 时为 `true` | ESC 暂停时是否退出客户端 |
| `-Dchuya.allowMultiplayerScreen=false` | 有 host 时为 `false` | 是否允许打开原版多人服务器列表；关闭时强制回到初芽重连页 |
| `-Dchuya.reconnectDelaySeconds=5` | `5` | 重连倒计时，限制 1–120 秒 |
| `-Dchuya.serverName=初芽` | `初芽` | 重连界面显示名 |

示例：

```text
-Dchuya.serverHost=mc.example.com
-Dchuya.serverPort=25565
-Dchuya.forceConnect=true
-Dchuya.autoReconnect=true
-Dchuya.exitOnPause=true
-Dchuya.allowMultiplayerScreen=false
-Dchuya.serverName=初芽
```

注意：

- `autoReconnect` 只控制“断线后是否自动重试”。启动直连由 `forceConnect`（未提供时回退到 `autoReconnect`，兼容旧启动器）控制。
- `allowMultiplayerScreen=false` 始终拦截原版多人菜单，并始终移除连接界面的取消按钮/拦截 ESC，不依赖 `autoReconnect`。
- 如果 `forceConnect=false`、`autoReconnect=false`、`exitOnPause=false` 且 `allowMultiplayerScreen=true`，即使提供了 host，模组也不会接管界面。
- 如果 `autoReconnect=false` 且 `allowMultiplayerScreen=false`，多人菜单仍不可打开；断线后显示不可退出的“自动重连已关闭，请返回启动器”界面，不会回退到可退出的标题页。

## 行为细节

- 进入标题页时替换为“初芽 · 重新连接”界面并开始直连。
- 连接界面移除原版“取消”按钮，避免玩家中断进服。
- 强制直连开启且 `allowMultiplayerScreen=false` 时，原版多人服务器列表被替换为初芽重连界面。
- 连接失败/断线界面被替换为无退出按钮的倒计时重连界面。
- `autoReconnect=false` 时，连接失败/断线界面显示“自动重连已关闭，请按 ESC 返回启动器”，不会自动重试，也不会露出标题页。
- 重连界面或连接界面按 ESC 会正常结束客户端进程。
- 游戏内按 ESC：原版打开暂停菜单的事件被取消，随后调用 `Minecraft.stop()`；不会出现“断开连接”按钮。
- 聊天、背包等界面按 ESC：这些界面会先按原版规则关闭；下一次在无界面状态按 ESC 才退出。
- 未设置任何 `chuya.*` 参数时，模组不注册事件，不影响普通整合包。

## 构建

环境要求：JDK 21、Gradle 9.x。

```powershell
cd companion-mod
D:\service\gradle-9.4.1\bin\gradle.bat build
```

如果你已经生成 wrapper，也可以：

```powershell
.\gradlew.bat build
```

构建产物：

```text
build/libs/chuyaguard-1.0.0.jar
```

## 验证边界

- 编译、资源打包、JAR 内容、配置解析与 A/B/C/D 组合策略自测可在本机离线验证：`gradle selfTest`。
- 自测会直接驱动真实的 `TitleScreen`、`JoinMultiplayerScreen`、`DisconnectedScreen`、`PauseScreen` 与反射构造的 `ConnectScreen`，验证菜单拦截、取消按钮移除、ESC 停止、断线不退回标题等组合行为。
- “游戏内 ESC 退出”和“断线自动重连”依赖真实 Minecraft 客户端、NeoForge 模组加载环境以及一个可连接的服务器，当前工作区没有运行中的服务器，因此完整交互行为需要在部署后的测试客户端验证。实现使用 1.21.1 的 `ScreenEvent.Opening`、`ConnectScreen.startConnecting` 和 `Minecraft.stop()` 官方 API，不依赖反射或硬编码混淆名。

## 许可

本项目代码为 All Rights Reserved（与初芽项目保持一致）。NeoForge 和 Minecraft 的依赖遵循各自许可；本仓库不包含其源码或游戏资源。

