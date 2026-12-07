import { AnimatePresence, motion } from 'framer-motion'
import { useEffect } from 'react'
import { AuthlibDropOverlay } from './components/AuthlibDropOverlay'
import { MainShell } from './components/MainShell'
import { SplashScreen } from './components/SplashScreen'
import { Toaster } from './components/Toaster'
import { LoginPage } from './pages/LoginPage'
import { useAppStore } from './state/appStore'

export function App() {
  const phase = useAppStore((state) => state.phase)
  const initialize = useAppStore((state) => state.initialize)
  const bootMessage = useAppStore((state) => state.bootMessage)
  const appVersion = useAppStore((state) => state.appInfo?.version ?? '0.1.0')
  const bootstrapProgress = useAppStore((state) => state.bootstrapProgress)

  useEffect(() => {
    void initialize()
  }, [initialize])

  return (
    <div className="root-stage">
      <AnimatePresence mode="wait">
        {phase === 'booting' && (
          <SplashScreen
            key="splash"
            message={bootMessage}
            appVersion={appVersion}
            progress={bootstrapProgress?.progress ?? null}
          />
        )}
        {phase === 'login' && (
          <motion.div
            key="login"
            className="screen-layer"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.4 }}
          >
            <LoginPage />
          </motion.div>
        )}
        {phase === 'main' && (
          <motion.div
            key="main"
            className="screen-layer"
            initial={{ opacity: 0, scale: 0.995 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
          >
            <MainShell />
          </motion.div>
        )}
      </AnimatePresence>
      <AuthlibDropOverlay />
      <Toaster />
      <div className="global-grain" aria-hidden="true" />
    </div>
  )
}
