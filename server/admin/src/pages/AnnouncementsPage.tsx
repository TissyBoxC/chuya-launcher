import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  Eye,
  EyeOff,
  Megaphone,
  Pencil,
  Pin,
  Plus,
  RefreshCw,
  Trash2
} from "lucide-react";
import { del, get, post, put } from "../api";
import { EmptyState } from "../components/EmptyState";
import { Modal } from "../components/Modal";
import { InlineLoader, LoadingBlock, PageHeader, Panel } from "../components/UI";
import { useToast } from "../components/Toast";
import type { Announcement, Pagination } from "../types";
import { formatFullDate } from "../utils";

interface Draft {
  title: string;
  body: string;
  category: string;
  pinned: boolean;
  published: boolean;
  sortOrder: string;
}

const emptyDraft: Draft = {
  title: "",
  body: "",
  category: "更新",
  pinned: false,
  published: true,
  sortOrder: "0"
};

function toDraft(item: Announcement): Draft {
  return {
    title: item.title,
    body: item.body,
    category: item.category,
    pinned: item.pinned,
    published: item.published,
    sortOrder: String(item.sortOrder)
  };
}

export function AnnouncementsPage() {
  const { notify } = useToast();
  const [items, setItems] = useState<Announcement[]>([]);
  const [pagination, setPagination] = useState<Pagination>({
    page: 1,
    pageSize: 20,
    total: 0,
    pages: 1
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<Announcement | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<Announcement | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(
    async (page = 1, silent = false) => {
      if (!silent) {
        setRefreshing(true);
      }
      try {
        const data = await get<{ items: Announcement[]; pagination: Pagination }>(
          `/admin/announcements?page=${page}&pageSize=20`
        );
        setItems(data.items);
        setPagination(data.pagination);
      } catch (caught) {
        notify(caught instanceof Error ? caught.message : "读取公告失败。", "error");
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

  const openCreate = () => {
    setEditing(null);
    setDraft(emptyDraft);
    setError("");
    setEditorOpen(true);
  };

  const openEdit = (item: Announcement) => {
    setEditing(item);
    setDraft(toDraft(item));
    setError("");
    setEditorOpen(true);
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    if (!draft.title.trim() || !draft.body.trim()) {
      setError("标题和正文都不能为空。");
      return;
    }
    setSaving(true);
    const payload = {
      title: draft.title.trim(),
      body: draft.body.trim(),
      category: draft.category.trim() || "更新",
      pinned: draft.pinned,
      published: draft.published,
      sortOrder: Number.parseInt(draft.sortOrder, 10) || 0
    };
    try {
      if (editing) {
        await put<Announcement>(`/admin/announcements/${editing.id}`, payload);
        notify("公告已更新，并会同步到启动器。", "success");
      } else {
        await post<Announcement>("/admin/announcements", payload);
        notify("公告已发布到初芽。", "success");
      }
      setEditorOpen(false);
      await load(editing ? pagination.page : 1);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "保存公告失败。");
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) {
      return;
    }
    setDeleting(true);
    try {
      await del(`/admin/announcements/${deleteTarget.id}`);
      notify("公告已删除。", "success");
      setDeleteTarget(null);
      await load(Math.max(1, items.length === 1 ? pagination.page - 1 : pagination.page));
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : "删除失败。", "error");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="page">
      <PageHeader
        eyebrow="WORLD BULLETIN / 世界公告"
        title="让消息先于脚步抵达。"
        description="公告会出现在启动器主页与公告页，置顶内容优先展示。"
        actions={
          <>
            <button
              type="button"
              className="button button--ghost"
              onClick={() => void load(pagination.page)}
              disabled={refreshing}
            >
              <RefreshCw size={15} className={refreshing ? "spin" : ""} />
              刷新
            </button>
            <button type="button" className="button button--primary" onClick={openCreate}>
              <Plus size={16} />
              新建公告
            </button>
          </>
        }
      />

      {loading ? (
        <LoadingBlock label="正在整理世界公告" />
      ) : (
        <Panel className="announcement-panel">
          <div className="announcement-toolbar">
            <div>
              <span className="eyebrow">ALL BULLETINS</span>
              <strong>{pagination.total} 条公告</strong>
            </div>
            <span className="panel-meta">置顶优先 · 再按权重与时间排序</span>
          </div>

          {items.length === 0 ? (
            <EmptyState
              icon={Megaphone}
              title="公告区还是一片安静的土壤"
              description="发布第一条公告，让玩家知道世界正在发生什么。"
              action={
                <button type="button" className="button button--primary" onClick={openCreate}>
                  <Plus size={16} />
                  写下第一条
                </button>
              }
            />
          ) : (
            <div className="announcement-list">
              {items.map((item) => (
                <article key={item.id} className="announcement-card">
                  <div className="announcement-card__rail">
                    <span className={`announcement-card__icon ${item.pinned ? "is-pinned" : ""}`}>
                      {item.pinned ? <Pin size={18} /> : <Megaphone size={18} />}
                    </span>
                    <span className="announcement-card__line" />
                  </div>
                  <div className="announcement-card__body">
                    <div className="announcement-card__meta">
                      <span className="chip chip--green">{item.category}</span>
                      {item.pinned && <span className="chip chip--gold">置顶</span>}
                      <span className={`chip ${item.published ? "chip--muted" : "chip--rose"}`}>
                        {item.published ? (
                          <>
                            <Eye size={12} /> 已发布
                          </>
                        ) : (
                          <>
                            <EyeOff size={12} /> 草稿
                          </>
                        )}
                      </span>
                      <span className="announcement-card__time">
                        {formatFullDate(item.publishedAt)}
                      </span>
                    </div>
                    <h3>{item.title}</h3>
                    <p>{item.body}</p>
                    <div className="announcement-card__footer">
                      <span>排序权重 {item.sortOrder}</span>
                      <div className="row-actions">
                        <button
                          type="button"
                          className="button button--small button--ghost"
                          onClick={() => openEdit(item)}
                        >
                          <Pencil size={14} />
                          编辑
                        </button>
                        <button
                          type="button"
                          className="button button--small button--danger-ghost"
                          onClick={() => setDeleteTarget(item)}
                        >
                          <Trash2 size={14} />
                          删除
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              ))}
            </div>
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
      )}

      <Modal
        open={editorOpen}
        title={editing ? "编辑公告" : "新建世界公告"}
        eyebrow={editing ? "EDIT BULLETIN" : "NEW BULLETIN"}
        onClose={() => !saving && setEditorOpen(false)}
        width="wide"
        footer={
          <>
            <button
              type="button"
              className="button button--ghost"
              onClick={() => setEditorOpen(false)}
              disabled={saving}
            >
              取消
            </button>
            <button
              type="submit"
              form="announcement-form"
              className="button button--primary"
              disabled={saving}
            >
              {saving ? <InlineLoader label="保存中" /> : editing ? "保存修改" : "发布公告"}
            </button>
          </>
        }
      >
        <form id="announcement-form" className="form-grid" onSubmit={save}>
          <label className="field field--wide">
            <span className="field__label">标题</span>
            <input
              value={draft.title}
              onChange={(event) => setDraft({ ...draft, title: event.target.value })}
              maxLength={80}
              placeholder="例如：初芽 · 第二片根系展开"
              autoFocus
            />
          </label>
          <label className="field">
            <span className="field__label">分类</span>
            <input
              value={draft.category}
              onChange={(event) => setDraft({ ...draft, category: event.target.value })}
              maxLength={24}
              placeholder="更新"
            />
          </label>
          <label className="field">
            <span className="field__label">排序权重</span>
            <input
              type="number"
              value={draft.sortOrder}
              onChange={(event) => setDraft({ ...draft, sortOrder: event.target.value })}
              min={-10_000}
              max={10_000}
            />
          </label>
          <label className="field field--wide">
            <span className="field__label">
              正文
              <small>{draft.body.length} / 10000</small>
            </span>
            <textarea
              value={draft.body}
              onChange={(event) => setDraft({ ...draft, body: event.target.value })}
              maxLength={10_000}
              rows={9}
              placeholder="写下这次更新、活动或世界变化。换行会保留在启动器公告中。"
            />
          </label>
          <div className="check-row field--wide">
            <label className="check">
              <input
                type="checkbox"
                checked={draft.pinned}
                onChange={(event) => setDraft({ ...draft, pinned: event.target.checked })}
              />
              <span>
                <strong>置顶公告</strong>
                <small>优先展示在启动器主页</small>
              </span>
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={draft.published}
                onChange={(event) => setDraft({ ...draft, published: event.target.checked })}
              />
              <span>
                <strong>立即发布</strong>
                <small>取消后保存为草稿</small>
              </span>
            </label>
          </div>
          {error && <div className="form-error field--wide">{error}</div>}
        </form>
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        title="删除这条公告？"
        eyebrow="DELETE BULLETIN"
        onClose={() => !deleting && setDeleteTarget(null)}
        footer={
          <>
            <button
              type="button"
              className="button button--ghost"
              onClick={() => setDeleteTarget(null)}
              disabled={deleting}
            >
              保留
            </button>
            <button
              type="button"
              className="button button--danger"
              onClick={() => void confirmDelete()}
              disabled={deleting}
            >
              {deleting ? <InlineLoader label="删除中" /> : "确认删除"}
            </button>
          </>
        }
      >
        <p className="confirm-copy">
          「{deleteTarget?.title}」将从启动器与公告页移除。此操作会写入审计日志，但无法恢复公告内容。
        </p>
      </Modal>
    </div>
  );
}
