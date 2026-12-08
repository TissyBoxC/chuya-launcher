# 初芽 · Blessing Skin Yggdrasil Connect 补丁

本目录保存初芽启动器所需的 Blessing Skin `yggdrasil-connect` 插件补丁，
用于让“拖拽外置登录按钮”在启动器中形成完整闭环。

## 补丁内容

`OIDCController.php` 在 `passportCallback()` 的
`Yggdrasil.PlayerProfiles.Select` 分支中增加两项行为：

1. **单角色自动选中**：皮肤站账号只有一个角色时，直接写入
   `code_id_to_uuid` 并回到 Janus，不再显示一次多余的“选择角色”页面。
2. **无角色明确回传**：账号没有角色时不再停留在“你没有可用的角色”死页面，
   而是向 Janus 回传
   `error=access_denied&error_description=no_available_profiles`，
   由启动器展示“创建游戏角色”引导。

`OIDCController.patch` 是对应上游原文件的 unified diff；
`OIDCController.php` 是可直接覆盖部署的完整文件。

## 部署位置

```text
/opt/1panel/www/sites/blessing-skin/index/plugins/yggdrasil-connect/src/Controllers/OIDCController.php
```

覆盖后执行：

```bash
docker restart php81-blessing
docker exec php81-blessing php -l /www/sites/blessing-skin/index/plugins/yggdrasil-connect/src/Controllers/OIDCController.php
```

## Janus OAuth 客户端回调地址

启动器使用 RFC 8252 回环地址完成授权码回调：

```text
http://127.0.0.1/yggc/launcher
```

Janus 读取 Blessing Skin 的 `oauth_clients` 表（client id `1`）。需要把该
地址追加到 `redirect` 字段（端口可变化，路径必须一致）：

```sql
UPDATE oauth_clients
SET redirect = CONCAT(redirect, ',http://127.0.0.1/yggc/launcher')
WHERE id = 1 AND redirect NOT LIKE '%http://127.0.0.1/yggc/launcher%';
```

执行后建议重启 `chuya-janus` 容器使客户端元数据缓存失效。
