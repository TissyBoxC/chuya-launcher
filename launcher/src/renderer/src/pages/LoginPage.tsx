import { AnimatePresence, motion } from 'framer-motion'
import {
  ArrowRight,
  ChevronRight,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  MailPlus,
  RefreshCw,
  ShieldCheck,
  TriangleAlert,
  UserRound,
  UserRoundCheck,
  X
} from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { useAppStore } from '../state/appStore'
import { LogoMark } from '../components/LogoMark'
import { ServerStatusPill } from '../components/ServerStatusPill'
import { WindowControls } from '../components/WindowControls'
import { getLoginSurface } from '../../../shared/login-surface'

export function LoginPage() {
  const bootstrap = useAppStore((state) => state.bootstrap)
  const settings = useAppStore((state) => state.settings)
  const serverStatus = useAppStore((state) => state.serverStatus)
  const loginBusy = useAppStore((state) => state.loginBusy)
  const externalLoginBusy = useAppStore((state) => state.externalLoginBusy)
  const externalLoginStage = useAppStore((state) => state.externalLoginStage)
  const loginError = useAppStore((state) => state.loginError)
  const profileGate = useAppStore((state) => state.profileGate)
  const profileChoices = useAppStore((state) => state.profileChoices)
  const authNotice = useAppStore((state) => state.authNotice)
  const appVersion = useAppStore((state) => state.appInfo?.version ?? '0.1.0')
  const login = useAppStore((state) => state.login)
  const retryExternalLogin = useAppStore((state) => state.retryExternalLogin)
  const openProfileManager = useAppStore((state) => state.openProfileManager)
  const clearProfileGate = useAppStore((state) => state.clearProfileGate)
  const clearProfileChoices = useAppStore((state) => state.clearProfileChoices)
  const openRegistration = useAppStore((state) => state.openRegistration)
  const openPasswordReset = useAppStore((state) => state.openPasswordReset)
  const clearAuthNotice = useAppStore((state) => state.clearAuthNotice)

  const [username, setUsername] = useState(() => localStorage.getItem('chuya.lastAccount') ?? '')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(true)
  const [showPassword, setShowPassword] = useState(false)
  const [retryingProfile, setRetryingProfile] = useState(false)

  useEffect(() => {
    const focusTimer = window.setTimeout(() => {
      if (!username) {
        document.getElementById('login-username')?.focus()
      } else {
        document.getElementById('login-password')?.focus()
      }
    }, 500)
    return () => window.clearTimeout(focusTimer)
  }, [username])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (loginBusy || externalLoginBusy) return
    localStorage.setItem('chuya.lastAccount', username.trim())
    await login(username, password, remember)
  }

  const retryProfileGate = async () => {
    if (!profileGate || retryingProfile) return
    setRetryingProfile(true)
    try {
      if (profileGate.source === 'password') {
        await login(username, password, remember)
      } else {
        await retryExternalLogin()
      }
    } finally {
      setRetryingProfile(false)
    }
  }

  const profileGateBusy = retryingProfile || loginBusy || externalLoginBusy

  const serverName = bootstrap?.brand.serverName ?? '初芽'
  const englishName = bootstrap?.brand.englishName ?? 'SPROUT'
  const tagline =
    bootstrap?.brand.tagline ?? '让旧世界的根，穿过钢铁重新生长。'
  const loginSurface = getLoginSurface(bootstrap, settings?.backendUrl)
  const backendDisplay = loginSurface.backendLabel
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '')

  return (
    <motion.div
      className="login-page"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.45 }}
    >
      <div className="login-page__art">
        <img src="/login-gate.png" alt="" draggable={false} />
        <div className="login-page__art-veil" />
        <div className="login-page__contours" />
      </div>

      <div className="login-window-bar">
        <div className="brand-lockup brand-lockup--login">
          <LogoMark size={28} />
          <span>
            <strong>{serverName}</strong>
            <em>{englishName}</em>
          </span>
        </div>
        <WindowControls />
      </div>

      <section className="login-visual">
        <div className="login-visual__index">
          <span>01</span>
          <i />
          <span>SEASON OF ROOTS</span>
        </div>

        <div className="login-visual__title">
          <motion.p
            className="eyebrow"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.25 }}
          >
            A WORLD REBORN THROUGH MACHINE AND ROOT
          </motion.p>
          <motion.h1
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.32, duration: 0.75, ease: [0.22, 1, 0.36, 1] }}
          >
            {serverName}
            <span>{englishName} · HORIZON</span>
          </motion.h1>
          <motion.p
            className="login-visual__tagline"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.58 }}
          >
            {tagline}
          </motion.p>
        </div>

        <div className="login-visual__footer">
          <div className="login-visual__telemetry">
            <span className="telemetry-label">PRIME NODE</span>
            <strong>{loginSurface.serverAddress}</strong>
            <span className="telemetry-sub">{loginSurface.telemetrySub}</span>
          </div>
          <div className="login-visual__status">
            {loginSurface.showStatus && <ServerStatusPill status={serverStatus} />}
            <span className="login-visual__season">{bootstrap?.brand.season ?? 'SEASON 01'}</span>
          </div>
        </div>
        <span className="login-visual__spore login-visual__spore--a" />
        <span className="login-visual__spore login-visual__spore--b" />
        <span className="login-visual__spore login-visual__spore--c" />
      </section>

      <section className="login-panel">
        <motion.div
          className="login-card glass-panel"
          initial={{ opacity: 0, y: 22, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ delay: 0.18, duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
        >
          <div className="login-card__heading">
            <span className="login-card__kicker">
              <ShieldCheck size={14} />
              YGGDRASIL IDENTITY
            </span>
            <h2>归巢</h2>
            <p>使用初芽皮肤站通行证，继续你的世界。</p>
          </div>

          <AnimatePresence>
            {authNotice && (
              <motion.div
                className="inline-notice inline-notice--amber"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
              >
                <span>{authNotice}</span>
                <button type="button" onClick={clearAuthNotice} aria-label="关闭">
                  <X size={13} />
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence>
            {externalLoginBusy && (
              <motion.div
                className="external-login-status"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                aria-live="polite"
              >
                <span className="spinner" />
                <span>{externalLoginStage ?? '正在自动完成皮肤站登录…'}</span>
              </motion.div>
            )}
          </AnimatePresence>

          <form onSubmit={submit} className="login-form" aria-busy={externalLoginBusy}>
            <label className="field">
              <span className="field__label">皮肤站账号</span>
              <span className="field__control">
                <UserRound size={16} className="field__icon" />
                <input
                  id="login-username"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  placeholder="输入邮箱或用户名"
                  autoComplete="username"
                  spellCheck={false}
                  required
                  disabled={externalLoginBusy}
                />
              </span>
            </label>

            <label className="field">
              <span className="field__label">通行密钥</span>
              <span className="field__control">
                <KeyRound size={16} className="field__icon" />
                <input
                  id="login-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="输入皮肤站密码"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  disabled={externalLoginBusy}
                />
                <button
                  type="button"
                  className="field__action"
                  onClick={() => setShowPassword((current) => !current)}
                  aria-label={showPassword ? '隐藏密码' : '显示密码'}
                  disabled={externalLoginBusy}
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </span>
            </label>

            <div className="login-form__options">
              <label className="check-control">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(event) => setRemember(event.target.checked)}
                  disabled={externalLoginBusy}
                />
                <span className="check-control__box" />
                <span>保持登录状态</span>
              </label>
              <button
                type="button"
                className="text-button"
                onClick={() => void openPasswordReset()}
                disabled={externalLoginBusy}
              >
                忘记密码
              </button>
            </div>

            {loginError && (
              <motion.div
                className="form-error"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
              >
                {loginError}
              </motion.div>
            )}

            <button
              className="primary-button login-submit"
              type="submit"
              disabled={loginBusy || externalLoginBusy}
            >
              <span className="primary-button__sheen" />
              {loginBusy ? (
                <>
                  <span className="spinner" />
                  正在连接根系
                </>
              ) : externalLoginBusy ? (
                <>
                  <span className="spinner" />
                  正在自动完成登录
                </>
              ) : (
                <>
                  进入初芽
                  <ArrowRight size={17} />
                </>
              )}
            </button>
          </form>

          <div className="login-divider">
            <span />
            <em>身份档案</em>
            <span />
          </div>

          <button className="enroll-button" type="button" onClick={() => void openRegistration()}>
            <span className="enroll-button__icon">
              <MailPlus size={17} />
            </span>
            <span>
              <strong>注册初芽通行证</strong>
              <em>打开初芽皮肤站完成注册与邮箱验证</em>
            </span>
            <ChevronRight size={17} />
          </button>

          <p className="login-card__security">
            <ShieldCheck size={13} />
            仅支持皮肤站外置登录，不提供离线模式。密码不会被启动器保存。
          </p>
          {settings?.externalLoginSourceUrl && (
            <p className="login-card__import">
              <ShieldCheck size={13} />
              外置登录已启用 · 拖拽绑定来源：{settings.externalLoginSourceUrl}
            </p>
          )}
          <p className="login-card__drag-hint">
            拖入“外置登录”按钮即自动登录皮肤站账号，无需再次输入密码；未创建游戏角色不能启动游戏。
          </p>
        </motion.div>

        <div className="login-panel__footer">
          <span className="quiet-button" title={loginSurface.backendLabel}>
            <ShieldCheck size={13} />
            认证中心已锁定
            <span>{backendDisplay}</span>
          </span>
          <span className="login-panel__version">CHUYA LAUNCHER · v{appVersion}</span>
        </div>
      </section>

      <AnimatePresence>
        {profileChoices && (
          <div className="modal-layer" role="dialog" aria-modal="true" aria-label="选择游戏角色">
            <motion.div
              className="connection-modal profile-choice-modal glass-panel"
              initial={{ opacity: 0, y: 16, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.985 }}
              transition={{ duration: 0.22 }}
            >
              <div className="connection-modal__heading">
                <span className="connection-modal__icon">
                  <UserRoundCheck size={18} />
                </span>
                <div>
                  <h3>选择进入世界的角色</h3>
                  <p>
                    这个皮肤站账号拥有多个游戏角色。初芽不会替你猜测，请选择本次登录使用的角色
                    UUID。
                  </p>
                </div>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="关闭角色选择"
                  onClick={clearProfileChoices}
                >
                  <X size={15} />
                </button>
              </div>
              <div className="profile-choice-list">
                {profileChoices.map((profile) => (
                  <button
                    key={profile.id}
                    type="button"
                    className="profile-choice-item"
                    disabled={loginBusy || externalLoginBusy}
                    onClick={() => void login(username, password, remember, profile.id)}
                  >
                    <span className="profile-choice-item__avatar">
                      <UserRound size={17} />
                    </span>
                    <span className="profile-choice-item__identity">
                      <strong>{profile.name}</strong>
                      <em>{profile.id}</em>
                    </span>
                    <ChevronRight size={16} />
                  </button>
                ))}
              </div>
              <p className="profile-choice-note">
                选择后，启动器会用该角色 UUID 注入外置登录；集成守护模组的版本会自动进入初芽服务器。
              </p>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {profileGate && (
          <div
            className="modal-layer"
            role="dialog"
            aria-modal="true"
            aria-label="需要先创建游戏角色"
          >
            <motion.div
              className="connection-modal profile-choice-modal profile-gate glass-panel"
              initial={{ opacity: 0, y: 16, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.985 }}
              transition={{ duration: 0.22 }}
            >
              <div className="connection-modal__heading">
                <span className="connection-modal__icon profile-gate__icon">
                  <TriangleAlert size={18} />
                </span>
                <div>
                  <h3>需要先创建游戏角色</h3>
                  <p>
                    初芽只允许皮肤站角色进入服务器；当前账号没有可用的游戏角色，未创建角色前不能启动游戏。
                  </p>
                </div>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="关闭角色引导"
                  onClick={clearProfileGate}
                  disabled={profileGateBusy}
                >
                  <X size={15} />
                </button>
              </div>

              <div className="profile-gate__notice">
                <ShieldCheck size={15} />
                <span>
                  {profileGate.message ||
                    '请先在初芽皮肤站创建游戏角色，再回到启动器重新检测。'}
                </span>
              </div>

              <div className="profile-choice-list">
                <button
                  type="button"
                  className="profile-choice-item"
                  onClick={() => void openProfileManager()}
                  disabled={profileGateBusy}
                >
                  <span className="profile-choice-item__avatar">
                    <ExternalLink size={17} />
                  </span>
                  <span className="profile-choice-item__identity">
                    <strong>创建游戏角色</strong>
                    <em>打开初芽皮肤站角色管理；创建后回到这里重新检测</em>
                  </span>
                  <ChevronRight size={16} />
                </button>
              </div>

              <div className="profile-gate__actions">
                <button
                  className="primary-button profile-gate__retry"
                  type="button"
                  onClick={() => void retryProfileGate()}
                  disabled={profileGateBusy}
                >
                  {profileGateBusy ? <span className="spinner" /> : <RefreshCw size={15} />}
                  {profileGateBusy ? '正在重新检测' : '我已创建，重新检测'}
                </button>
                <button
                  className="secondary-button secondary-button--ghost"
                  type="button"
                  onClick={clearProfileGate}
                  disabled={profileGateBusy}
                >
                  稍后再说
                </button>
              </div>

              <p className="profile-choice-note">
                没有游戏角色时启动按钮会保持禁用。创建角色后点击“重新检测”，仍无角色则会继续停在这里。
              </p>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </motion.div>
  )
}
