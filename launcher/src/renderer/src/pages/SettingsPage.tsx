import { motion } from 'framer-motion'
import {
  Boxes,
  Cpu,
  ExternalLink,
  FileText,
  FolderCog,
  Gauge,
  Info,
  KeyRound,
  LogOut,
  Network,
  RefreshCw,
  Server,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles
} from 'lucide-react'
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { decodeBridgeError } from '../../../shared/bridge-error'
import { formatMemory } from '../lib/format'
import { useAppStore } from '../state/appStore'
import { PageHeader } from '../components/PageHeader'
import { ServerStatusPill } from '../components/ServerStatusPill'

function describeError(error: unknown): string {
  const bridgeError = decodeBridgeError(error)
  if (bridgeError) {
    return bridgeError.message
  }
  return error instanceof Error ? error.message : String(error)
}

function Toggle({
  checked,
  onChange,
  label
}: {
  checked: boolean
  onChange: (value: boolean) => void
  label: string
}) {
  return (
    <button
      className={`toggle ${checked ? 'is-on' : ''}`}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
    >
      <span />
    </button>
  )
}

export function SettingsPage() {
  const bootstrap = useAppStore((state) => state.bootstrap)
  const settings = useAppStore((state) => state.settings)
  const appInfo = useAppStore((state) => state.appInfo)
  const versions = useAppStore((state) => state.versions)
  const javas = useAppStore((state) => state.javas)
  const systemMemoryMb = useAppStore((state) => state.systemMemoryMb)
  const serverStatus = useAppStore((state) => state.serverStatus)
  const chooseGameDir = useAppStore((state) => state.chooseGameDir)
  const chooseJava = useAppStore((state) => state.chooseJava)
  const selectVersion = useAppStore((state) => state.selectVersion)
  const selectJava = useAppStore((state) => state.selectJava)
  const rescanVersions = useAppStore((state) => state.rescanVersions)
  const rescanJava = useAppStore((state) => state.rescanJava)
  const updateSettings = useAppStore((state) => state.updateSettings)
  const openGameDir = useAppStore((state) => state.openGameDir)
  const openLogs = useAppStore((state) => state.openLogs)
  const openAccountCenter = useAppStore((state) => state.openAccountCenter)
  const logout = useAppStore((state) => state.logout)
  const toast = useAppStore((state) => state.toast)

  const remote = bootstrap?.launcher
  const serverVersion = bootstrap?.launcher.defaultVersion ?? 'Clark'
  const isPackaged = Boolean(appInfo?.packaged)
  const minMemory = Math.max(1024, remote?.minMemoryMb ?? 2048)
  const maxMemory = Math.floor(
    Math.max(
      minMemory,
      Math.min(
        remote?.maxMemoryMb ?? 32768,
        Math.max(2048, systemMemoryMb - 2048),
        65536
      )
    ) / 512
  ) * 512

  const [memory, setMemory] = useState(settings?.memoryMb ?? 8192)
  const [savedFlash, setSavedFlash] = useState('')

  useEffect(() => {
    if (settings?.memoryMb) {
      setMemory(settings.memoryMb)
    }
  }, [settings?.memoryMb])

  const sliderPercent = useMemo(() => {
    if (maxMemory <= minMemory) return 0
    return ((memory - minMemory) / (maxMemory - minMemory)) * 100
  }, [maxMemory, memory, minMemory])

  const persistMemory = async () => {
    if (memory === settings?.memoryMb) return
    try {
      await updateSettings({ memoryMb: memory })
      setSavedFlash('内存设置已保存')
      window.setTimeout(() => setSavedFlash(''), 1_800)
    } catch (error) {
      toast('error', '保存内存设置失败', describeError(error))
    }
  }

  const setToggle = async (key: 'autoLogin' | 'closeToTray', value: boolean) => {
    try {
      await updateSettings({ [key]: value })
    } catch (error) {
      toast('error', '保存设置失败', describeError(error))
    }
  }

  return (
    <div className="settings-page">
      <PageHeader
        kicker="LAUNCHER CONTROL / 04"
        title="启动器设置"
        description="管理本地 Java、内存与游戏目录。认证中心由安装包只读配置锁定。"
        actions={
          <div className="settings-status">
            <ServerStatusPill status={serverStatus} compact />
            <span>{savedFlash || '所有更改自动保存'}</span>
          </div>
        }
      />

      <div className="settings-grid">
        <motion.section
          className="settings-card settings-card--wide glass-panel"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <div className="card-heading">
            <div>
              <span className="card-heading__kicker">
                <SlidersHorizontal size={13} />
                INSTANCE & PERFORMANCE
              </span>
              <h2>游戏与性能</h2>
            </div>
            <span className="settings-card__index">01</span>
          </div>

          <div className="settings-row">
            <div className="settings-row__label">
              <span className="settings-row__icon">
                <Boxes size={17} />
              </span>
              <div>
                <strong>游戏版本</strong>
                <p>仅管理员配置的初芽服务器实例可启动；其他版本只用于查看。</p>
              </div>
            </div>
            <div className="settings-row__control settings-row__control--inline">
              <button className="icon-button" type="button" title="重新扫描版本" onClick={() => void rescanVersions()}>
                <RefreshCw size={15} />
              </button>
              <label className="select-control">
                <select
                  value={settings?.versionId ?? ''}
                  onChange={(event) => void selectVersion(event.target.value)}
                >
                  {versions.length === 0 && <option value="">未找到版本</option>}
                  {versions.map((version) => {
                    const nonServerInstance = version.folderName !== serverVersion
                    return (
                      <option
                        key={version.folderName}
                        value={version.folderName}
                        disabled={!version.runnable || nonServerInstance}
                      >
                        {version.folderName} · {version.mcVersion} · {version.loader}
                        {version.runnable ? '' : '（不完整）'}
                        {nonServerInstance ? '（非初芽服务器实例）' : ''}
                      </option>
                    )
                  })}
                </select>
              </label>
            </div>
          </div>

          <div className="settings-row">
            <div className="settings-row__label">
              <span className="settings-row__icon">
                <Cpu size={17} />
              </span>
              <div>
                <strong>Java 运行环境</strong>
                <p>
                  当前整合包推荐 Java {remote?.recommendedJavaMajor ?? 21}，已自动扫描本机环境。
                </p>
              </div>
            </div>
            <div className="settings-row__control settings-row__control--inline">
              <button className="icon-button" type="button" title="重新扫描 Java" onClick={() => void rescanJava()}>
                <RefreshCw size={15} />
              </button>
              <label className="select-control">
                <select
                  value={settings?.javaPath ?? ''}
                  onChange={(event) => void selectJava(event.target.value)}
                >
                  {javas.length === 0 && <option value="">未检测到 Java</option>}
                  {javas.map((java) => (
                    <option key={java.path} value={java.path}>
                      Java {java.major} · {java.version} · {java.vendor || java.architecture}
                    </option>
                  ))}
                </select>
              </label>
              <button className="secondary-button secondary-button--small" type="button" onClick={() => void chooseJava()}>
                浏览
              </button>
            </div>
          </div>

          <div className="settings-row settings-row--memory">
            <div className="settings-row__label">
              <span className="settings-row__icon">
                <Gauge size={17} />
              </span>
              <div>
                <strong>内存分配</strong>
                <p>
                  建议为大型整合包分配 8–12 GB；系统共 {formatMemory(systemMemoryMb)}。
                </p>
              </div>
            </div>
            <div className="memory-control">
              <div className="memory-control__value">
                <strong>{formatMemory(memory)}</strong>
                <span>{memory} MB</span>
              </div>
              <input
                type="range"
                min={minMemory}
                max={maxMemory}
                step={512}
                value={memory}
                style={{ '--slider-progress': `${sliderPercent}%` } as CSSProperties}
                onChange={(event) => setMemory(Number(event.target.value))}
                onPointerUp={() => void persistMemory()}
                onKeyUp={() => void persistMemory()}
                onBlur={() => void persistMemory()}
              />
              <div className="memory-control__scale">
                <span>{formatMemory(minMemory)}</span>
                <span>{formatMemory(maxMemory)}</span>
              </div>
            </div>
          </div>

          <div className="settings-row settings-row--path">
            <div className="settings-row__label">
              <span className="settings-row__icon">
                <FolderCog size={17} />
              </span>
              <div>
                <strong>.minecraft 目录</strong>
                <p>
                  {isPackaged
                    ? '安装版已锁定到安装包注入的游戏目录，不能切换到其他位置。'
                    : '启动器直接使用这个目录，不会下载或覆盖游戏资源。'}
                </p>
              </div>
            </div>
            <div className="settings-row__control settings-row__control--path">
              <span className="path-display" title={settings?.gameRoot}>
                {settings?.gameRoot || '尚未选择目录'}
              </span>
              <button
                className="secondary-button secondary-button--small"
                type="button"
                disabled={isPackaged}
                title={isPackaged ? '安装版已锁定游戏目录' : '选择目录'}
                onClick={() => void chooseGameDir()}
              >
                {isPackaged ? '目录已锁定' : '选择目录'}
              </button>
              <button className="icon-button" type="button" title="打开游戏目录" onClick={() => void openGameDir()}>
                <ExternalLink size={15} />
              </button>
            </div>
          </div>

          <div className="settings-inline-actions">
            <button className="quiet-button" type="button" onClick={() => void openLogs()}>
              <FileText size={14} />
              打开启动日志目录
            </button>
            <span className="settings-inline-actions__hint">
              版本隔离：{versions.find((item) => item.folderName === settings?.versionId)?.isolated ? '已启用' : '未启用'}
            </span>
          </div>
        </motion.section>

        <motion.section
          className="settings-card glass-panel"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.05 }}
        >
          <div className="card-heading">
            <div>
              <span className="card-heading__kicker">
                <KeyRound size={13} />
                ACCOUNT & STARTUP
              </span>
              <h2>账户与启动</h2>
            </div>
            <span className="settings-card__index">02</span>
          </div>

          <div className="setting-toggle-row">
            <div>
              <strong>自动登录</strong>
              <p>使用本机加密保存的皮肤站会话，下次打开无需重复输入密码。</p>
            </div>
            <Toggle
              checked={Boolean(settings?.autoLogin)}
              label="自动登录"
              onChange={(value) => void setToggle('autoLogin', value)}
            />
          </div>
          <div className="setting-toggle-row">
            <div>
              <strong>关闭到托盘</strong>
              <p>点击关闭按钮时隐藏启动器；游戏运行期间仍可从托盘结束程序。</p>
            </div>
            <Toggle
              checked={Boolean(settings?.closeToTray)}
              label="关闭到托盘"
              onChange={(value) => void setToggle('closeToTray', value)}
            />
          </div>

          <div className="settings-divider" />

          <div className="account-summary">
            <span className="account-summary__icon">
              <ShieldCheck size={17} />
            </span>
            <div>
              <strong>外置登录已启用</strong>
              <p>本启动器不包含离线登录。账号注册、邮箱验证与密码重置均通过皮肤站完成。</p>
            </div>
          </div>

          <button
            className="secondary-button secondary-button--full"
            type="button"
            onClick={() => void openAccountCenter()}
          >
            <KeyRound size={14} />
            账户中心 / 邮箱验证
          </button>

          <button className="danger-ghost-button danger-ghost-button--full" type="button" onClick={() => void logout()}>
            <LogOut size={14} />
            退出当前账号
          </button>
        </motion.section>

        <motion.section
          className="settings-card glass-panel"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
        >
          <div className="card-heading">
            <div>
              <span className="card-heading__kicker">
                <Network size={13} />
                IDENTITY NETWORK
              </span>
              <h2>网络与认证</h2>
            </div>
            <span className="settings-card__index">03</span>
          </div>

          <div className="readonly-field">
            <span>认证中心 API（只读）</span>
            <strong title={settings?.backendUrl}>
              {settings?.backendUrl || '管理员尚未配置'}
            </strong>
          </div>

          <div className="readonly-field">
            <span>Yggdrasil 外置登录</span>
            <strong title={bootstrap?.auth.yggdrasilBaseUrl}>
              {bootstrap?.auth.yggdrasilBaseUrl || '管理员尚未配置'}
            </strong>
          </div>
          <div className="readonly-field">
            <span>皮肤站 / 注册地址</span>
            <strong title={bootstrap?.auth.skinSiteUrl}>
              {bootstrap?.auth.skinSiteUrl || '管理员尚未配置'}
            </strong>
          </div>
          <div className="readonly-field">
            <span>目标服务器</span>
            <strong>
              {bootstrap?.server.displayAddress || '管理员尚未配置'} ·{' '}
              {bootstrap?.server.loaderVersion || 'NeoForge'}
            </strong>
          </div>

          <div className="network-note">
            <Server size={14} />
            <span>认证中心由安装包内置只读配置锁定；服务器地址与登录策略均由后台下发，客户端修改不会绕过。</span>
          </div>
        </motion.section>

        <motion.section
          className="settings-card glass-panel"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.15 }}
        >
          <div className="card-heading">
            <div>
              <span className="card-heading__kicker">
                <Info size={13} />
                ABOUT
              </span>
              <h2>关于初芽</h2>
            </div>
            <span className="settings-card__index">04</span>
          </div>

          <div className="about-brand">
            <span className="about-brand__mark">
              <Sparkles size={18} />
            </span>
            <div>
              <strong>初芽启动器</strong>
              <span>CHUYA PRIME LAUNCHER</span>
            </div>
          </div>

          <div className="about-facts">
            <div>
              <span>客户端版本</span>
              <strong>v{appInfo?.version ?? '0.1.0'}</strong>
            </div>
            <div>
              <span>Electron</span>
              <strong>{appInfo?.electronVersion ?? '—'}</strong>
            </div>
            <div>
              <span>系统架构</span>
              <strong>
                {appInfo?.platform} / {appInfo?.arch}
              </strong>
            </div>
            <div>
              <span>运行模式</span>
              <strong>{appInfo?.packaged ? '安装版' : '开发版'}</strong>
            </div>
          </div>

          <p className="about-legal">
            初芽并非 Mojang 或 Microsoft 官方产品。Minecraft 商标归其权利人所有。
            authlib-injector 按 AGPL-3.0-or-later 授权分发。
          </p>
        </motion.section>
      </div>
    </div>
  )
}
