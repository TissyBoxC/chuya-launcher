import { useEffect, useRef, useState } from 'react'

interface SkinAvatarProps {
  src?: string
  name: string
  size?: number
  className?: string
}

export function SkinAvatar({ src, name, size = 44, className = '' }: SkinAvatarProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setFailed(false)
    if (!src || !canvasRef.current) {
      return
    }
    const canvas = canvasRef.current
    const context = canvas.getContext('2d')
    if (!context) {
      setFailed(true)
      return
    }
    const image = new Image()
    image.onload = () => {
      const dpr = window.devicePixelRatio || 1
      canvas.width = size * dpr
      canvas.height = size * dpr
      context.imageSmoothingEnabled = false
      context.clearRect(0, 0, canvas.width, canvas.height)
      context.drawImage(image, 8, 8, 8, 8, 0, 0, canvas.width, canvas.height)
      if (image.width >= 64 && image.height >= 64) {
        context.drawImage(image, 40, 8, 8, 8, 0, 0, canvas.width, canvas.height)
      }
    }
    image.onerror = () => setFailed(true)
    image.src = src
  }, [src, size])

  const initial = name.trim().slice(0, 1).toUpperCase() || '芽'

  return (
    <span
      className={`skin-avatar ${className}`}
      style={{
        width: size,
        height: size
      }}
      aria-label={`${name} 的头像`}
    >
      {src && !failed ? (
        <canvas ref={canvasRef} style={{ width: size, height: size }} />
      ) : (
        <span className="skin-avatar__fallback">{initial}</span>
      )}
    </span>
  )
}
