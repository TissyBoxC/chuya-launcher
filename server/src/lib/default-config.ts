/**
 * 初芽启动器的生产默认配置。
 *
 * 运行时的 ensureLauncherConfig 与 prisma/seed.ts 共用这一份常量，避免
 * “schema 默认值已改但旧 Prisma Client 仍缓存旧默认值”导致 bootstrap
 * 继续返回 127.0.0.1 / skin.example.com。
 */
export const CHUYA_PRODUCTION_CONFIG = {
  serverName: "初芽",
  serverTagline: "在机械与藤蔓之间，重写世界的生长法则",
  serverHost: "103.79.184.61",
  serverPort: 25565,
  serverDescription: "初芽 · 科技冒险整合包服务器",
  yggdrasilBaseUrl: "https://chuya.103-79-184-61.sslip.io/api/yggdrasil",
  skinSiteUrl: "https://chuya.103-79-184-61.sslip.io",
  oauthIssuerUrl: "https://auth.chuya.103-79-184-61.sslip.io",
  oauthClientId: "1",
  registrationUrl: "https://chuya.103-79-184-61.sslip.io/auth/register",
  forgotPasswordUrl: "https://chuya.103-79-184-61.sslip.io/auth/forgot",
  avatarUrlTemplate: "https://chuya.103-79-184-61.sslip.io/avatar/{username}",
  defaultVersion: "Clark",
  gameVersion: "1.21.1",
  loaderVersion: "NeoForge 21.1.268",
  minMemoryMb: 4096,
  maxMemoryMb: 16384,
  defaultMemoryMb: 8192,
  recommendedJavaMajor: 21,
  autoConnect: true,
  forceExitOnEsc: true,
  allowMultiplayerScreen: false,
  maintenanceMode: false,
  maintenanceMessage: "初芽正在进行根系休整，请稍后回来。",
  launcherMinVersion: "1.0.0",
  announcementFallback:
    "欢迎来到初芽。请使用皮肤站账号登录，世界正在等待新的生长。"
} as const;
