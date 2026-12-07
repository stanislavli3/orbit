import type { ReactNode } from 'react';

interface PageTitleProps {
  title: string;
  subtitle?: ReactNode;
  icon?: ReactNode;
  actions?: ReactNode;
  /** @deprecated kept for call-site compatibility; the hand-drawn underline is gone. */
  underlineColor?: string;
}

export function PageTitle({ title, subtitle, icon, actions }: PageTitleProps) {
  return (
    <div className="flex items-end justify-between gap-6 mb-6">
      <div className="flex items-start gap-3 min-w-0">
        {icon && (
          <div className="size-8 rounded-md bg-fill border border-line flex items-center justify-center text-ink-2 shrink-0 [&_svg]:size-4">
            {icon}
          </div>
        )}
        <div className="min-w-0">
          <h1 className="text-[22px] leading-[1.15] font-semibold text-ink tracking-[-0.022em]">{title}</h1>
          {subtitle && <p className="mt-1.5 text-[13px] text-ink-3 max-w-[680px] leading-relaxed">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}
