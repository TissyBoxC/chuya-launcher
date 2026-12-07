import { useEffect, useState, type ReactNode } from "react";
import { ArrowUpRight, LoaderCircle, Sprout } from "lucide-react";

export function PageHeader({
  eyebrow,
  title,
  description,
  actions
}: {
  eyebrow: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="page-header">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="page-header__actions">{actions}</div>}
    </header>
  );
}

export function Panel({
  title,
  eyebrow,
  action,
  children,
  className = ""
}: {
  title?: string;
  eyebrow?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`panel ${className}`}>
      {(title || action) && (
        <div className="panel__head">
          <div>
            {eyebrow && <div className="eyebrow">{eyebrow}</div>}
            {title && <h2>{title}</h2>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function Avatar({
  src,
  name,
  size = 38
}: {
  src?: string;
  name: string;
  size?: number;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);

  if (!src || failed) {
    return (
      <span
        className="avatar avatar--fallback"
        style={{ width: size, height: size, fontSize: Math.max(11, size * 0.34) }}
        aria-hidden="true"
      >
        {name.slice(0, 1).toUpperCase()}
      </span>
    );
  }
  return (
    <img
      className="avatar"
      src={src}
      alt={`${name} 的头像`}
      width={size}
      height={size}
      style={{ width: size, height: size }}
      onError={() => setFailed(true)}
      loading="lazy"
    />
  );
}

export function StatusDot({
  online,
  label
}: {
  online: boolean;
  label?: string;
}) {
  return (
    <span className={`status-dot ${online ? "is-online" : "is-offline"}`}>
      <span className="status-dot__pulse" />
      {label ?? (online ? "运行中" : "离线")}
    </span>
  );
}

export function LoadingBlock({ label = "正在读取根系数据" }: { label?: string }) {
  return (
    <div className="loading-block">
      <div className="loading-orbit">
        <Sprout size={24} />
        <span />
      </div>
      <p>{label}</p>
    </div>
  );
}

export function InlineLoader({ label = "处理中" }: { label?: string }) {
  return (
    <span className="inline-loader">
      <LoaderCircle size={15} className="spin" />
      {label}
    </span>
  );
}

export function SectionLink({
  children,
  onClick
}: {
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <button type="button" className="section-link" onClick={onClick}>
      {children}
      <ArrowUpRight size={14} />
    </button>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  description
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  description?: string;
}) {
  return (
    <label className="toggle-row">
      <div>
        <span className="toggle-row__label">{label}</span>
        {description && <span className="toggle-row__desc">{description}</span>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        className={`switch ${checked ? "is-on" : ""}`}
        onClick={() => onChange(!checked)}
      >
        <span />
      </button>
    </label>
  );
}
