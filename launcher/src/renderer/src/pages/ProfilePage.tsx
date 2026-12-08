import { motion } from 'framer-motion'
import {
  Box,
  CalendarClock,
  Check,
  Copy,
  Cpu,
  ExternalLink,
  FileText,
  FolderOpen,
  HardDrive,
  KeyRound,
  MapPin,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  UserRound
} from 'lucide-react'
import { useEffect } from 'react'
import { formatDate, formatMemory, shortUuid } from '../lib/format'
import { useAppStore } from '../state/appStore'
import { PageHeader } from '../components/PageHeader'
import { SkinAvatar } from '../components/SkinAvatar'

function InfoStat({
  icon: Icon,
  label,
  value,
  detail
}: {
  icon: typeof Box
  label: string
  value: string
  detail?: string
}) {
  return (
    <div className="info-stat">
      <span className="info-stat__icon">
        <Icon size={17} />
      </span>
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
        {detail && <em>{detail}</em>}
      </div>
    </div>
  )
}

export function ProfilePage() {
  const bootstrap = useAppStore((state) => state.bootstrap)
  const session = useAppStore((state) => state.session)
  const settings = useAppStore((state) => state.settings)
  const versions = useAppStore((state) => state.versions)
  const javas = useAppStore((state) => state.javas)
  const latestLog = useAppStore((state) => state.latestLog)
  const logLoading = useAppStore((state) => state.logLoading)
  const openGameDir = useAppStore((state) => state.openGameDir)
  const openLogs = useAppStore((state) => state.openLogs)
  const readLog = useAppStore((state) => state.readLog)
  const logout = useAppStore((state) => state.logout)
  const openAccountCenter = useAppStore((state) => state.openAccountCenter)
  const toast = useAppStore((state) => state.toast)

  const version =
    versions.find((item) => item.folderName === settings?.versionId) ?? versions[0] ?? null
  const java = javas.find((item) => item.path === settings?.javaPath) ?? javas[0] ?? null
  const selectedProfile = session?.minecraft.selectedProfile
  const availableProfiles = session?.minecraft.availableProfiles ?? []

  useEffect(() => {
    if (!latestLog) {
      void readLog()
    }
  }, [latestLog, readLog])

  const copyUuid = async () => {
    if (!session?.user.uuid) return
    try {
      await navigator.clipboard.writeText(session.user.uuid)
      toast('success', 'UUID 已复制', shortUuid(session.user.uuid))
    } catch {
      toast('error', '复制失败', '请手动选择 UUID。')
    }
  }

  return (
    <div className="profile-page">
      <PageHeader
        kicker="PLAYER ARCHIVE / 03"
        title="玩家档案"
        description="你的初芽身份、本地实例与最近一次启动记录都会收录在这份档案中。"
        actions={
          <button className="secondary-button secondary-button--ghost" type="button" onClick={() => void openGameDir()}>
            <FolderOpen size={15} />
            打开游戏目录
          </button>
        }
      />

      <div className="profile-hero glass-panel">
        <div className="profile-hero__portrait">
          <div className="profile-hero__halo" />
          <SkinAvatar
            src={session?.user.skinDataUrl}
            name={session?.user.name ?? '初芽'}
            size={116}
            className="profile-hero__skin"
          />
          <span className="profile-hero__online">
            <span />
            AUTHENTICATED
          </span>
        </div>

        <div className="profile-hero__identity">
          <span className="profile-hero__eyebrow">
            <Sparkles size={13} />
            PRIME MEMBER · YGGDRASIL
          </span>
          <h2>{selectedProfile?.name ?? session?.user.name ?? '未登录'}</h2>
          <p>{bootstrap?.brand.description}</p>
          <div className="profile-hero__meta">
            <button
              type="button"
              title={session?.user.uuid ? `完整 UUID：${session.user.uuid}` : undefined}
              onClick={() => void copyUuid()}
            >
              <span>角色 UUID</span>
              <strong>{shortUuid(session?.user.uuid ?? '—')}</strong>
              <Copy size={12} />
            </button>
            <span>
              <CalendarClock size={13} />
              登录有效期至 {formatDate(session?.sessionExpiresAt ?? '')}
            </span>
            {availableProfiles.length > 1 && (
              <span>
                <UserRound size={13} />
                该皮肤站账号共有 {availableProfiles.length} 个角色
              </span>
            )}
          </div>
        </div>

        <div className="profile-hero__actions">
          <button className="secondary-button" type="button" onClick={() => void openLogs()}>
            <FileText size={15} />
            启动日志
          </button>
          <button className="danger-ghost-button" type="button" onClick={() => void logout()}>
            退出当前账号
          </button>
        </div>
      </div>

      <div className="profile-stats">
        <InfoStat
          icon={Box}
          label="游戏实例"
          value={version?.folderName ?? '未找到'}
          detail={`${version?.mcVersion ?? '—'} · ${version?.loader ?? '未知加载器'}`}
        />
        <InfoStat
          icon={HardDrive}
          label="模组数量"
          value={`${version?.modCount ?? 0} 个`}
          detail={version?.isolated ? '版本隔离目录已启用' : '共享 .minecraft 目录'}
        />
        <InfoStat
          icon={Cpu}
          label="Java 环境"
          value={java ? `Java ${java.major}` : '未检测'}
          detail={
            java?.version ??
            `请在设置中选择 Java ${
              version?.javaMajor || bootstrap?.launcher.recommendedJavaMajor || 21
            }`
          }
        />
        <InfoStat
          icon={MapPin}
          label="目标服务器"
          value={bootstrap?.server.displayAddress ?? '未配置'}
          detail={`${bootstrap?.server.loaderVersion ?? 'NeoForge'} · 守护模组自动连接`}
        />
      </div>

      <div className="profile-grid">
        <section className="profile-card glass-panel">
          <div className="card-heading">
            <div>
              <span className="card-heading__kicker">
                <HardDrive size={13} />
                LOCAL INSTANCE
              </span>
              <h2>本地路径与内存</h2>
            </div>
            <button className="icon-button" type="button" onClick={() => void openGameDir()}>
              <ExternalLink size={15} />
            </button>
          </div>

          <div className="path-block">
            <span>GAME ROOT</span>
            <strong title={settings?.gameRoot}>{settings?.gameRoot || '尚未配置'}</strong>
          </div>
          <div className="path-block">
            <span>JAVA EXECUTABLE</span>
            <strong title={settings?.javaPath}>{settings?.javaPath || '尚未选择'}</strong>
          </div>

          <div className="memory-readout">
            <span>分配内存</span>
            <strong>{settings ? formatMemory(settings.memoryMb) : '—'}</strong>
            <em>{settings?.memoryMb ?? 0} MB / JVM HEAP</em>
          </div>

          <div className="button-row">
            <button className="secondary-button" type="button" onClick={() => void openGameDir()}>
              <FolderOpen size={14} />
              游戏目录
            </button>
            <button className="secondary-button" type="button" onClick={() => void openLogs()}>
              <FileText size={14} />
              日志目录
            </button>
          </div>
        </section>

        <section className="profile-card glass-panel">
          <div className="card-heading">
            <div>
              <span className="card-heading__kicker">
                <ShieldCheck size={13} />
                IDENTITY SECURITY
              </span>
              <h2>身份与安全</h2>
            </div>
            <span className="security-badge">
              <Check size={12} />
              SECURE
            </span>
          </div>

          <div className="security-list">
            <div>
              <span className="security-list__icon">
                <KeyRound size={16} />
              </span>
              <div>
                <strong>皮肤站外置登录</strong>
                <p>身份由 Yggdrasil 服务提供，启动器不保存明文密码。</p>
              </div>
              <Check size={15} />
            </div>
            <div>
              <span className="security-list__icon">
                <ShieldCheck size={16} />
              </span>
              <div>
                <strong>本机加密会话</strong>
                <p>登录令牌通过系统安全存储加密，仅在当前设备有效。</p>
              </div>
              <Check size={15} />
            </div>
            <div>
              <span className="security-list__icon">
                <UserRound size={16} />
              </span>
              <div>
                <strong>无离线登录入口</strong>
                <p>所有玩家都必须通过初芽通行证完成身份验证。</p>
              </div>
              <Check size={15} />
            </div>
          </div>

          <button
            className="secondary-button secondary-button--full"
            type="button"
            onClick={() => void openAccountCenter()}
          >
            <ExternalLink size={14} />
            账户中心 / 邮箱验证
          </button>
        </section>
      </div>

      <section className="log-panel glass-panel">
        <div className="card-heading">
          <div>
            <span className="card-heading__kicker">
              <FileText size={13} />
              LATEST LAUNCH LOG
            </span>
            <h2>最近一次启动记录</h2>
          </div>
          <button
            className="secondary-button secondary-button--small"
            type="button"
            onClick={() => void readLog()}
            disabled={logLoading}
          >
            <RefreshCw size={13} className={logLoading ? 'spin' : ''} />
            刷新
          </button>
        </div>
        <pre className="log-viewer">
          {logLoading
            ? '正在读取启动日志…'
            : latestLog || '还没有启动记录。启动一次游戏后，这里会显示脱敏后的 Java 日志。'}
        </pre>
      </section>
    </div>
  )
}
