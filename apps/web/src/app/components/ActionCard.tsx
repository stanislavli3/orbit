import { LucideIcon, ChevronRight } from 'lucide-react';

interface ActionCardProps {
  icon: LucideIcon;
  title: string;
  description: string;
  onClick?: () => void;
  disabled?: boolean;
}

export function ActionCard({ icon: Icon, title, description, onClick, disabled }: ActionCardProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="group flex items-center gap-3 p-4 bg-surface border border-line rounded-lg shadow-xs hover:border-line-strong hover:bg-canvas transition-colors text-left w-full disabled:opacity-40 disabled:cursor-not-allowed"
    >
      <div className="size-8 bg-fill border border-line rounded-md flex items-center justify-center shrink-0 text-ink-2 group-hover:text-brand transition-colors">
        <Icon className="size-4" strokeWidth={1.75} />
      </div>
      <div className="flex-1 min-w-0">
        <h3 className="text-ink text-[13px] font-semibold leading-snug">{title}</h3>
        <p className="text-ink-3 text-[12px] leading-relaxed mt-0.5">{description}</p>
      </div>
      <ChevronRight className="size-4 text-ink-4 group-hover:text-ink-2 transition-colors shrink-0" strokeWidth={1.75} />
    </button>
  );
}
