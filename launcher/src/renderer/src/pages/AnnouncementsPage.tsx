import { AnimatePresence, motion } from 'framer-motion'
import {
  ArrowLeft,
  CalendarDays,
  ChevronRight,
  Megaphone,
  Pin,
  Radio,
  Sparkles
} from 'lucide-react'
import { useMemo, useState } from 'react'
import type { Announcement } from '../../../shared/types'
import { formatDate, formatRelativeDate } from '../lib/format'
import { useAppStore } from '../state/appStore'
import { PageHeader } from '../components/PageHeader'

function ArticleBody({ item }: { item: Announcement }) {
  return (
    <motion.article
      key={item.id}
      className="announcement-article glass-panel"
      initial={{ opacity: 0, y: 9 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35 }}
    >
      <div className="announcement-article__top">
        <span className="announcement-article__category">
          <Radio size={12} />
          {item.category}
        </span>
        <span className="announcement-article__date">
          <CalendarDays size={13} />
          {formatDate(item.publishedAt)}
        </span>
      </div>
      <h2>{item.title}</h2>
      <p className="announcement-article__summary">{item.summary}</p>
      <div className="announcement-article__rule">
        <span />
        <i />
        <span />
      </div>
      <div className="announcement-article__body">
        {item.body
          .split(/\r?\n/)
          .filter((line, index, all) => line.trim() || index < all.length - 1)
          .map((line, index) => (
            <p key={`${item.id}-${index}`} className={line.trim().startsWith('·') ? 'is-list' : ''}>
              {line || '\u00a0'}
            </p>
          ))}
      </div>
      <div className="announcement-article__signature">
        <span>
          <Sparkles size={13} />
          CHUYA WORLD TREE
        </span>
        <em>首次发布 · {formatRelativeDate(item.publishedAt)}</em>
      </div>
    </motion.article>
  )
}

export function AnnouncementsPage() {
  const bootstrap = useAppStore((state) => state.bootstrap)
  const setPage = useAppStore((state) => state.setPage)
  const announcements = bootstrap?.announcements ?? []
  const [category, setCategory] = useState('全部')
  const [selectedId, setSelectedId] = useState<string | null>(
    announcements.find((item) => item.pinned)?.id ?? announcements[0]?.id ?? null
  )

  const categories = useMemo(
    () => ['全部', ...new Set(announcements.map((item) => item.category))],
    [announcements]
  )
  const filtered = useMemo(
    () =>
      category === '全部'
        ? announcements
        : announcements.filter((item) => item.category === category),
    [announcements, category]
  )
  const selected =
    filtered.find((item) => item.id === selectedId) ??
    filtered.find((item) => item.pinned) ??
    filtered[0] ??
    null

  return (
    <div className="announcements-page">
      <PageHeader
        kicker="WORLD DISPATCHES / 02"
        title="世界公告"
        description="版本更迭、群落活动与来自根系网络的广播。所有时间均以初芽世界时记录。"
        actions={
          <button className="secondary-button secondary-button--ghost" type="button" onClick={() => setPage('home')}>
            <ArrowLeft size={15} />
            返回世界
          </button>
        }
      />

      <div className="announcement-layout">
        <section className="announcement-index glass-panel">
          <div className="announcement-index__top">
            <span>
              <Megaphone size={14} />
              档案索引
            </span>
            <em>{announcements.length.toString().padStart(2, '0')}</em>
          </div>

          <div className="category-filter">
            {categories.map((item) => (
              <button
                key={item}
                type="button"
                className={item === category ? 'is-active' : ''}
                onClick={() => {
                  setCategory(item)
                  setSelectedId(null)
                }}
              >
                {item}
              </button>
            ))}
          </div>

          <div className="announcement-list">
            <AnimatePresence initial={false}>
              {filtered.map((item, index) => (
                <motion.button
                  key={item.id}
                  type="button"
                  className={`announcement-row ${selected?.id === item.id ? 'is-active' : ''}`}
                  initial={{ opacity: 0, x: -6 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ delay: index * 0.035 }}
                  onClick={() => setSelectedId(item.id)}
                >
                  <span className="announcement-row__index">
                    {(index + 1).toString().padStart(2, '0')}
                  </span>
                  <span className="announcement-row__content">
                    <span>
                      {item.category}
                      {item.pinned && (
                        <em>
                          <Pin size={10} />
                          PINNED
                        </em>
                      )}
                    </span>
                    <strong>{item.title}</strong>
                    <small>{formatDate(item.publishedAt)}</small>
                  </span>
                  <ChevronRight size={15} />
                </motion.button>
              ))}
            </AnimatePresence>
          </div>

          {filtered.length === 0 && (
            <div className="announcement-empty">
              <Megaphone size={22} />
              <strong>该分类暂无公告</strong>
              <span>新的世界广播正在准备中。</span>
            </div>
          )}

          <div className="announcement-index__footer">
            <span className="status-dot" />
            SYNCED WITH CHUYA NODE
          </div>
        </section>

        <section className="announcement-reader">
          {selected ? (
            <ArticleBody item={selected} />
          ) : (
            <div className="announcement-placeholder glass-panel">
              <span>NO DISPATCH SELECTED</span>
              <strong>选择一份公告</strong>
              <p>世界树的记录会显示在这里。</p>
            </div>
          )}

          <div className="announcement-reader__meta">
            <span>CHUYA NETWORK / PUBLIC ARCHIVE</span>
            <span>所有公告由管理员在初芽管理台发布</span>
          </div>
        </section>
      </div>
    </div>
  )
}
