# Blessing Skin 零点击外置登录授权补丁

## 目的

Blessing Skin 用户中心的“外置登录”按钮拖入初芽启动器后，启动器会打开系统浏览器完成
Yggdrasil Connect（Janus）授权。默认情况下，皮肤站的 `/oauth/authorize` 页面会要求用户
再点一次“授权”。

本补丁只针对 Janus 的共享客户端 `client_id = 1`，且仅在 Janus 交互携带
`prompt=consent` 时，自动提交 Blessing Skin 自带的 approve 表单。用户已经登录皮肤站时，
浏览器会直接跳回启动器，无需再点授权按钮。未登录皮肤站时仍需先登录一次。

## 适用版本

- Blessing Skin 6.x（当前生产为 6.0.2）
- yggdrasil-connect 插件（Janus 共享客户端 id = 1）
- 文件：`resources/views/vendor/passport/authorize.twig`

## 部署

```bash
cd /opt/1panel/www/sites/blessing-skin/index
cp -a resources/views/vendor/passport/authorize.twig \
  /opt/chuya-launcher/evidence/authorize.twig.orig.$(date +%Y%m%d%H%M%S)
cp /path/to/authorize.twig resources/views/vendor/passport/authorize.twig
```

在 PHP 容器内清理视图缓存：

```bash
docker exec php81-blessing sh -lc \
  'cd /www/sites/blessing-skin/index && php artisan view:clear'
docker exec php81-blessing sh -lc \
  'rm -rf /www/sites/blessing-skin/index/storage/framework/views/twig/*'
docker restart php81-blessing
```

## 验证

仓库内的 `audit/skin-autologin/probe-zero-click.mjs` 会：

1. 在 Playwright 中登录皮肤站测试账号；
2. 打开 Janus 授权 URL；
3. **不调用任何 click**，等待本地 `127.0.0.1` 回调；
4. 断言收到 `code`，并用它换取 token、读取 `/yggc/userinfo`；
5. 无角色账号应收到 `error_description=no_available_profiles`。

```powershell
$env:CHUYA_PROBE_LABEL='main'
$env:CHUYA_PROBE_PORT='45679'
node audit\skin-autologin\probe-zero-click.mjs
```

当前生产实测：主账号 4.4 秒收到 code，`authorizeClicks = 0`，
`selectedProfile = SproutE2E`；无角色账号 3.4 秒收到
`access_denied / no_available_profiles`。

## 回滚

```bash
cd /opt/1panel/www/sites/blessing-skin/index
cp -a /opt/chuya-launcher/evidence/authorize.twig.orig.<timestamp> \
  resources/views/vendor/passport/authorize.twig
docker exec php81-blessing sh -lc \
  'cd /www/sites/blessing-skin/index && php artisan view:clear'
docker restart php81-blessing
```

## 安全边界

- 只匹配 `client.id == 1` 且 `request.prompt == 'consent'`，不会自动批准其他 OAuth 客户端。
- 仍然经过完整的 CSRF、state、PKCE 和 Janus 授权码校验。
- 自动提交只发生在用户已经登录皮肤站、且 Janus 主动发起授权的页面。
