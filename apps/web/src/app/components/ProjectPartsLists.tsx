import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, ClipboardList } from 'lucide-react';
import { useApiClient } from '../../api/client';
import type { Bom, RfqDraft } from '../../api/types';
import { useLens } from '../lib/lens';
import { STAGES, bomHref, stageOf } from '../lib/pipeline';
import { Pill, ago } from './shell/kit';

/** The parts lists Orbit has read from this project's files, each opening in the current lens's tool. */
export function ProjectPartsLists({ projectId }: { projectId: string }) {
  const apiFetch = useApiClient();
  const { lens } = useLens();

  const { data: boms = [], isLoading } = useQuery<Bom[]>({
    queryKey: ['structured-boms', 'project', projectId],
    queryFn: async () => {
      const res = await apiFetch(`/api/bom/structured/?project_id=${projectId}`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
  });
  const { data: rfqs = [] } = useQuery<RfqDraft[]>({
    queryKey: ['rfqs', 'all'],
    queryFn: async () => {
      const res = await apiFetch('/api/bom/rfqs/');
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
  });

  if (isLoading) return <div className="h-14 mb-4 rounded-lg bg-fill animate-pulse" />;

  return (
    <section className="mb-4 bg-surface border border-line rounded-lg shadow-xs overflow-hidden">
      <div className="flex items-center justify-between px-4 h-10 border-b border-line bg-canvas">
        <span className="eyebrow">Parts lists</span>
        <Link
          to={lens === 'purchasing' ? '/purchasing' : '/boms'}
          className="inline-flex items-center gap-1 text-[12px] text-ink-3 hover:text-ink"
        >
          {lens === 'purchasing' ? 'Purchasing inbox' : 'All parts lists'} <ArrowRight className="size-3" />
        </Link>
      </div>
      {boms.length === 0 ? (
        <p className="px-4 py-3 text-[12.5px] text-ink-3">
          No parts lists yet. Upload a STEP, PDF or STL file and Orbit reads it into one.
        </p>
      ) : (
        <ul>
          {boms.map((bom) => {
            const stage = stageOf(bom, rfqs);
            const meta = STAGES.find((s) => s.key === stage);
            return (
              <li key={bom.id} className="border-t border-line first:border-t-0">
                <Link
                  to={bomHref(bom.id, lens)}
                  className="flex items-center gap-3 px-4 h-11 text-[13px] hover:bg-canvas transition-colors"
                >
                  <ClipboardList className="size-3.5 text-ink-4 shrink-0" />
                  <span className="font-medium text-ink">{bom.reference}</span>
                  <span className="text-ink-3 truncate min-w-0 flex-1">{bom.source_name}</span>
                  {stage === 'failed' ? (
                    <Pill tone="negative" dot>Couldn't read</Pill>
                  ) : (
                    meta && <Pill tone={meta.tone} dot>{meta.label}</Pill>
                  )}
                  <span className="num text-ink-3 w-16 text-right">
                    {bom.rows.length} line{bom.rows.length === 1 ? '' : 's'}
                  </span>
                  <span className="num text-ink-4 text-[12px] w-16 text-right">{ago(bom.approved_at ?? bom.created_at)}</span>
                  <ArrowRight className="size-3.5 text-ink-4 shrink-0" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
