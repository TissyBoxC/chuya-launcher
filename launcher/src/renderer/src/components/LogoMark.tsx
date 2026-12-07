interface LogoMarkProps {
  size?: number
  className?: string
  glow?: boolean
}

export function LogoMark({ size = 32, className = '', glow = true }: LogoMarkProps) {
  return (
    <svg
      className={`logo-mark ${glow ? 'logo-mark--glow' : ''} ${className}`}
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="24" cy="24" r="21.5" stroke="currentColor" strokeOpacity=".16" />
      <circle cx="24" cy="24" r="16.5" stroke="currentColor" strokeOpacity=".08" />
      <path
        d="M23.9 35.3V22.1"
        stroke="url(#sprout-stem)"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M23.8 25.1c-5.8.2-9.1-2.6-10.1-8.5 5.6-.4 9.2 2.6 10.1 8.5Z"
        fill="url(#sprout-leaf-a)"
      />
      <path
        d="M24 20.6c.8-6 4.2-9.1 10-9.4.2 5.9-3.2 9.4-10 9.4Z"
        fill="url(#sprout-leaf-b)"
      />
      <path
        d="M17.4 39h13.2"
        stroke="currentColor"
        strokeOpacity=".22"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
      <circle cx="24" cy="17.8" r="1.4" fill="#e8d29b" />
      <defs>
        <linearGradient id="sprout-stem" x1="24" y1="22" x2="24" y2="36">
          <stop stopColor="#d7c28b" />
          <stop offset="1" stopColor="#69dca3" />
        </linearGradient>
        <linearGradient id="sprout-leaf-a" x1="14" y1="17" x2="24" y2="25">
          <stop stopColor="#50c98e" />
          <stop offset="1" stopColor="#9bf0c5" />
        </linearGradient>
        <linearGradient id="sprout-leaf-b" x1="33" y1="11" x2="24" y2="21">
          <stop stopColor="#e3cb94" />
          <stop offset="1" stopColor="#78e2ad" />
        </linearGradient>
      </defs>
    </svg>
  )
}
