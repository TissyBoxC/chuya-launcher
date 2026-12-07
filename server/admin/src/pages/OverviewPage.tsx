import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  ArrowRight,
  Clock3,
  MessageSquareText,
  RefreshCw,
  ShieldBan,
  Signal,
  Sparkles,
  UserCheck,
  Users,
  WifiOff
} from "lucide-react";
import { get } from "../api";
import { ActivityChart } from "../components/Chart";
import { EmptyState } from "../components/EmptyState";
import {
  Avatar,
  LoadingBlock,
  PageHeader,
  Panel,
  SectionLink,
  StatusDot
} from "../components/UI";
import { useToast } from "../components/Toast";
import type { Overview } from "../types";
import { auditLabel, formatDateTime, timeAgo } from "../utils";

function StatCard({
  icon: Icon,
  label,
  value,
  detail,
  tone = "green"
}: {
  icon: typeof Users;
  label: string;
  value: string | number;
  detail: string;
  tone?: "green" | "gold" | "rose" | "blue";
}) {
  return (
    <div className={`stat-card stat-card--${tone}`}>
      <div className="stat-card__icon">
        <Icon size={19} />
      </div>
      <div className="stat-card__label">{label}</div>
      <div className="stat-card__value">{value}</div>
      <div className="stat-card__detail">{detail}</div>
    </div>
  );
}

