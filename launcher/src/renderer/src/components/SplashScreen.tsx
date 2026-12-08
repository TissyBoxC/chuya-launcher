import { motion } from 'framer-motion'
import { LogoMark } from './LogoMark'

interface SplashScreenProps {
  message: string
  appVersion: string
  progress?: number | null
}

export function SplashScreen({ message, appVersion, progress }: SplashScreenProps) {
  return (
    <motion.div
      className="splash"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, scale: 1.015 }}
      transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
    >
      <div className="splash__art" />
      <div className="splash__veil" />
      <div className="splash__grain" />
      <div className="splash__topline">
        <span>SPROUT PRIME</span>
        <span>SECURE LAUNCH ENVIRONMENT</span>
      </div>

      <div className="splash__center">
        <div className="splash__sigil">
          <motion.span
            className="splash__orbit splash__orbit--a"
            animate={{ rotate: 360 }}
            transition={{ duration: 18, repeat: Infinity, ease: 'linear' }}
          />
          <motion.span
            className="splash__orbit splash__orbit--b"
            animate={{ rotate: -360 }}
            transition={{ duration: 26, repeat: Infinity, ease: 'linear' }}
          />
          <motion.div
            className="splash__seed"
            initial={{ scaleY: 0.1, opacity: 0 }}
            animate={{ scaleY: 1, opacity: 1 }}
            transition={{ delay: 0.2, duration: 1.25, ease: [0.22, 1, 0.36, 1] }}
          >
            <span className="splash__stem" />
            <span className="splash__leaf splash__leaf--left" />
            <span className="splash__leaf splash__leaf--right" />
          </motion.div>
        </div>

        <motion.div
          className="splash__wordmark"
          initial={{ y: 18, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.45, duration: 0.8 }}
        >
          <span className="splash__cn">初芽</span>
          <span className="splash__en">S P R O U T</span>
        </motion.div>
        <motion.p
          className="splash__quote"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.8 }}
        >
          让旧世界的根，穿过钢铁重新生长
        </motion.p>
      </div>

      <div className="splash__footer">
        <div className="splash__loading">
          <span className="splash__loading-dot" />
          <span>{message}</span>
        </div>
        <div className="splash__progress" aria-hidden="true">
          <motion.span
            initial={{ scaleX: 0.04 }}
            animate={
              progress === null || progress === undefined
                ? { scaleX: [0.05, 0.7, 0.28, 0.88, 0.54] }
                : { scaleX: Math.max(0.04, progress) }
            }
            transition={
              progress === null || progress === undefined
                ? { duration: 3.6, repeat: Infinity, ease: 'easeInOut' }
                : { duration: 0.35 }
            }
          />
        </div>
        <div className="splash__meta">
          <span>v{appVersion}</span>
          <span className="splash__meta-mark">
            <LogoMark size={15} glow={false} />
            MULTI-VERSION · YGGDRASIL
          </span>
        </div>
      </div>
    </motion.div>
  )
}
