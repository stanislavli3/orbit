import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { Search, FileText, Upload, Download, MessageSquare, MoreVertical, Inbox, Loader2 } from 'lucide-react';
import { Empty, PageHeader, Pill, type Tone } from './shell/kit';
import { useApiClient } from '../../api/client';
import type { HistoryEvent } from '../../api/types';

type ActivityFilter = 'all' | 'upload' | 'export' | 'chat';

const typeIcons = {
  upload: Upload,
  export: Download,
  chat: MessageSquare,
};

const typeLabels = {
  upload: 'File uploaded',
  export: 'JSON export',
  chat: 'New chat',
};

const statusConfig: Record<string, { tone: Tone; label: string }> = {
  completed: { tone: 'positive', label: 'Completed' },
  processed: { tone: 'positive', label: 'Completed' },
  failed: { tone: 'negative', label: 'Failed' },
  processing: { tone: 'brand', label: 'Processing' },
  uploaded: { tone: 'neutral', label: 'Uploaded' },
};

const FILTER_LABEL: Record<ActivityFilter, string> = {
  all: 'All activity',
  upload: 'Uploads',
  export: 'Exports',
  chat: 'Chats',
};

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const itemDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const diffDays = Math.round((todayStart.getTime() - itemDate.getTime()) / (1000 * 60 * 60 * 24));

  const timeStr = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

  if (diffDays === 0) return `Today at ${timeStr}`;
  if (diffDays === 1) return `Yesterday at ${timeStr}`;
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ` at ${timeStr}`;
}

const periodLabels: Record<string, string> = {
  today: 'Today',
  last7days: 'Last 7 days',
  older: 'Older',
};

export function HistoryPage() {
  const [searchParams] = useSearchParams();
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>('all');
  const [search, setSearch] = useState('');
  const apiFetch = useApiClient();

  const period = searchParams.get('period') ?? '';

  const { data: events = [], isLoading, isError } = useQuery<HistoryEvent[]>({
    queryKey: ['history', period],
    queryFn: async () => {
      const url = period ? `/api/history/?period=${period}` : '/api/history/';
      const res = await apiFetch(url);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
  });

  const filtered = events.filter((e) => {
    if (activityFilter !== 'all' && e.type !== activityFilter) return false;
    if (search) {
      const q = search.toLowerCase();
      if (!e.title.toLowerCase().includes(q) && !e.project.toLowerCase().includes(q) && !e.detail.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  const periodLabel = period ? periodLabels[period] : null;

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden bg-canvas">
      <PageHeader
        eyebrow="Workspace"
        title="History"
        subtitle="File uploads, JSON exports and chat sessions across your workspace."
      />

      <div className="flex-1 overflow-auto">
        <div className="max-w-[1400px] mx-auto px-8 py-6">
          {/* Filters and search */}
          <div className="flex items-center justify-between gap-4 mb-4">
            <div className="flex items-center gap-3">
              <div className="inline-flex items-center p-0.5 bg-fill border border-line rounded-md">
                {(['all', 'upload', 'export', 'chat'] as ActivityFilter[]).map((f) => (
                  <button
                    key={f}
                    onClick={() => setActivityFilter(f)}
                    aria-pressed={activityFilter === f}
                    className={`h-7 px-2.5 text-[12.5px] rounded-[4px] transition-colors ${
                      activityFilter === f
                        ? 'bg-surface text-ink shadow-xs ring-1 ring-line'
                        : 'text-ink-3 hover:text-ink'
                    }`}
                  >
                    {FILTER_LABEL[f]}
                  </button>
                ))}
              </div>

              {periodLabel && <Pill tone="brand">{periodLabel}</Pill>}
            </div>

            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-ink-4" />
              <input
                type="text"
                placeholder="Search history"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-64 h-8 pl-8 pr-3 bg-surface border border-line rounded-md text-[13px] text-ink placeholder:text-ink-4 hover:border-line-strong focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15 transition-colors"
              />
            </div>
          </div>

          {/* History table */}
          <div className="bg-surface border border-line rounded-lg shadow-xs overflow-hidden">
            <table className="w-full text-[13px] table-fixed">
              <thead>
                <tr className="bg-canvas h-8 text-left">
                  <th className="eyebrow font-medium px-4 w-[44%]">Activity</th>
                  <th className="eyebrow font-medium px-3 w-[18%]">Project</th>
                  <th className="eyebrow font-medium px-3 w-[13%]">Status</th>
                  <th className="eyebrow font-medium px-3 w-[15%]">Type</th>
                  <th className="eyebrow font-medium px-4 w-[10%] text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && (
                  <tr className="border-t border-line">
                    <td colSpan={5} className="py-12">
                      <div className="flex items-center justify-center gap-2 text-ink-3 text-[12.5px]">
                        <Loader2 className="size-3.5 animate-spin" />
                        Loading
                      </div>
                    </td>
                  </tr>
                )}

                {isError && (
                  <tr className="border-t border-line">
                    <td colSpan={5} className="py-12 text-center text-negative text-[12.5px]">
                      Failed to load history.
                    </td>
                  </tr>
                )}

                {!isLoading && !isError && filtered.length === 0 && (
                  <tr className="border-t border-line">
                    <td colSpan={5}>
                      <Empty icon={<Inbox className="size-4" />} title="No activity found" body="Uploads, exports and chats will show up here." />
                    </td>
                  </tr>
                )}

                {!isLoading && !isError && filtered.map((item) => {
                  const TypeIcon = typeIcons[item.type] ?? FileText;
                  const statusKey = item.status in statusConfig ? item.status : 'completed';
                  const sc = statusConfig[statusKey];

                  return (
                    <tr key={item.id} className="h-11 border-t border-line hover:bg-canvas transition-colors group">
                      <td className="px-4">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="size-7 bg-fill border border-line rounded-md flex items-center justify-center shrink-0">
                            <TypeIcon className="size-3.5 text-ink-3" strokeWidth={1.75} />
                          </div>
                          <div className="min-w-0">
                            <p className="text-ink text-[13px] truncate leading-tight">{item.title}</p>
                            <p className="text-ink-4 text-[11.5px] truncate mt-0.5">
                              {item.detail} · <span className="num">{formatTimestamp(item.created_at)}</span>
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3">
                        <span className="text-ink-2 truncate block">{item.project}</span>
                      </td>
                      <td className="px-3">
                        <Pill tone={sc.tone} dot>{sc.label}</Pill>
                      </td>
                      <td className="px-3">
                        <span className="text-ink-3 text-[12.5px]">{typeLabels[item.type]}</span>
                      </td>
                      <td className="px-4">
                        <div className="flex justify-end">
                          <button className="size-7 flex items-center justify-center hover:bg-fill rounded-md transition-colors opacity-0 group-hover:opacity-100">
                            <MoreVertical className="size-3.5 text-ink-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {!isLoading && !isError && filtered.length > 0 && (
            <p className="mt-3 text-ink-4 text-[12px] num">
              Showing {filtered.length} {filtered.length === 1 ? 'activity' : 'activities'}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
