import { motion } from 'framer-motion'
import {
  ArrowUpRight,
  Boxes,
  ChevronRight,
  CircleDot,
  Copy,
  Cpu,
  Feather,
  Gauge,
  HardDrive,
  Network,
  Play,
  Radio,
  Sparkles,
  TriangleAlert,
  Users
} from 'lucide-react'
import { useMemo, useState, type CSSProperties } from 'react'
import { formatMemory, formatRelativeDate } from '../lib/format'
import { useAppStore } from '../state/appStore'
import { ServerStatusPill } from '../components/ServerStatusPill'

export function HomePage() {
  const bootstrap = useAppStore((state) => state.bootstrap)
  const session = useAppStore((state) => state.session)
  const settings = useAppStore((state) => state.settings)
  const versions = useAppStore((state) => state.versions)
  const javas = useAppStore((state) => state.javas)
  const serverStatus = useAppStore((state) => state.serverStatus)
  const launching = useAppStore((state) => state.launching)
  const launch = useAppStore((state) => state.launch)
  const setPage = useAppStore((state) => state.setPage)
  const openProfileManager = useAppStore((state) => state.openProfileManager)
  const toast = useAppStore((state) => state.toast)
  const [copied, setCopied] = useState(false)

  const version = useMemo(
    () =>
      versions.find((item) => item.folderName === settings?.versionId) ??
      versions.find((item) => item.runnable) ??
      versions[0] ??
      null,
    [settings?.versionId, versions]
  )
  const selectedJava = javas.find((java) => java.path === settings?.javaPath) ?? javas[0] ?? null
  const announcements = bootstrap?.announcements ?? []
  const featured = announcements.find((item) => item.pinned) ?? announcements[0] ?? null
  const onlinePercent = serverStatus?.playersMax
    ? Math.max(0.04, Math.min(1, serverStatus.playersOnline / serverStatus.playersMax))
    : 0
  const hasProfile = Boolean(
    session?.minecraft.selectedProfile?.id &&
      session?.minecraft.selectedProfile?.name &&
      (session?.minecraft.availableProfiles?.length ?? 0) > 0
  )
  const busy =
    Boolean(launching) &&
    !['error', 'exited'].includes(launching?.phase ?? '')
  const launchDisabled =
    !session ||
    !hasProfile ||
    bootstrap?.source === 'fallback' ||
    !settings?.gameRoot ||
    !settings?.javaPath ||
    !version?.runnable ||
    busy

  const copyAddress = async () => {
    if (!bootstrap?.server.displayAddress) return
    try {
      await navigator.clipboard.writeText(bootstrap.server.displayAddress)
      setCopied(true)
      toast('success', '服务器地址已复制', bootstrap.server.displayAddress)
      window.setTimeout(() => setCopied(false), 1_800)
    } catch {
      toast('error', '复制失败', '请手动选择服务器地址。')
    }
  }

  return (
    <div className="home-page">
      <motion.section
        className="hero-panel"
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="hero-panel__image">
          <img src="/hero-sprout.png" alt="" draggable={false} />
        </div>
        <div className="hero-panel__wash" />
        <div className="hero-panel__contours" />
        <div className="hero-panel__scanline" />

        <div className="hero-panel__topbar">
          <span className="eyebrow">
            <CircleDot size={10} />
            {bootstrap?.brand.season ?? 'SEASON 01 · 科技冒险'}
          </span>
          <div className="hero-panel__coords">
            <span>PRIME WORLD / 01</span>
            <i />
            <span>ROOT NETWORK</span>
          </div>
        </div>

        <div className="hero-copy">
          <span className="hero-copy__index">A WORLD REBORN THROUGH MACHINE AND ROOT</span>
          <h1>
            {bootstrap?.brand.serverName ?? '初芽'}
            <span>{bootstrap?.brand.englishName ?? 'SPROUT'} // HORIZON</span>
          </h1>
          <p>{bootstrap?.brand.tagline ?? '让旧世界的根，穿过钢铁重新生长。'}</p>
          <div className="hero-copy__tags">
            <span>{version?.mcVersion ?? '未选择版本'}</span>
            <span>
              {version?.loader ?? '加载器未知'}
              {version?.loaderVersion ? ` ${version.loaderVersion}` : ''}
            </span>
            <span>{version?.modCount ?? 0} MODS</span>
            <span>
              YGGDRASIL · JAVA{' '}
              {version?.javaMajor || bootstrap?.launcher.recommendedJavaMajor || 21}
            </span>
          </div>
        </div>

        <aside className="launch-console">
          <div className="launch-console__head">
            <span>
              <Radio size={12} />
              WORLD ACCESS
            </span>
            <ServerStatusPill status={serverStatus} compact />
          </div>

          <div className="launch-console__version">
            <span className="launch-console__eyebrow">SELECTED INSTANCE</span>
            <strong>{version?.folderName ?? '未找到版本'}</strong>
            <em>
              {version?.loader ?? bootstrap?.server.loader ?? 'NeoForge'}{' '}
              {version?.loaderVersion ?? bootstrap?.server.loaderVersion ?? ''}
            </em>
            {hasProfile && (
              <span className="launch-console__identity">
                当前角色 · {session?.minecraft.selectedProfile?.name}
              </span>
            )}
          </div>

          <div className="launch-console__metrics">
            <div>
              <Gauge size={14} />
              <span>内存</span>
              <strong>{settings ? formatMemory(settings.memoryMb) : '—'}</strong>
            </div>
            <div>
              <Cpu size={14} />
              <span>Java</span>
              <strong>{selectedJava ? `Java ${selectedJava.major}` : '未检测'}</strong>
            </div>
          </div>

          {session && !hasProfile && (
            <div className="profile-gate-banner" role="alert">
              <TriangleAlert size={14} />
              <div>
                <strong>未创建游戏角色，无法启动</strong>
                <span>你的皮肤站账号还没有游戏角色。请先在皮肤站创建角色，否则启动按钮会保持禁用。</span>
              </div>
              <button type="button" onClick={() => void openProfileManager()}>
                创建游戏角色
              </button>
            </div>
          )}

          <button
            className="launch-button"
            type="button"
            onClick={() => void launch()}
            disabled={launchDisabled}
            title={
              !hasProfile
                ? '你的皮肤站账号还没有游戏角色，未创建角色前不能启动游戏。'
                : bootstrap?.source === 'fallback'
                  ? '认证中心配置未加载，已拒绝启动'
                  : !settings?.gameRoot
                    ? '请先选择游戏目录'
                    : !version?.runnable
                      ? version?.problem ?? '没有可启动的版本'
                      : !settings?.javaPath
                        ? '请先选择 Java 运行环境'
                        : undefined
            }
          >
            <span className="launch-button__glow" />
            <span className="launch-button__icon">
              <Play size={17} fill="currentColor" />
            </span>
            <span className="launch-button__copy">
              <strong>{busy ? '正在启动游戏' : '启动游戏'}</strong>
              <em>LAUNCH / GAME</em>
            </span>
            <ArrowUpRight size={18} />
          </button>

          <div className="launch-console__foot">
            <span>{bootstrap?.server.displayAddress ?? '服务器地址未配置'}</span>
            <button type="button" onClick={() => void copyAddress()} aria-label="复制服务器地址">
              <Copy size={12} />
              {copied ? '已复制' : '复制地址'}
            </button>
          </div>
        </aside>

        <div className="hero-panel__bottom">
          <span>CHUYA PRIME LAUNCHER</span>
          <span>SECURE SESSION / AES-256</span>
          <span>WORLD SEED · 2026</span>
        </div>
      </motion.section>

      <div className="home-grid">
        <motion.section
          className="home-card home-card--news"
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1, duration: 0.55 }}
        >
          <div className="card-heading">
            <div>
              <span className="card-heading__kicker">
                <Feather size={13} />
                DISPATCHES
              </span>
              <h2>来自世界树的消息</h2>
            </div>
            <button className="text-button" type="button" onClick={() => setPage('announcements')}>
              查看全部
              <ChevronRight size={14} />
            </button>
          </div>

          {featured ? (
            <button
              type="button"
              className="featured-news"
              onClick={() => setPage('announcements')}
            >
              <span className="featured-news__meta">
                <em>{featured.category}</em>
                <i />
                {formatRelativeDate(featured.publishedAt)}
                {featured.pinned && <span className="pin-label">PINNED</span>}
              </span>
              <strong>{featured.title}</strong>
              <p>{featured.summary}</p>
              <span className="featured-news__link">
                阅读完整公告
                <ArrowUpRight size={14} />
              </span>
            </button>
          ) : (
            <div className="empty-card">
              <Sparkles size={20} />
              <strong>新的故事尚未落笔</strong>
              <span>管理员发布公告后，会在这里出现。</span>
            </div>
          )}

          <div className="news-list">
            {announcements.slice(1, 3).map((item) => (
              <button
                className="news-row"
                type="button"
                key={item.id}
                onClick={() => setPage('announcements')}
              >
                <span className="news-row__date">{formatRelativeDate(item.publishedAt)}</span>
                <span className="news-row__tag">{item.category}</span>
                <span className="news-row__title">{item.title}</span>
                <ChevronRight size={14} />
              </button>
            ))}
          </div>
        </motion.section>

        <motion.section
          className="home-card home-card--telemetry"
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.17, duration: 0.55 }}
        >
          <div className="card-heading">
            <div>
              <span className="card-heading__kicker">
                <Network size={13} />
                TELEMETRY
              </span>
              <h2>根系遥测</h2>
            </div>
            <span className={`telemetry-state ${serverStatus?.online ? 'is-live' : 'is-down'}`}>
              {serverStatus?.online ? 'LIVE' : 'UNREACHABLE'}
            </span>
          </div>

          <div className="telemetry-main">
            <div
              className="player-gauge"
              style={{ '--player-progress': `${onlinePercent * 360}deg` } as CSSProperties}
            >
              <div className="player-gauge__inner">
                <Users size={17} />
                <strong>{serverStatus?.online ? serverStatus.playersOnline : '—'}</strong>
                <span>/ {serverStatus?.playersMax || '—'} 在线</span>
              </div>
            </div>
            <div className="telemetry-facts">
              <div>
                <span>延迟</span>
                <strong>
                  {serverStatus?.online && serverStatus.latencyMs !== null
                    ? `${serverStatus.latencyMs} ms`
                    : '不可用'}
                </strong>
              </div>
              <div>
                <span>世界版本</span>
                <strong>{serverStatus?.version || bootstrap?.server.gameVersion || '1.21.1'}</strong>
              </div>
              <div>
                <span>连接地址</span>
                <strong>{bootstrap?.server.displayAddress || '未配置'}</strong>
              </div>
            </div>
          </div>

          <div className="telemetry-motd">
            <span className="telemetry-motd__dot" />
            <p>{serverStatus?.motd || serverStatus?.error || '正在等待服务器遥测信号…'}</p>
          </div>
        </motion.section>

        <motion.section
          className="home-card home-card--instance"
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.24, duration: 0.55 }}
        >
          <div className="card-heading">
            <div>
              <span className="card-heading__kicker">
                <Boxes size={13} />
                INSTANCE
              </span>
              <h2>本地档案</h2>
            </div>
            <button className="icon-button" type="button" onClick={() => setPage('profile')}>
              <ArrowUpRight size={15} />
            </button>
          </div>

          <div className="instance-code">
            <span>{version?.mcVersion ?? '1.21.1'}</span>
            <strong>{version?.folderName ?? 'NO INSTANCE'}</strong>
            <em>{version?.loader ?? 'NeoForge'} / ISOLATED</em>
          </div>

          <div className="instance-stats">
            <div>
              <HardDrive size={14} />
              <span>模组</span>
              <strong>{version?.modCount ?? 0}</strong>
            </div>
            <div>
              <Cpu size={14} />
              <span>Java</span>
              <strong>{selectedJava?.major ?? '—'}</strong>
            </div>
          </div>

          <div className="instance-path">
            <span>GAME ROOT</span>
            <strong title={settings?.gameRoot}>{settings?.gameRoot || '尚未选择目录'}</strong>
          </div>
        </motion.section>
      </div>

      <footer className="dashboard-footer">
        <span>
          <CircleDot size={9} />
          CHUYA NETWORK · ROOT NODE 01
        </span>
        <span>YGGDRASIL SESSION · ENCRYPTED LOCALLY</span>
        <span>初芽，正在生长</span>
      </footer>
    </div>
  )
}
