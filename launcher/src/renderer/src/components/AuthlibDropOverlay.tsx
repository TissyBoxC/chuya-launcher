import { AnimatePresence, motion } from 'framer-motion'
import { Download, ShieldCheck } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useAppStore } from '../state/appStore'

function hasAuthlibPayload(event: DragEvent): boolean {
  const types = Array.from(event.dataTransfer?.types ?? []).map((type) => type.toLowerCase())
  return types.includes('text/plain') || types.includes('text/uri-list')
}

function readDragPayload(event: DragEvent): string {
  const plain = event.dataTransfer?.getData('text/plain') ?? ''
  if (plain.trim()) return plain
  const uriList = event.dataTransfer?.getData('text/uri-list') ?? ''
  const firstUri = uriList
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line && !line.startsWith('#'))
  return firstUri ?? ''
}

export function AuthlibDropOverlay() {
  const importYggdrasil = useAppStore((state) => state.importYggdrasil)
  const externalLoginBusy = useAppStore((state) => state.externalLoginBusy)
  const externalLoginStage = useAppStore((state) => state.externalLoginStage)
  const [active, setActive] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const depth = useRef(0)
  const submittingRef = useRef(false)

  const busy = submitting || externalLoginBusy
  const visible = active || submitting

  useEffect(() => {
    const isAuthBusy = (): boolean =>
      submittingRef.current || useAppStore.getState().externalLoginBusy

    const onDragEnter = (event: DragEvent): void => {
      if (!hasAuthlibPayload(event)) return
      event.preventDefault()
      depth.current += 1
      setActive(true)
    }

    const onDragOver = (event: DragEvent): void => {
      if (!hasAuthlibPayload(event)) return
      event.preventDefault()
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = 'copy'
      }
    }

    const onDragLeave = (event: DragEvent): void => {
      if (!hasAuthlibPayload(event)) return
      depth.current = Math.max(0, depth.current - 1)
      if (depth.current === 0 && !isAuthBusy()) {
        setActive(false)
      }
    }

    const onDrop = async (event: DragEvent): Promise<void> => {
      if (!hasAuthlibPayload(event)) return
      event.preventDefault()
      depth.current = 0
      const payload = readDragPayload(event)
      if (!payload.trim()) {
        setActive(false)
        return
      }
      submittingRef.current = true
      setSubmitting(true)
      setActive(true)
      try {
        await importYggdrasil(payload)
      } finally {
        submittingRef.current = false
        setSubmitting(false)
        setActive(false)
      }
    }

    const onDragEnd = (): void => {
      if (!isAuthBusy()) {
        depth.current = 0
        setActive(false)
      }
    }

    window.addEventListener('dragenter', onDragEnter)
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('dragleave', onDragLeave)
    window.addEventListener('drop', onDrop)
    window.addEventListener('dragend', onDragEnd)
    return () => {
      window.removeEventListener('dragenter', onDragEnter)
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('dragleave', onDragLeave)
      window.removeEventListener('drop', onDrop)
      window.removeEventListener('dragend', onDragEnd)
    }
  }, [importYggdrasil])

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          className="authlib-drop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          aria-live="polite"
        >
          <div className="authlib-drop__frame">
            <div className="authlib-drop__panel glass-panel">
              <span className={`authlib-drop__icon ${busy ? 'is-busy' : ''}`}>
                {busy ? <span className="spinner" /> : <Download size={26} />}
              </span>
              <span className="authlib-drop__kicker">YGGDRASIL CONNECT · AUTO LOGIN</span>
              <h2>
                {busy
                  ? '正在自动完成初芽外置登录'
                  : '松手后自动登录初芽皮肤站账号'}
              </h2>
              {busy && (
                <span className="authlib-drop__stage" aria-live="polite">
                  {externalLoginStage ?? '正在自动完成皮肤站登录…'}
                </span>
              )}
              <p>
                {busy
                  ? '登录完成后会自动读取你的游戏角色并进入主页；没有游戏角色时，启动器会拦截启动并引导你先创建。'
                  : '拖入后直接使用初芽皮肤站会话自动登录，无需再次输入密码。浏览器仅用于安全确认，完成后自动返回。只接受管理员配置的皮肤站“外置登录”按钮。'}
              </p>
              <span className="authlib-drop__hint">
                <ShieldCheck size={13} />
                {busy
                  ? '浏览器会自动返回 · 无需手动点击授权'
                  : 'HTTPS · 自动登录 · 不向拖入地址发送密码'}
              </span>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
