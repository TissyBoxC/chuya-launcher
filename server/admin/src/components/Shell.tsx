import { useEffect, useMemo, useState } from "react";
import {
  ChevronRight,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  RefreshCw,
  ScrollText,
  SlidersHorizontal,
  UsersRound,
  Wifi,
  WifiOff,
  X
} from "lucide-react";
import { get } from "../api";
import { AuditPage } from "../pages/AuditPage";
import { AnnouncementsPage } from "../pages/AnnouncementsPage";
import { OverviewPage } from "../pages/OverviewPage";
import { PlayersPage } from "../pages/PlayersPage";
import { SessionsPage } from "../pages/SessionsPage";
import { SettingsPage } from "../pages/SettingsPage";
import type { AdminIdentity, ServerStatus } from "../types";
import { BrandLockup } from "./Logo";
import { useToast } from "./Toast";

export type PageKey =
  | "overview"
  | "announcements"
  | "players"
  | "sessions"
  | "settings"
  | "audit";

const navItems: Array<{
  key: PageKey;
  label: string;
  caption: string;
  icon: typeof LayoutDashboard;
}> = [
  { key: "overview", label: "总览", caption: "Overview", icon: LayoutDashboard },
  { key: "announcements", label: "公告", caption: "Bulletins", icon: Megaphone },
  { key: "players", label: "玩家", caption: "Members", icon: UsersRound },
  { key: "sessions", label: "登录会话", caption: "Sessions", icon: KeyRound },
  { key: "settings", label: "启动器配置", caption: "Settings", icon: SlidersHorizontal },
  { key: "audit", label: "审计日志", caption: "Audit", icon: ScrollText }
];

function pageFromHash(): PageKey {
  const hash = window.location.hash.replace(/^#\/?/, "");
  if (navItems.some((item) => item.key === hash)) {
    return hash as PageKey;
  }
  return "overview";
}

export function Shell({
  admin,
  onLogout
}: {
  admin: AdminIdentity;
  onLogout: () => void;
}) {
  const { notify } = useToast();
  const [page, setPage] = useState<PageKey>(pageFromHash);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [status, setStatus] = useState<ServerStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [now, setNow] = useState(new Date());

  useEffect(() => {
    const onHash = () => setPage(pageFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const loadStatus = async () => {
    try {
      const data = await get<ServerStatus>("/public/status");
      setStatus(data);
    } catch {
      setStatus((current) =>
        current
          ? { ...current, online: false, error: "无法读取服务器状态" }
          : null
      );
    } finally {
      setStatusLoading(false);
    }
  };

  useEffect(() => {
    void loadStatus();
    const timer = window.setInterval(() => void loadStatus(), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const navigate = (next: PageKey) => {
    window.location.hash = `/${next}`;
    setPage(next);
    setSidebarOpen(false);
  };

  const logout = () => {
    onLogout();
  };

  const title = useMemo(
    () => navItems.find((item) => item.key === page)?.label ?? "总览",
    [page]
  );

  return (
    <div className="app-shell">
      <aside className={`sidebar ${sidebarOpen ? "is-open" : ""}`}>
        <div className="sidebar__brand">
          <BrandLockup compact />
          <button
            type="button"
            className="icon-button sidebar__close"
            onClick={() => setSidebarOpen(false)}
            aria-label="关闭菜单"
          >
            <X size={18} />
          </button>
        </div>

        <nav className="sidebar__nav" aria-label="管理台导航">
          <div className="sidebar__label">ROOT NAVIGATION</div>
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                className={`nav-item ${page === item.key ? "is-active" : ""}`}
                onClick={() => navigate(item.key)}
              >
                <span className="nav-item__icon">
                  <Icon size={18} />
                </span>
                <span>
                  <strong>{item.label}</strong>
                  <small>{item.caption}</small>
                </span>
                {page === item.key && <span className="nav-item__active-mark" />}
              </button>
            );
          })}
        </nav>

        <div className="sidebar__soil">
          <div className="soil-graphic" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <span className="sidebar__label">SERVER SIGNAL</span>
          <div className="sidebar-status">
            {statusLoading ? (
              <RefreshCw size={14} className="spin" />
            ) : status?.online ? (
              <Wifi size={15} />
            ) : (
              <WifiOff size={15} />
            )}
            <div>
              <strong>{status?.online ? "信号稳定" : "等待连接"}</strong>
              <small>{status?.address || "正在探测初芽主世界"}</small>
            </div>
          </div>
        </div>

        <div className="sidebar__footer">
          <span>CHUYA ROOT / v1.0.0</span>
          <span className="sidebar__version">
            <span />
            API ONLINE
          </span>
        </div>
      </aside>

      {sidebarOpen && (
        <button
          type="button"
          className="sidebar-scrim"
          aria-label="关闭菜单"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <div className="app-main">
        <header className="topbar">
          <div className="topbar__left">
            <button
              type="button"
              className="icon-button topbar__menu"
              onClick={() => setSidebarOpen(true)}
              aria-label="打开菜单"
            >
              <Menu size={19} />
            </button>
            <div className="topbar__crumb">
              <span>初芽</span>
              <ChevronRight size={13} />
              <strong>{title}</strong>
            </div>
          </div>
          <div className="topbar__right">
            <button
              type="button"
              className={`live-chip ${status?.online ? "is-online" : "is-offline"}`}
              onClick={() => {
                void loadStatus();
                notify("正在重新探测服务器信号。", "info");
              }}
            >
              <span />
              {statusLoading
                ? "探测中"
                : status?.online
                  ? `${status.playersOnline ?? 0} 人在线`
                  : "服务器离线"}
            </button>
            <span className="topbar__time">
              {new Intl.DateTimeFormat("zh-CN", {
                month: "2-digit",
                day: "2-digit",
                weekday: "short",
                hour: "2-digit",
                minute: "2-digit",
                hour12: false
              }).format(now)}
            </span>
            <div className="admin-chip">
              <span>{admin.username.slice(0, 1).toUpperCase()}</span>
              <div>
                <strong>{admin.username}</strong>
                <small>ROOT ADMIN</small>
              </div>
            </div>
            <button
              type="button"
              className="icon-button"
              onClick={logout}
              title="退出登录"
              aria-label="退出登录"
            >
              <LogOut size={17} />
            </button>
          </div>
        </header>

        <main className="content">
          {page === "overview" && (
            <OverviewPage
              onNavigate={(target) => navigate(target)}
            />
          )}
          {page === "announcements" && <AnnouncementsPage />}
          {page === "players" && <PlayersPage />}
          {page === "sessions" && <SessionsPage />}
          {page === "settings" && <SettingsPage />}
          {page === "audit" && <AuditPage />}
        </main>
      </div>
    </div>
  );
}
