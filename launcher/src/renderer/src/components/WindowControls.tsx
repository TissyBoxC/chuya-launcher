import { Minus, Square, Copy, X } from 'lucide-react'

export function WindowControls() {
  const control = (action: 'minimize' | 'toggle-maximize' | 'close') => {
    void window.chuya.window.control(action)
  }

  return (
    <div className="window-controls no-drag" aria-label="窗口控制">
      <button
        className="window-control"
        type="button"
        aria-label="最小化"
        onClick={() => control('minimize')}
      >
        <Minus size={14} strokeWidth={1.7} />
      </button>
      <button
        className="window-control"
        type="button"
        aria-label="最大化或还原"
        onClick={() => control('toggle-maximize')}
      >
        <Square size={11} strokeWidth={1.5} />
      </button>
      <button
        className="window-control window-control--close"
        type="button"
        aria-label="关闭"
        onClick={() => control('close')}
      >
        <X size={15} strokeWidth={1.7} />
      </button>
    </div>
  )
}
