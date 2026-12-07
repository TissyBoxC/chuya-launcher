import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  KeyRound,
  MonitorSmartphone,
  RefreshCw,
  Search,
  ShieldOff
} from "lucide-react";
import { get, post } from "../api";
import { EmptyState } from "../components/EmptyState";
import { Modal } from "../components/Modal";
import {
  Avatar,
  InlineLoader,
  LoadingBlock,
  PageHeader,
  Panel
} from "../components/UI";
import { useToast } from "../components/Toast";
import type { AdminSession, SessionPage, SessionStatus } from "../types";
import { formatFullDate, timeAgo } from "../utils";

const statusFilters: Array<[string, string]> = [
  ["active", "有效"],
  ["all", "全部"],
  ["expired", "已过期"],
  ["revoked", "已吊销"]
];

const statusLabels: Record<SessionStatus, string> = {
  active: "有效",
  expired: "已过期",
  revoked: "已吊销"
};

const statusClasses: Record<SessionStatus, string> = {
  active: "chip--green",
  expired: "chip--gold",
  revoked: "chip--rose"
};

export function SessionsPage() {
  const { notify } = useToast();
  const [data, setData] = useState<SessionPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchDraft, setSearchDraft] = useState("");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("active");
  const [page, setPage] = useState(1);
  const [revokeTarget, setRevokeTarget] = useState<AdminSession | null>(null);
  const [revokeBusy, setRevokeBusy] = useState(false);

  const load = useCallback(
    async (targetPage = page, silent = false) => {
      if (!silent) {
        setRefreshing(true);
      }
      try {
        const params = new URLSearchParams({
          page: String(targetPage),
          pageSize: "20",
          status: statusFilter
        });
        if (query) {
          params.set("query", query);
        }
        const result = await get<SessionPage>(
          `/admin/sessions?${params.toString()}`
        );
        setData(result);
        setPage(targetPage);
      } catch (caught) {
        notify(
          caught instanceof Error ? caught.message : "读取登录会话失败。",
          "error"
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [notify, page, query, statusFilter]
  );

  useEffect(() => {
    void load(1);
    // Filter changes reset pagination deliberately.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, statusFilter]);

  const submitSearch = (event: FormEvent) => {
    event.preventDefault();
    setPage(1);
    setQuery(searchDraft.trim());
  };

  const revoke = async () => {
    if (!revokeTarget) {
      return;
    }
    setRevokeBusy(true);
    try {
      const result = await post<{
        id: string;
        revokedAt: string;
        externalInvalidated: boolean;
      }>(`/admin/sessions/${revokeTarget.id}/revoke`);
      notify(
        result.externalInvalidated
          ? "登录会话已吊销，皮肤站令牌已同步失效。"
          : "登录会话已在本地吊销；皮肤站不可达时远端令牌会保留到自然过期。",
        result.externalInvalidated ? "success" : "info"
      );
      setRevokeTarget(null);
      await load(page, true);
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : "吊销会话失败。", "error");
    } finally {
      setRevokeBusy(false);
    }
  };

  return (
    <div className="page">
      <PageHeader
        eyebrow="ROOT SESSIONS / 登录会话"
        title="每一段登录，都握在根系手中。"
        description="查看启动器登录来源、客户端版本与有效期，并随时切断可疑会话。"
        actions={
          <button
            type="button"
            className="button button--ghost"
            onClick={() => void load(page)}
            disabled={refreshing}
          >
            <RefreshCw size={15} className={refreshing ? "spin" : ""} />
            刷新
          </button>
        }
      />

      <Panel className="players-panel">
        <div className="player-toolbar">
          <form className="search-shell" onSubmit={submitSearch}>
            <Search size={16} />
            <input
              value={searchDraft}
              onChange={(event) => setSearchDraft(event.target.value)}
              placeholder="搜索玩家名或 UUID"
              aria-label="搜索登录会话"
            />
            <button type="submit" className="button button--small button--ghost">
              搜索
            </button>
          </form>
          <div className="segmented">
            {statusFilters.map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={statusFilter === value ? "is-active" : ""}
                onClick={() => {
                  setStatusFilter(value);
                  setPage(1);
                }}
              >
                {label}
              </button>
            ))}
          </div>
          {data && (
            <span className="panel-meta">
              共 {data.pagination.total} 条 · {data.summary.active} 条有效
            </span>
          )}
        </div>

        {loading ? (
          <LoadingBlock label="正在核对登录根系" />
        ) : !data || data.items.length === 0 ? (
          <EmptyState
            icon={KeyRound}
            title={query ? "没有找到匹配的会话" : "当前筛选下没有登录会话"}
            description={
              query
                ? "检查玩家名或 UUID，或切换会话状态后重试。"
                : "玩家通过启动器登录后，会在这里留下可审计的会话记录。"
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>玩家</th>
                  <th>状态</th>
                  <th>最近使用</th>
                  <th>到期时间</th>
                  <th>客户端</th>
                  <th className="align-right">操作</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((session) => (
                  <tr key={session.id}>
                    <td>
                      <div className="player-cell">
                        <Avatar
                          src={session.user.avatarUrl}
                          name={session.user.username}
                          size={38}
                        />
                        <div>
                          <strong>{session.user.username}</strong>
                          <span>{session.user.uuid.slice(0, 12)}…</span>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div className="stacked-cell">
                        <span className={`chip ${statusClasses[session.status]}`}>
                          {statusLabels[session.status]}
                        </span>
                        <small>建立于 {timeAgo(session.createdAt)}</small>
                      </div>
                    </td>
                    <td>
                      <div className="stacked-cell">
                        <span>{timeAgo(session.lastUsedAt || session.createdAt)}</span>
                        <small>
                          {formatFullDate(session.lastUsedAt || session.createdAt)}
                        </small>
                      </div>
                    </td>
                    <td>
                      <div className="stacked-cell">
                        <span>{formatFullDate(session.expiresAt)}</span>
                        {session.revokedAt && (
                          <small>吊销于 {formatFullDate(session.revokedAt)}</small>
                        )}
                      </div>
                    </td>
                    <td>
                      <div className="stacked-cell">
                        <span>
                          {session.launcherVersion
                            ? `启动器 ${session.launcherVersion}`
                            : "版本未知"}
                        </span>
                        <small title={session.userAgent ?? undefined}>
                          {session.userAgent
                            ? session.userAgent.slice(0, 42)
                            : "来源信息未记录"}
                        </small>
                      </div>
                    </td>
                    <td className="align-right">
                      {session.status === "active" ? (
                        <button
                          type="button"
                          className="button button--small button--danger-ghost"
                          onClick={() => setRevokeTarget(session)}
                        >
                          <ShieldOff size={14} />
                          吊销
                        </button>
                      ) : (
                        <span className="panel-meta">
                          {session.status === "revoked" ? "已切断" : "无需操作"}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {data && data.pagination.pages > 1 && (
          <div className="pagination">
            <button
              type="button"
              className="button button--small button--ghost"
              disabled={page <= 1}
              onClick={() => void load(page - 1)}
            >
              上一页
            </button>
            <span>
              第 {page} / {data.pagination.pages} 页
            </span>
            <button
              type="button"
              className="button button--small button--ghost"
              disabled={page >= data.pagination.pages}
              onClick={() => void load(page + 1)}
            >
              下一页
            </button>
          </div>
        )}
      </Panel>

      <Modal
        open={Boolean(revokeTarget)}
        title="切断这段登录会话？"
        eyebrow="REVOKE SESSION"
        onClose={() => !revokeBusy && setRevokeTarget(null)}
        footer={
          <>
            <button
              type="button"
              className="button button--ghost"
              onClick={() => setRevokeTarget(null)}
              disabled={revokeBusy}
            >
              取消
            </button>
            <button
              type="button"
              className="button button--danger"
              onClick={() => void revoke()}
              disabled={revokeBusy}
            >
              {revokeBusy ? <InlineLoader label="切断中" /> : "确认吊销"}
            </button>
          </>
        }
      >
        {revokeTarget && (
          <div className="ban-summary">
            <div className="player-cell">
              <Avatar
                src={revokeTarget.user.avatarUrl}
                name={revokeTarget.user.username}
                size={44}
              />
              <div>
                <strong>{revokeTarget.user.username}</strong>
                <code className="uuid">{revokeTarget.user.uuid}</code>
              </div>
            </div>
            <p className="confirm-copy">
              吊销后启动器会立即失去登录状态。系统会同时尝试向皮肤站注销令牌；
              若皮肤站暂时不可达，本地会话仍会立刻失效。
            </p>
            <div className="config-preview">
              <span>
                <MonitorSmartphone size={14} /> 最近使用
              </span>
              <code>
                {formatFullDate(
                  revokeTarget.lastUsedAt || revokeTarget.createdAt
                )}
              </code>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
