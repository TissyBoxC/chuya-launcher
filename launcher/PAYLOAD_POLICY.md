# 游戏文件注入策略

安装包内嵌的 `.minecraft` 会在首次运行时复制到：

```text
%APPDATA%\ChuyaLauncher\game\.minecraft
```

注入状态以 `%APPDATA%\ChuyaLauncher\game\.payload-complete.json` 为准。当前标记版本为 **3**。

## 完成标记（marker v3）

标记文件包含：

- `version`：固定为 `3`。v1/v2 标记一律视为无效，会触发完整校验与重建。
- `sourceFingerprint`：源载荷路径 + 每个源文件的相对路径、字节数、`mtime` 组成的 SHA-256 指纹。
- `fingerprint`：`files` 清单（路径、字节数、每个文件的 SHA-256）的 SHA-256 指纹。
- `fileCount` / `totalBytes`：清单文件数与总字节数，必须与 `files` 完全一致。
- `files`：每个载荷文件的 `{ path, size, sha256 }`。
- `source` / `target` / `completedAt`：源目录、目标目录与完成时间。

只有全部非用户文件都通过内容校验后，才会原子写入新标记。复制中断、标记缺失、标记损坏、目标文件丢失或目标文件内容被修改时，下次启动都会进入修复流程。

## 每次启动的校验顺序

1. 扫描源载荷全部文件，计算源元数据指纹（路径、大小、`mtime`）。
2. 如果 marker 的 `sourceFingerprint`、文件数、总字节数与当前源完全一致，直接复用 marker 中的 SHA-256，避免每次重算约 2 GB 的源文件。
3. 如果源有任何变化（包括同尺寸内容更新），重新计算全部源文件的 SHA-256，并上报“校验源文件”进度。
4. 对目标目录中的每个**非用户保护文件**计算 SHA-256 并与源清单比对。只比较大小和时间不足以发现同尺寸篡改，因此 `AAAAAA -> BBBBBB` 这类同尺寸损坏也会被识别并重新复制。
5. 缺失或内容不一致的核心文件会从源复制；复制完成后再次核对字节数。
6. 全部文件通过校验后写入 marker v3；否则保留旧标记并抛错，下一次启动继续修复。

## 永不覆盖的玩家数据

目标目录中已存在的下列目录与文件会被保留，修复时只补齐缺失文件，不按大小、时间或哈希覆盖：

- `saves/`
- `logs/`
- `crash-reports/`
- `screenshots/`
- `config/`
- `defaultconfigs/`
- `kubejs/`
- `tacz/`
- `resourcepacks/`
- `shaderpacks/`
- `options.txt`
- `optionsof.txt`
- `servers.dat`
- `servers.dat_old`
- `usercache.json`
- `launcher_profiles.json`
- `launcher_accounts.json`

如果这些文件在首次安装时不存在，会复制整合包提供的默认版本；一旦玩家目录中已存在，则永不覆盖。

## 可修复的核心文件

以下内容属于整合包运行所需文件，目标缺失或内容不一致时会重新复制：

- `versions/`
- `libraries/`
- `assets/`
- `mods/`
- 其他未列入玩家数据清单的载荷文件

## 进度事件

`BootstrapProgress` 会依次上报：

1. 源文件哈希校验（仅在源变化或 marker 不可用时）
2. 目标文件完整性检查
3. 缺失/损坏文件复制
4. `done: true` 且 `progress: 1`

失败时会附带 `error` 字段。首次全量注入约 14,476 个文件、2.18 GB；第二次启动只做哈希校验，不复制文件。

## Editor / TACZ XMP 元数据清理

整合包中的部分 TACZ/编辑器资源带有 `creatorAtom:uncProjectPath` 等创作者本地绝对路径。
这类路径可能泄露打包机用户名、目录结构或内部工作路径，因此载荷入库前必须清理：

1. `copy-game.ps1` 递归扫描所有 `*.xmp`。
2. 同时打开所有 `*.zip`，扫描其内部 `.xmp` entry。
3. 删除 `creatorAtom:uncProjectPath`，并删除值为 Windows 盘符/UNC 的 creator
   绝对路径字段。
4. ZIP 使用 Update 模式重写 XMP entry；其他 entry 的数量、名称和内容保持不变。
5. 清理后重新打开 ZIP 验证可读，并再次扫描确认 0 命中。
6. `verify-payload.ps1` 对发布前载荷再次执行
   `payload-xmp-no-creator-absolute-paths`。

当前 Round6 载荷：14,476 files / 2,183,990,225 bytes，41 个 XMP，0 个 creator
绝对路径命中。XMP/ZIP 回归见
`test-results/round6-final-xmp-cleanup-ps5.log` 与
`test-results/round6-final-xmp-cleanup-ps7.log`。
