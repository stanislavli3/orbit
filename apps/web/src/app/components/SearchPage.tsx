import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, Loader2, Search } from 'lucide-react';
import { Empty, PageHeader } from './shell/kit';
import { useApiClient } from '../../api/client';
import type { SearchResponse } from '../../api/types';

const GROUP_LABEL: Record<keyof SearchResponse['groups'], string> = {
  files: 'Files',
  bom_rows: 'BOM rows',
  parts: 'Parts & past costs',
  quotes: 'Quotes',
  suppliers: 'Suppliers',
};

/** SCRUM-24: one search across files, structured BOMs and cost history, grouped and cited. */
export function SearchPage() {
  const apiFetch = useApiClient();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const [input, setInput] = useState(q);

  const { data, isFetching, error } = useQuery<SearchResponse>({
    queryKey: ['search', q],
    enabled: q.trim().length > 0,
    queryFn: async () => {
      const res = await apiFetch(`/api/assistant/search/?q=${encodeURIComponent(q)}`);
      if (!res.ok) throw new Error('Search failed.');
      return res.json();
    },
  });

  return (
    <div className="flex-1 min-w-0 flex flex-col h-full bg-canvas">
      <PageHeader
        eyebrow="Workspace"
        title="Search"
        subtitle="One search across your files, BOMs, part costs, quotes and suppliers."
      />
      <div className="flex-1 overflow-y-auto">
        <div className="px-8 py-6 space-y-5 max-w-5xl">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setParams(input.trim() ? { q: input.trim() } : {});
            }}
            className="flex items-center gap-2.5 h-10 bg-surface border border-line rounded-lg shadow-xs px-3 hover:border-line-strong focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/15 transition-colors"
          >
            <Search className="size-4 text-ink-4 shrink-0" />
            <input
              autoFocus
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Part number, material, finish, supplier — e.g. ORB-1042, 6061 bracket, anodized"
              className="flex-1 min-w-0 bg-transparent text-[13px] text-ink placeholder:text-ink-4 focus:outline-none"
            />
            {isFetching && <Loader2 className="size-3.5 animate-spin text-ink-3" />}
            {data && !isFetching && (
              <span className="text-[12px] text-ink-4 num shrink-0">
                {data.total} result{data.total === 1 ? '' : 's'}
              </span>
            )}
          </form>
          {error && (
            <p className="px-3 py-2 rounded-md bg-negative-soft border border-negative-line text-[12.5px] text-negative">
              {(error as Error).message}
            </p>
          )}
          {data && data.total === 0 && (
            <div className="bg-surface border border-line rounded-lg">
              <Empty icon={<Search className="size-4" />} title={`No results for “${data.query}”`} body="Try a part number, a material or a supplier name." />
            </div>
          )}
          {data &&
            (Object.keys(GROUP_LABEL) as (keyof SearchResponse['groups'])[]).map((g) =>
              data.groups[g].length === 0 ? null : (
                <section key={g}>
                  <div className="flex items-baseline gap-2 mb-2">
                    <h2 className="eyebrow">{GROUP_LABEL[g]}</h2>
                    <span className="text-[11px] text-ink-4 num">{data.groups[g].length}</span>
                  </div>
                  <div className="bg-surface border border-line rounded-lg shadow-xs divide-y divide-line overflow-hidden">
                    {data.groups[g].map((h) => (
                      <Link
                        key={`${h.type}-${h.id}`}
                        to={h.link}
                        className="group flex items-start gap-3 px-4 py-2.5 hover:bg-canvas transition-colors"
                      >
                        <div className="flex-1 min-w-0">
                          <p className="text-[13px] font-medium text-ink truncate">{h.title}</p>
                          {h.snippet && <p className="text-[12.5px] text-ink-2 mt-0.5 line-clamp-2">{h.snippet}</p>}
                          <p className="text-[11.5px] text-ink-4 mt-1 truncate">
                            <span className="font-mono text-[10.5px] uppercase tracking-[0.06em] text-ink-3">Source</span>{' '}
                            {h.citation}
                          </p>
                        </div>
                        <ArrowUpRight className="size-3.5 mt-0.5 text-ink-4 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                      </Link>
                    ))}
                  </div>
                </section>
              ),
            )}
        </div>
      </div>
    </div>
  );
}
