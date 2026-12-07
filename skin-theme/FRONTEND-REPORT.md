# 初芽皮肤站前端全量重构 · 交付报告

日期：2026-12-04
站点：https://chuya.103-79-184-61.sslip.io
主题：深夜森林发光温室 / 机械遗迹 / 深绿 + 翠绿 + 金铜

## 1. 交付范围

本轮只改视图与静态资源，未改后端逻辑、OAuth、Yggdrasil、数据库、`.env`、插件与路由。

- 27 个 Twig 视图：`resources/views/`（home、auth、user、skinlib、shared、admin/base、errors）
- 6 个主题静态文件：`public/theme-chuya/`（chuya.css、chuya.js、4 张图片）
- 部署文件与工作区逐文件 SHA256 完全一致：33/33
- 服务器其余 79 个 Blessing Skin 原版模板保持原样，文件时间戳早于本轮
- 部署前视图备份：`/opt/chuya-launcher/backups/frontend-20261204-123343/views`
- Blessing Skin 引擎版权行保留：`resources/views/shared/copyright.twig`

## 2. 页面覆盖

公开页：首页、登录、注册、忘记密码、404、403、500、503。

登录后：仪表盘、个人资料、角色管理、衣柜、我的举报、皮肤库、上传材质、管理控制台及其 14 个子页。

管理后台实爬 23 条内部请求（22 个路径 + 1 个查询变体）全部 HTTP 200、均命中 `.ch-shell`、无横向溢出：

```
/admin /admin/customize /admin/i18n /admin/invitation-codes /admin/options
/admin/players /admin/plugins/config/restricted-email-domains
/admin/plugins/config/yggdrasil-connect /admin/plugins/market /admin/reports
/admin/resource /admin/score /admin/status /admin/update /admin/users
/skinlib /skinlib/upload /user /user/closet /user/player /user/profile /user/reports
```

管理后台补充覆盖 `/admin/plugins/manage`：该页 5 个 emotion 样式信息卡原为白底白字，已补深色规则；
截图见 `audit/desktop/plugins-manage-themed.png`。

## 3. 关键验证

- 桌面 1440x900：14 个页面 `horizontalOverflow: []`，图片 alt 缺失 0，空按钮 0。
- 移动 390x844：13 个页面 `scrollWidth === 390`，抽屉可开、Esc 可关、再点汉堡可关。
- 移动端邀请码页的 4 列已用表格改为卡片内部横向滚动，页面 `scrollWidth` 保持 390；
  侧栏新增关闭按钮，`aria-label` 随开合切换，移动端不再依赖被遮罩覆盖的汉堡按钮。
- 拖拽外置登录按钮真实存在：`draggable=true`，载荷
  `authlib-injector:yggdrasil-server:https%3A%2F%2Fchuya.103-79-184-61.sslip.io%2Fapi%2Fyggdrasil`
- 登录错误态：错误密码返回“密码错误”，深色告警条正常渲染。
- 皮肤预览器画布背景：`rgb(6, 17, 11)`，不再白底。
- 登录卡：背景透明、宽 435.7px；仪表盘卡片：`rgba(8, 19, 13, .76)`；body：`rgb(4, 8, 6)`。
- 验证码：生成器会在黑底/白底之间随机；前端采样亮度后只对白底图加 `.ch-captcha--invert`。连续 10 次刷新
  （白底 226/201/144/133/221，黑底 40/38/21/57/25）条件类判断 10/10 正确，两种底色均为深色背景。
- 403 实测由无管理员权限账号访问 `/admin` 触发，返回 403 且使用新错误页。
- 403/404/500/503 模板均可由 Laravel 正常渲染并引用 `v=20261204e`；线上 404 实测返回 404，
  响应体 1916 bytes，无堆栈或路径泄漏。
- 未发现主题文件包含密钥、密码、token 等敏感信息；唯一命中为 `csrf-token` meta。

## 4. 证据文件

- `audit/desktop/report.json`：桌面指标、拖拽载荷、控制台错误、溢出检查
- `audit/mobile/report.json`：移动指标、抽屉、拖拽按钮、溢出检查
- `audit/desktop/crawl-admin-user.json`：登录后 23 条路由爬取结果
- `audit/desktop/*.png`、`audit/mobile/*.png`：各页面截图
- `audit/deployed-sha256.txt`：33 个前端文件的 SHA256 清单
- `audit/baseline/`：重构前基线截图

最终冻结资源（v=20261204e）：

- `chuya.css`：`6210a70a5755d10e198d463a4546a5c880e96474a246d4b05ec7eb331c98b24`
- `chuya.js`：`43469afb8f438b33c17c632d239077e2b4247402cbfe734c0f391c1d95c337b8`
- `shared/head.twig`：`d0ea788ef2c99f8ec665c752fee896129192326dbfae9b0623e9d50ec62a51cb`
- `shared/sidebar.twig`：`c9508ea9cc2ce9a11af6a6a77ed8cc96b0a8ecab01642cc5b3392ceb609c7784`
- `errors/base.twig`：`4d2dd9e33ca8a532db08be8fc236dca10a7a29e648edd446cdd5c6889951b569`

## 5. 已知非阻塞项

- `Cannot read properties of undefined (reading 'crossOrigin')` 来自 Blessing Skin 自带 three.js 预览器，原主题同样存在，预览器功能正常。
- 控制台 404 仅来自有意访问不存在路由的 404 测试，主题资源无 404。
- 管理后台 ECharts 图表使用 Blessing Skin 自带青色系；图表实例未暴露到 window，未做侵入式改色。
- `GET /admin/users/{id}` 返回 405 是 Blessing Skin 路由只接受 POST 所致，不是导航入口。
- 找回密码对“不存在的邮箱”会返回“该邮箱尚未注册”，这是 Blessing Skin 既有后端行为，可枚举注册邮箱；
  本轮遵守“不改后端”约束未修改，建议后续单独授权做后端修复。
- 登录/注册 React 输入框只有 placeholder、没有显式 label；部分统计标题/徽章对比度低于 WCAG AA；
  6 个后台头像缺少 alt。以上为既有可访问性债务，不影响功能与视觉验收，建议后续专项处理。

## 6. 复现

```powershell
cd D:\service\服务器mods\sproutlancher
node skin-theme\scripts\audit-desktop.mjs
node skin-theme\scripts\audit-mobile.mjs
```

服务器校验：

```bash
cd /opt/1panel/www/sites/blessing-skin/index
docker exec -w /www/sites/blessing-skin/index php81-blessing php artisan view:clear
sha256sum resources/views/shared/user-panel.twig public/theme-chuya/chuya.css
```

## 7. 独立审计结论

- 视觉/响应式：核心视觉与布局 PASS；移动邀请码 P1 溢出 CLOSED；移动抽屉 P2 CLOSED；
  `lightSurfacePages` 为空，验证码条件反色 desktop 10/10、mobile 5/5。全站无障碍验收仍为
  NOT PASS，原因是既有表单控件命名、个别低对比度与 6 个后台头像 alt 等债务。
  报告：`audit/final-audit-visual/REPORT.md`
- 功能/集成：主题、登录、拖拽载荷、404/403、移动邀请码 390/390、抽屉与 ARIA 均 PASS；
  阻断项是找回密码可枚举注册邮箱（既有后端行为，本轮未改后端）。报告：`audit/final-audit-functional/REPORT.md`
- 完整性/范围/回滚：PASS。33/33 文件本地与服务器哈希一致；`.env`、`config`、`plugins`、`app`、
  `routes`、`database` 本轮 0 变更；备份完整可回滚。报告：`audit/final-audit-integrity2/REPORT.md`
