import { AnimatePresence, motion } from 'framer-motion'
import {
  Check,
  ChevronRight,
  CircleAlert,
  LoaderCircle,
  LockKeyhole,
  Radio,
  ShieldCheck,
  Sprout
} from 'lucide-react'
import { useAppStore } from '../state/appStore'

const STEPS = [
  {
    phase: 'authenticating',
    label: '校验初芽通行证',
    detail: '刷新 Yggdrasil 会话'
  },
  {
    phase: 'preparing',
    label: '整理世界档案',
    detail: '检查 Java、运行库与资源'
  },
  {
    phase: 'starting',
    label: '唤醒世界进程',
    detail: '构建 NeoForge 启动参数'
  },
  {
    phase: 'running',
    label: '连接初芽服务器',
    detail: '正在进入世界'
  }
]

function phaseIndex(phase: string): number {
  const index = STEPS.findIndex((step) => step.phase === phase)
  return index < 0 ? 0 : index
}

export function LaunchOverlay() {
  const launching = useAppStore((state) => state.launching)
  const dismissLaunchError = useAppStore((state) => state.dismissLaunchError)
  const error = useAppStore((state) => state.launchError)
  const isError = launching?.phase === 'error' || Boolean(error)
  const activeIndex = phaseIndex(launching?.phase ?? 'checking')

  return (
    <AnimatePresence>
      {launching && (
        <motion.div
          className="launch-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.4 }}
        >
          <div className="launch-overlay__art" />
          <div className="launch-overlay__veil" />
          <div className="launch-overlay__grid" />

          <div className="launch-overlay__top">
            <span>
              <Radio size={11} />
              PRIME CONNECTION
            </span>
            <span>CHUYA LAUNCHER / SECURE CHANNEL</span>
          </div>

          <div className="launch-overlay__content">
            <div className={`launch-sigil ${isError ? 'is-error' : ''}`}>
              <motion.span
                className="launch-sigil__ring launch-sigil__ring--outer"
                animate={{ rotate: 360 }}
                transition={{ duration: 22, repeat: Infinity, ease: 'linear' }}
              />
              <motion.span
                className="launch-sigil__ring launch-sigil__ring--inner"
                animate={{ rotate: -360 }}
                transition={{ duration: 14, repeat: Infinity, ease: 'linear' }}
              />
              <span className="launch-sigil__core">
                {isError ? (
                  <CircleAlert size={34} />
                ) : launching.phase === 'running' ? (
                  <ShieldCheck size={34} />
                ) : (
                  <Sprout size={34} />
                )}
              </span>
              <span className="launch-sigil__halo" />
            </div>

            <div className="launch-overlay__heading">
              <span className="launch-overlay__kicker">
                {isError ? 'CONNECTION INTERRUPTED' : 'WORLD GATE / ONLINE'}
              </span>
              <h2>{launching.message}</h2>
              <p>
                {isError
                  ? error || launching.detail
                  : launching.detail || '根系正在为你打开通往初芽世界的入口。'}
              </p>
            </div>

            {!isError && (
              <>
                <div className="launch-steps">
                  {STEPS.map((step, index) => {
                    const done = index < activeIndex
                    const active = index === activeIndex
                    return (
                      <div
                        key={step.phase}
                        className={`launch-step ${done ? 'is-done' : ''} ${active ? 'is-active' : ''}`}
                      >
                        <span className="launch-step__marker">
                          {done ? (
                            <Check size={12} />
                          ) : active ? (
                            <LoaderCircle size={12} className="spin" />
                          ) : (
                            <span>{(index + 1).toString().padStart(2, '0')}</span>
                          )}
                        </span>
                        <span>
                          <strong>{step.label}</strong>
                          <em>{step.detail}</em>
                        </span>
                        {active && <ChevronRight size={14} />}
                      </div>
                    )
                  })}
                </div>

                <div className="launch-progress">
                  <div className="launch-progress__bar">
                    <motion.span
                      initial={{ scaleX: 0.04 }}
                      animate={{
                        scaleX:
                          launching.progress ??
                          Math.min(0.92, 0.12 + activeIndex * 0.22)
                      }}
                      transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
                    />
                  </div>
                  <div className="launch-progress__meta">
                    <span>
                      <LockKeyhole size={11} />
                      ACCESS TOKEN ENCRYPTED
                    </span>
                    <span>
                      {Math.round(
                        (launching.progress ??
                          Math.min(0.92, 0.12 + activeIndex * 0.22)) * 100
                      )}
                      %
                    </span>
                  </div>
                </div>

                <p className="launch-overlay__footnote">
                  世界正在加载。启动器将在游戏窗口出现后自动隐藏，此过程无法取消。
                </p>
              </>
            )}

            {isError && (
              <div className="launch-error-actions">
                <div className="launch-error-note">
                  <CircleAlert size={14} />
                  <span>请根据提示修复问题，然后重新启动游戏。</span>
                </div>
                <button
                  className="primary-button primary-button--small"
                  type="button"
                  onClick={dismissLaunchError}
                >
                  返回启动器
                </button>
              </div>
            )}
          </div>

          <div className="launch-overlay__footer">
            <span>初芽 · 根系网络</span>
            <span>YGGDRASIL / NEOFORGE 21.1.268 / 1.21.1</span>
            <span>PLEASE KEEP THIS WINDOW OPEN</span>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
