import { AnimatePresence, motion } from 'framer-motion'
import { CircleCheck, CircleAlert, Info, X } from 'lucide-react'
import { useAppStore } from '../state/appStore'

const ICONS = {
  success: CircleCheck,
  error: CircleAlert,
  info: Info
}

export function Toaster() {
  const toasts = useAppStore((state) => state.toasts)
  const dismissToast = useAppStore((state) => state.dismissToast)

  return (
    <div className="toaster" aria-live="polite">
      <AnimatePresence initial={false}>
        {toasts.map((toast) => {
          const Icon = ICONS[toast.tone]
          return (
            <motion.div
              key={toast.id}
              className={`toast toast--${toast.tone}`}
              initial={{ opacity: 0, x: 24, scale: 0.98 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 18, scale: 0.98 }}
              transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            >
              <span className="toast__icon">
                <Icon size={17} strokeWidth={1.8} />
              </span>
              <span className="toast__copy">
                <strong>{toast.title}</strong>
                {toast.message && <span>{toast.message}</span>}
              </span>
              <button
                type="button"
                className="icon-button toast__close"
                aria-label="关闭提示"
                onClick={() => dismissToast(toast.id)}
              >
                <X size={14} />
              </button>
            </motion.div>
          )
        })}
      </AnimatePresence>
    </div>
  )
}
