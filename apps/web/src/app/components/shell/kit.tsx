import type { ReactNode } from 'react';

/* ── Formatting ─────────────────────────────────────────────────────────── */

export function money(v: number | string | null | undefined, opts: { compact?: boolean; cents?: boolean } = {}) {
  if (v === null || v === undefined || v === '') return '—';
  const n = typeof v === 'string' ? Number(v) : v;
  if (!Number.isFinite(n)) return '—';
  if (opts.compact && Math.abs(n) >= 10_000) {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 }).format(n);
  }
  const cents = opts.cents ?? Math.abs(n) < 1000;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: cents ? 2 : 0,
    maximumFractionDigits: cents ? 2 : 0,
  }).format(n);
}

export function pct(v: number | null | undefined, digits = 0) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${(v * 100).toFixed(digits)}%`;
}

export function ago(iso: string | null | undefined) {
  if (!iso) return '—';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/* ── Layout ─────────────────────────────────────────────────────────────── */

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
  children,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="border-b border-line bg-surface">
      <div className="px-8 pt-5 pb-4 flex items-end justify-between gap-6">
        <div className="min-w-0">
          {eyebrow && <div className="eyebrow mb-2">{eyebrow}</div>}
          <h1 className="text-[22px] leading-[1.15] font-semibold text-ink tracking-[-0.022em]">{title}</h1>
          {subtitle && <p className="text-[13px] text-ink-3 mt-1.5 max-w-[720px] leading-relaxed">{subtitle}</p>}
        </div>
        {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
      </div>
      {children}
    </header>
  );
}

export function Panel({
  title,
  eyebrow,
  actions,
  children,
  className = '',
  bodyClassName = '',
}: {
  title?: ReactNode;
  eyebrow?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={`bg-surface border border-line rounded-lg shadow-xs ${className}`}>
      {(title || eyebrow || actions) && (
        <div className="flex items-center justify-between gap-3 px-4 h-11 border-b border-line">
          <div className="min-w-0 flex items-baseline gap-2.5">
            {eyebrow && <span className="eyebrow">{eyebrow}</span>}
            {title && <h2 className="text-[13px] font-semibold text-ink truncate tracking-normal">{title}</h2>}
          </div>
          {actions && <div className="flex items-center gap-1.5 shrink-0">{actions}</div>}
        </div>
      )}
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}

export function Stat({
  label,
  value,
  sub,
  tone = 'default',
}: {
  label: ReactNode;
  value: ReactNode;
  sub?: ReactNode;
  tone?: 'default' | 'brand' | 'positive' | 'warn' | 'negative';
}) {
  const color = {
    default: 'text-ink',
    brand: 'text-brand',
    positive: 'text-positive',
    warn: 'text-warn',
    negative: 'text-negative',
  }[tone];
  return (
    <div className="px-4 py-3.5 min-w-0">
      <div className="eyebrow">{label}</div>
      <div className={`mt-2 text-[24px] leading-none font-semibold tracking-[-0.02em] num ${color}`}>{value}</div>
      {sub && <div className="mt-1.5 text-[12px] text-ink-3 truncate">{sub}</div>}
    </div>
  );
}

export type Tone = 'neutral' | 'brand' | 'positive' | 'warn' | 'negative' | 'buy';

const PILL: Record<Tone, string> = {
  neutral: 'bg-fill text-ink-2 border-line',
  brand: 'bg-brand-soft text-brand-strong border-brand-line',
  positive: 'bg-positive-soft text-positive border-positive-line',
  warn: 'bg-warn-soft text-warn border-warn-line',
  negative: 'bg-negative-soft text-negative border-negative-line',
  buy: 'bg-buy-soft text-buy border-buy/25',
};

export function Pill({ tone = 'neutral', children, dot }: { tone?: Tone; children: ReactNode; dot?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1.5 h-5 px-1.5 rounded border text-[11px] font-medium whitespace-nowrap ${PILL[tone]}`}>
      {dot && <span className="size-1.5 rounded-full bg-current opacity-80" />}
      {children}
    </span>
  );
}

export function Btn({
  children,
  variant = 'secondary',
  size = 'md',
  className = '',
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'brand';
  size?: 'sm' | 'md';
}) {
  const v = {
    primary: 'bg-ink text-white hover:bg-ink-hover border border-ink',
    brand: 'bg-brand text-white hover:bg-brand-strong border border-brand',
    secondary: 'bg-surface text-ink border border-line hover:border-line-strong hover:bg-canvas shadow-xs',
    ghost: 'text-ink-2 hover:bg-fill border border-transparent',
  }[variant];
  const s = size === 'sm' ? 'h-7 px-2.5 text-[12px] gap-1.5' : 'h-8 px-3 text-[13px] gap-2';
  return (
    <button
      {...rest}
      className={`inline-flex items-center justify-center rounded-md font-medium transition-colors disabled:opacity-40 disabled:pointer-events-none ${v} ${s} ${className}`}
    >
      {children}
    </button>
  );
}

export function Empty({ icon, title, body, action }: { icon?: ReactNode; title: ReactNode; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center text-center px-6 py-12">
      {icon && <div className="size-9 rounded-md bg-fill border border-line flex items-center justify-center text-ink-3 mb-3">{icon}</div>}
      <div className="text-[13px] font-medium text-ink">{title}</div>
      {body && <div className="text-[12.5px] text-ink-3 mt-1 max-w-sm leading-relaxed">{body}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/**
 * Low / likely / high on one axis, with an optional marker (a real quote or
 * entered price). The bar is the product's core visual: "what should this cost,
 * and where did the quote land".
 */
export function RangeBar({
  low,
  likely,
  high,
  marker,
  width = 160,
}: {
  low: number;
  likely: number;
  high: number;
  marker?: number | null;
  width?: number;
}) {
  const lo = Math.min(low, marker ?? low);
  const hi = Math.max(high, marker ?? high);
  const pad = (hi - lo) * 0.12 || Math.max(hi, 1) * 0.1;
  const min = lo - pad;
  const max = hi + pad;
  const x = (v: number) => ((v - min) / (max - min)) * 100;
  const inRange = marker == null || (marker >= low && marker <= high);
  return (
    <div className="relative h-4" style={{ width }} aria-hidden="true">
      <div className="absolute top-1/2 -translate-y-1/2 h-px w-full bg-line" />
      <div
        className="absolute top-1/2 -translate-y-1/2 h-1.5 rounded-full bg-brand/20"
        style={{ left: `${x(low)}%`, width: `${Math.max(x(high) - x(low), 1.5)}%` }}
      />
      <div className="absolute top-1/2 -translate-y-1/2 w-[2px] h-3 bg-brand rounded" style={{ left: `calc(${x(likely)}% - 1px)` }} />
      {marker != null && (
        <div
          className={`absolute top-1/2 -translate-y-1/2 size-2.5 rotate-45 border-2 border-surface ${inRange ? 'bg-positive' : 'bg-negative'}`}
          style={{ left: `calc(${x(marker)}% - 5px)` }}
        />
      )}
    </div>
  );
}
