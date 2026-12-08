import { Clock } from 'lucide-react';
import { Empty, PageHeader } from './shell/kit';

interface ComingSoonPageProps {
  title: string;
  subtitle?: string;
  description?: string;
}

export function ComingSoonPage({ title, subtitle = '', description }: ComingSoonPageProps) {
  return (
    <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden bg-canvas">
      <PageHeader title={title} subtitle={subtitle || undefined} />
      <div className="flex-1 overflow-auto px-8 py-6">
        <div className="max-w-xl mx-auto mt-10 bg-surface border border-line rounded-lg shadow-xs">
          <Empty
            icon={<Clock className="size-4" />}
            title={
              <span className="inline-flex items-center gap-2">
                {title}
                <span className="eyebrow">Not yet available</span>
              </span>
            }
            body={description ?? 'This feature is coming soon.'}
          />
        </div>
      </div>
    </div>
  );
}
