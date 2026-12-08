export interface AdminIdentity {
  username: string;
  role: "admin";
}

export interface Pagination {
  page: number;
  pageSize: number;
  total: number;
  pages: number;
}

export interface AuditEntry {
  id: string;
  actor: string;
  action: string;
  target: string | null;
  detail: string | null;
  ipHash: string | null;
  createdAt: string;
}

export interface ServerStatus {
  online: boolean;
  host: string;
  port: number;
  address: string;
  playersOnline: number | null;
  playersMax: number | null;
  latencyMs: number | null;
  version: string | null;
  motd: string | null;
  favicon: string | null;
  checkedAt: string;
  error: string | null;
  maintenance: boolean;
}

export interface PlayerSummary {
  id: string;
  username: string;
  uuid: string;
  avatarUrl: string;
  banned: boolean;
  bannedReason?: string | null;
  bannedAt?: string | null;
  lastLoginAt: string | null;
  loginCount: number;
  activeSessions?: number;
  createdAt?: string;
}

export type SessionStatus = "active" | "expired" | "revoked";

export interface AdminSession {
  id: string;
  userId: string;
  user: {
    id: string;
    username: string;
    uuid: string;
    avatarUrl: string;
  };
  status: SessionStatus;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string;
  revokedAt: string | null;
  ipHash: string | null;
  userAgent: string | null;
  launcherVersion: string | null;
}

export interface SessionPage {
  items: AdminSession[];
  summary: {
    active: number;
  };
  pagination: Pagination;
}

export interface Overview {
  stats: {
    users: number;
    banned: number;
    activeSessions: number;
    todayLogins: number;
    announcements: number;
  };
  server: ServerStatus;
  chart: Array<{
    date: string;
    label: string;
    logins: number;
    newUsers: number;
  }>;
  recentUsers: PlayerSummary[];
  recentAudit: AuditEntry[];
  config: {
    serverName: string;
    gameVersion: string;
    loaderVersion: string;
    maintenanceMode: boolean;
    updatedAt: string;
  };
}

export interface Announcement {
  id: string;
  title: string;
  body: string;
  category: string;
  pinned: boolean;
  published: boolean;
  sortOrder: number;
  publishedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface LauncherConfig {
  id: string;
  serverName: string;
  serverTagline: string;
  serverHost: string;
  serverPort: number;
  serverDescription: string;
  yggdrasilBaseUrl: string;
  skinSiteUrl: string;
  oauthIssuerUrl: string;
  oauthClientId: string;
  registrationUrl: string;
  forgotPasswordUrl: string;
  avatarUrlTemplate: string;
  defaultVersion: string;
  gameVersion: string;
  loaderVersion: string;
  minMemoryMb: number;
  maxMemoryMb: number;
  defaultMemoryMb: number;
  recommendedJavaMajor: number;
  autoConnect: boolean;
  forceExitOnEsc: boolean;
  allowMultiplayerScreen: boolean;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  launcherMinVersion: string;
  announcementFallback: string;
  createdAt: string;
  updatedAt: string;
}

export type EditableConfig = Omit<LauncherConfig, "id" | "createdAt" | "updatedAt">;

export interface UserPage {
  items: PlayerSummary[];
  pagination: Pagination;
}
