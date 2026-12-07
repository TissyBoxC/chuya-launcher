import { useCallback, useEffect, useState } from "react";
import { RefreshCw, ScrollText, ShieldCheck } from "lucide-react";
import { get } from "../api";
import { EmptyState } from "../components/EmptyState";
import { LoadingBlock, PageHeader, Panel } from "../components/UI";
import { useToast } from "../components/Toast";
import type { AuditEntry, Pagination } from "../types";
import { auditLabel, formatFullDate, parseDetail } from "../utils";

export function AuditPage() {
  const { notify } = useToast();
  const [items, setItems] = useState<AuditEntry[]>([]);
  const [pagination, setPagination] = useState<Pagination>({
    page: 1,
    pageSize: 20,
    total: 0,
    pages: 1
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(
    async (page = 1) => {
      setRefreshing(true);
      try {
        const data = await get<{ items: AuditEntry[]; pagination: Pagination }>(
          `/admin/audit?page=${page}&pageSize=20`
        );
        setItems(data.items);
        setPagination(data.pagination);
      } catch (caught) {
        notify(caught instanceof Error ? caught.message : "读取审计日志失败。", "error");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [notify]
  );

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="page">
      <PageHeader
        eyebrow="AUDIT TRAIL / 审计日志"
        title="每一次触碰，都会留下年轮。"
        description="记录管理员登录、配置修改、公告维护与玩家封禁操作；不记录密码或访问令牌。"
        actions={
          <button
            type="button"
            className="button button--ghost"
            onClick={() => void load(pagination.page)}
            disabled={refreshing}
          >
            <RefreshCw size={15} className={refreshing ? "spin" : ""} />
            刷新
          </button>
        }
      />

      <Panel>
        {loading ? (
          <LoadingBlock label="正在读取年轮" />
        ) : items.length === 0 ? (
          <EmptyState
            icon={ScrollText}
            title="年轮尚未形成"
            description="管理员登录或修改数据后，审计记录会出现在这里。"
          />
        ) : (
          <>
            <div className="audit-table-head">
              <div>
                <span className="eyebrow">SECURITY TRAIL</span>
                <strong>{pagination.total} 条记录</strong>
              </div>
              <span className="chip chip--green">
                <ShieldCheck size={12} />
                仅追加
              </span>
            </div>
            <div className="table-wrap">
              <table className="data-table audit-table">
                <thead>
                  <tr>
                    <th>时间</th>
                    <th>动作</th>
                    <th>操作者</th>
                    <th>对象</th>
                    <th>详情</th>
                    <th>来源</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((entry) => (
                    <tr key={entry.id}>
                      <td className="nowrap">{formatFullDate(entry.createdAt)}</td>
                      <td>
                        <span className="audit-action">{auditLabel(entry.action)}</span>
                        <small className="audit-code">{entry.action}</small>
                      </td>
                      <td>{entry.actor}</td>
                      <td>
                        {entry.target ? (
                          <code className="audit-target">{entry.target}</code>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="audit-detail">{parseDetail(entry.detail)}</td>
                      <td>
                        <code className="audit-target">
                          {entry.ipHash ? entry.ipHash.slice(0, 10) : "—"}
                        </code>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        {pagination.pages > 1 && (
          <div className="pagination">
            <button
              type="button"
              className="button button--small button--ghost"
              disabled={pagination.page <= 1}
              onClick={() => void load(pagination.page - 1)}
            >
              上一页
            </button>
            <span>
              第 {pagination.page} / {pagination.pages} 页
            </span>
            <button
              type="button"
              className="button button--small button--ghost"
              disabled={pagination.page >= pagination.pages}
              onClick={() => void load(pagination.page + 1)}
            >
              下一页
            </button>
          </div>
        )}
      </Panel>
    </div>
  );
}
