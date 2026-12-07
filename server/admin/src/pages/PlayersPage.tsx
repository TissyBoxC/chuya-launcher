import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  RefreshCw,
  Search,
  ShieldBan,
  ShieldCheck,
  UserRoundSearch,
  Users
} from "lucide-react";
import { get, patch } from "../api";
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
import type { PlayerSummary, UserPage } from "../types";
import { formatFullDate, timeAgo } from "../utils";

const statusFilters: Array<[string, string]> = [
  ["all", "全部"],
  ["false", "正常"],
  ["true", "已封禁"]
];

export function PlayersPage() {
  const { notify } = useToast();
  const [data, setData] = useState<UserPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchDraft, setSearchDraft] = useState("");
  const [query, setQuery] = useState("");
  const [bannedFilter, setBannedFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [banTarget, setBanTarget] = useState<PlayerSummary | null>(null);
  const [banReason, setBanReason] = useState("");
  const [banBusy, setBanBusy] = useState(false);

  const load = useCallback(
    async (targetPage = page, silent = false) => {
      if (!silent) {
        setRefreshing(true);
      }
      try {
        const params = new URLSearchParams({
          page: String(targetPage),
          pageSize: "20",
          banned: bannedFilter
        });
        if (query) {
          params.set("query", query);
        }
        const result = await get<UserPage>(`/admin/users?${params.toString()}`);
        setData(result);
        setPage(targetPage);
      } catch (caught) {
        notify(caught instanceof Error ? caught.message : "读取玩家列表失败。", "error");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [bannedFilter, notify, page, query]
  );

  useEffect(() => {
    void load(1);
    // The explicit filter/query values define the current result set.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bannedFilter, query]);

  const submitSearch = (event: FormEvent) => {
    event.preventDefault();
    setPage(1);
    setQuery(searchDraft.trim());
  };

  const openBan = (player: PlayerSummary) => {
    setBanTarget(player);
    setBanReason("");
  };

  const applyBan = async () => {
    if (!banTarget) {
      return;
    }
    if (!banTarget.banned && !banReason.trim()) {
      notify("封禁玩家时必须填写原因。", "error");
      return;
    }
    setBanBusy(true);
    try {
      await patch(`/admin/users/${banTarget.id}/ban`, {
        banned: !banTarget.banned,
        reason: banReason.trim()
      });
      notify(
        banTarget.banned ? "玩家封禁已解除。" : "玩家已被封禁，现有会话已吊销。",
        "success"
      );
      setBanTarget(null);
      await load(page);
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : "操作失败。", "error");
    } finally {
      setBanBusy(false);
    }
  };

  return (
    <div className="page">
      <PageHeader
        eyebrow="ROOT MEMBERS / 根系玩家"
        title="每一个名字，都是一条根系。"
        description="查询通过皮肤站登录过的玩家，查看活跃会话并处理封禁。"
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
              aria-label="搜索玩家"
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
                className={bannedFilter === value ? "is-active" : ""}
                onClick={() => {
                  setBannedFilter(value);
                  setPage(1);
                }}
              >
                {label}
              </button>
            ))}
          </div>
          {data && (
            <span className="panel-meta">
              共 {data.pagination.total} 位玩家
            </span>
          )}
        </div>

        {loading ? (
          <LoadingBlock label="正在沿根系查找玩家" />
        ) : !data || data.items.length === 0 ? (
          <EmptyState
            icon={UserRoundSearch}
            title={query ? "没有找到匹配的玩家" : "还没有玩家进入初芽"}
            description={
              query
                ? "试试更短的关键词，或调整封禁状态筛选。"
                : "玩家首次通过皮肤站登录后会自动出现在这里。"
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>玩家</th>
                  <th>UUID</th>
                  <th>登录</th>
                  <th>活跃会话</th>
                  <th>状态</th>
                  <th className="align-right">操作</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((player) => (
                  <tr key={player.id}>
                    <td>
                      <div className="player-cell">
                        <Avatar src={player.avatarUrl} name={player.username} size={38} />
                        <div>
                          <strong>{player.username}</strong>
                          <span>{player.loginCount} 次登录</span>
                        </div>
                      </div>
                    </td>
                    <td>
                      <code className="uuid">{player.uuid}</code>
                    </td>
                    <td>
                      <div className="stacked-cell">
                        <span>{timeAgo(player.lastLoginAt)}</span>
                        <small>{formatFullDate(player.lastLoginAt)}</small>
                      </div>
                    </td>
                    <td>
                      <span className={`session-count ${player.activeSessions ? "is-active" : ""}`}>
                        {player.activeSessions ?? 0}
                      </span>
                    </td>
                    <td>
                      {player.banned ? (
                        <div className="stacked-cell">
                          <span className="chip chip--rose">
                            <ShieldBan size={12} /> 已封禁
                          </span>
                          <small>{player.bannedReason || "未填写原因"}</small>
                        </div>
                      ) : (
                        <span className="chip chip--green">
                          <ShieldCheck size={12} /> 正常
                        </span>
                      )}
                    </td>
                    <td className="align-right">
                      <button
                        type="button"
                        className={`button button--small ${
                          player.banned ? "button--ghost" : "button--danger-ghost"
                        }`}
                        onClick={() => openBan(player)}
                      >
                        {player.banned ? (
                          <>
                            <ShieldCheck size={14} />
                            解封
                          </>
                        ) : (
                          <>
                            <ShieldBan size={14} />
                            封禁
                          </>
                        )}
                      </button>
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
        open={Boolean(banTarget)}
        title={banTarget?.banned ? "解除这条根系的封禁？" : "封禁这名玩家？"}
        eyebrow={banTarget?.banned ? "UNBAN PLAYER" : "BAN PLAYER"}
        onClose={() => !banBusy && setBanTarget(null)}
        footer={
          <>
            <button
              type="button"
              className="button button--ghost"
              onClick={() => setBanTarget(null)}
              disabled={banBusy}
            >
              取消
            </button>
            <button
              type="button"
              className={`button ${banTarget?.banned ? "button--primary" : "button--danger"}`}
              onClick={() => void applyBan()}
              disabled={banBusy}
            >
              {banBusy ? (
                <InlineLoader label="处理中" />
              ) : banTarget?.banned ? (
                "确认解封"
              ) : (
                "确认封禁"
              )}
            </button>
          </>
        }
      >
        {banTarget && (
          <div className="ban-summary">
            <div className="player-cell">
              <Avatar src={banTarget.avatarUrl} name={banTarget.username} size={44} />
              <div>
                <strong>{banTarget.username}</strong>
                <code className="uuid">{banTarget.uuid}</code>
              </div>
            </div>
            {banTarget.banned ? (
              <p className="confirm-copy">
                解封后玩家可立即重新通过皮肤站登录。原封禁原因：
                {banTarget.bannedReason || "未填写"}。
              </p>
            ) : (
              <label className="field">
                <span className="field__label">封禁原因</span>
                <textarea
                  value={banReason}
                  onChange={(event) => setBanReason(event.target.value)}
                  rows={4}
                  maxLength={300}
                  placeholder="说明原因，玩家登录时会看到这段文字。"
                  autoFocus
                />
              </label>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
