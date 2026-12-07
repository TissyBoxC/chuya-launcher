export function SproutMark({ size = 42 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      aria-hidden="true"
      className="sprout-mark"
    >
      <defs>
        <linearGradient id="sprout-a" x1="8" y1="42" x2="42" y2="7">
          <stop stopColor="#44B98A" />
          <stop offset="0.55" stopColor="#8AF0B8" />
          <stop offset="1" stopColor="#E6D19A" />
        </linearGradient>
        <radialGradient id="sprout-glow" cx="50%" cy="45%" r="55%">
          <stop stopColor="#79E5B0" stopOpacity="0.24" />
          <stop offset="1" stopColor="#79E5B0" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="24" cy="24" r="23" fill="url(#sprout-glow)" />
      <path
        d="M24 38.5V22.5"
        stroke="url(#sprout-a)"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M24 27.2C18.9 27.2 14.9 23.2 14.9 18.1C20.4 18.1 24 21.8 24 27.2Z"
        stroke="url(#sprout-a)"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <path
        d="M24 21.7C24 15.9 28.6 11.2 34.5 11.2C34.5 17.1 29.8 21.7 24 21.7Z"
        stroke="url(#sprout-a)"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <path
        d="M19.2 38.5H28.8"
        stroke="#E6D19A"
        strokeWidth="1.6"
        strokeLinecap="round"
        opacity="0.7"
      />
      <circle cx="34.5" cy="11.2" r="1.7" fill="#E6D19A" />
      <circle cx="14.9" cy="18.1" r="1.2" fill="#8AF0B8" opacity="0.85" />
    </svg>
  );
}

export function BrandLockup({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`brand-lockup${compact ? " brand-lockup--compact" : ""}`}>
      <SproutMark size={compact ? 32 : 40} />
      <div>
        <div className="brand-name">
          初芽<span>CHUYA</span>
        </div>
        {!compact && <div className="brand-sub">ROOT SYSTEM / 根系控制台</div>}
      </div>
    </div>
  );
}