export function OverviewPage({
  onNavigate
}: {
  onNavigate: (page: "players" | "announcements" | "settings") => void;
}) {
  const { notify } = useToast();
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(
    async (silent = false) => {
      if (!silent) {
        setRefreshing(true);
      }
      try {
        const overview = await get<Overview>("/admin/overview");
        setData(overview);
      } catch (caught) {
        if (!silent) {
          notify(
            caught instanceof Error ? caught.message : "读取总览失败。",
            "error"
          );
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [notify]
  );

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(true), 30_000);
    return () => window.clearInterval(timer);
  }, [load]);

  if (loading) {
    return <LoadingBlock label="正在读取世界根系" />;
  }

  if (!data) {
    return (
      <EmptyState
        icon={WifiOff}
        title="无法读取总览"
        description="后端没有返回管理数据，请检查服务状态后重试。"
        action={
          <button type="button" className="button button--secondary" onClick={() => void load()}>
            <RefreshCw size={15} />
            重新加载
          </button>
        }
      />
    );
  }

  const { stats, server, chart, recentUsers, recentAudit } = data;
  const hour = new Date().getHours();
  const greeting =
    hour < 6 ? "夜深了" : hour < 12 ? "早上好" : hour < 18 ? "下午好" : "晚上好";

  return (
    <div className="page">
      <PageHeader
        eyebrow="WORLD OVERVIEW / 世界总览"
        title={`${greeting}，根管理员。`}
        description="这里汇总初芽的实时连接、玩家增长与最近管理动作。"
        actions={
          <>
            <span className="last-sync">
              <Clock3 size={14} />
              {formatDateTime(server.checkedAt)} 同步
            </span>
            <button
              type="button"
              className="button button--ghost"
              onClick={() => void load()}
              disabled={refreshing}
            >
              <RefreshCw size={15} className={refreshing ? "spin" : ""} />
              刷新
            </button>
          </>
        }
      />

      <div className="stat-grid">
        <StatCard
          icon={Users}
          label="根系玩家"
          value={stats.users}
          detail={`${stats.todayLogins} 人今日归来`}
        />
        <StatCard
          icon={UserCheck}
          label="活跃会话"
          value={stats.activeSessions}
          detail="启动器登录仍有效"
          tone="blue"
        />
        <StatCard
          icon={ShieldBan}
          label="封禁账号"
          value={stats.banned}
          detail={stats.banned > 0 ? "需要定期复核" : "根系保持健康"}
          tone="rose"
        />
        <StatCard
          icon={MessageSquareText}
          label="世界公告"
          value={stats.announcements}
          detail="公告会同步到启动器"
          tone="gold"
        />
      </div>

      <div className="overview-grid">
        <div className="overview-main">
          <Panel
            className="server-hero-panel"
            title="初芽主世界"
            eyebrow="LIVE SERVER / 实时状态"
            action={
              <button
                type="button"
                className="button button--small button--ghost"
                onClick={() => onNavigate("settings")}
              >
                连接设置
                <ArrowRight size={14} />
              </button>
            }
          >
            <div className={`server-hero ${server.online ? "is-online" : "is-offline"}`}>
              <div className="server-hero__signal" aria-hidden="true">
                <span className="server-ring server-ring--one" />
                <span className="server-ring server-ring--two" />
                <span className="server-ring server-ring--three" />
                <Signal size={30} />
              </div>
              <div className="server-hero__copy">
                <div className="server-hero__status">
                  <StatusDot online={server.online} />
                  {server.maintenance && <span className="chip chip--gold">维护模式</span>}
                </div>
                <h3>{server.address}</h3>
                <p>{server.motd || data.config.serverName}</p>
                <div className="server-metrics">
                  <span>
                    <strong>{server.online ? (server.playersOnline ?? 0) : "—"}</strong>
                    当前在线
                  </span>
                  <span>
                    <strong>{server.online ? (server.latencyMs ?? "—") : "—"}</strong>
                    延迟 ms
                  </span>
                  <span>
                    <strong>{server.version || "—"}</strong>
                    服务端
                  </span>
                </div>
              </div>
            </div>
            {!server.online && (
              <div className="server-warning">
                <WifiOff size={15} />
                <span>{server.error || "无法连接服务器，请确认地址、端口或后端网络。"}</span>
              </div>
            )}
          </Panel>

          <Panel
            title="根系活跃度"
            eyebrow="SEVEN DAY PULSE / 最近七天"
            action={<span className="panel-meta">登录 {stats.todayLogins} · 今日</span>}
          >
            <ActivityChart data={chart} />
          </Panel>
        </div>

        <aside className="overview-side">
          <Panel
            title="最近的根系"
            eyebrow="RECENT PLAYERS"
            action={
              <SectionLink onClick={() => onNavigate("players")}>全部玩家</SectionLink>
            }
          >
            {recentUsers.length === 0 ? (
              <EmptyState
                icon={Sparkles}
                title="还没有玩家登录"
                description="首位通过皮肤站登录的玩家会出现在这里。"
              />
            ) : (
              <div className="recent-users">
                {recentUsers.map((user) => (
                  <div key={user.id} className="recent-user">
                    <Avatar src={user.avatarUrl} name={user.username} size={36} />
                    <div className="recent-user__copy">
                      <strong>{user.username}</strong>
                      <span>{timeAgo(user.lastLoginAt)}</span>
                    </div>
                    {user.banned ? (
                      <span className="chip chip--rose">已封禁</span>
                    ) : (
                      <span className="chip chip--green">正常</span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <Panel
            title="管理日志"
            eyebrow="AUDIT TRAIL"
            action={
              <span className="panel-meta">
                <Activity size={13} />
                实时
              </span>
            }
          >
            {recentAudit.length === 0 ? (
              <EmptyState
                icon={Activity}
                title="暂时没有动作"
                description="管理操作会记录在这里。"
              />
            ) : (
              <div className="audit-feed">
                {recentAudit.map((entry) => (
                  <div key={entry.id} className="audit-item">
                    <span className="audit-item__dot" />
                    <div>
                      <strong>{auditLabel(entry.action)}</strong>
                      <p>{entry.actor}</p>
                    </div>
                    <time>{timeAgo(entry.createdAt)}</time>
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <button
            type="button"
            className="announcement-teaser"
            onClick={() => onNavigate("announcements")}
          >
            <span className="announcement-teaser__icon">
              <MessageSquareText size={20} />
            </span>
            <span>
              <small>WORLD BULLETIN</small>
              <strong>把新的生长写进公告</strong>
            </span>
            <ArrowRight size={18} />
          </button>
        </aside>
      </div>
    </div>
  );
}
