import { useMemo } from 'react';
import { useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ClipboardList, FileUp, Inbox } from 'lucide-react';
import { useApiClient } from '../../api/client';
import type { Bom, RfqDraft } from '../../api/types';
import { STAGES, stageOf } from '../lib/pipeline';
import { Btn, Empty, PageHeader, Pill, ago } from './shell/kit';

const COPY = {
  engineering: {
    eyebrow: 'Engineering',
    title: 'Parts lists',
    subtitle:
      'Every file Orbit has read into a parts list. Fill in what purchasing needs (quantity, material, process), then send it.',
    empty: 'Drop a STEP, PDF or STL file into a project. Orbit reads it into a parts list here.',
  },
  purchasing: {
    eyebrow: 'Purchasing',
    title: 'Purchasing inbox',
    subtitle: 'Parts lists engineering has approved. Open one to find suppliers, request quotes and check prices.',
    empty: "Nothing to source yet. Parts lists show up here once engineering sends them to purchasing.",
  },
} as const;

/** Engineering: every parts list. Purchasing: the approved ones, by sourcing stage. */
export function BomListPage({ mode }: { mode: 'engineering' | 'purchasing' }) {
  const navigate = useNavigate();
  const apiFetch = useApiClient();
  const copy = COPY[mode];

  const { data: boms = [], isLoading } = useQuery<Bom[]>({
    queryKey: ['structured-boms', 'all'],
    queryFn: async () => {
      const res = await apiFetch('/api/bom/structured/');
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

  const rows = useMemo(
    () =>
      boms
        .filter((b) => mode === 'engineering' || b.status === 'approved')
        .map((b) => ({ bom: b, stage: stageOf(b, rfqs) }))
        .sort(
          (a, b) =>
            new Date(b.bom.approved_at ?? b.bom.created_at).getTime() - new Date(a.bom.approved_at ?? a.bom.created_at).getTime(),
        ),
    [boms, rfqs, mode],
  );

  const open = (id: number) => navigate(mode === 'purchasing' ? `/handoff/${id}` : `/boms/${id}`);

  return (
    <div className="flex-1 min-w-0 h-full overflow-y-auto bg-canvas">
      <PageHeader eyebrow={copy.eyebrow} title={copy.title} subtitle={copy.subtitle} />
      <div className="px-8 py-6 max-w-[1200px]">
        <section className="bg-surface border border-line rounded-lg shadow-xs overflow-hidden">
          {isLoading ? (
            <div className="p-4 space-y-2">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-9 rounded-md bg-fill animate-pulse" />
              ))}
            </div>
          ) : rows.length === 0 ? (
            <Empty
              icon={mode === 'purchasing' ? <Inbox size={16} /> : <FileUp size={16} />}
              title={mode === 'purchasing' ? 'Inbox empty' : 'No parts lists yet'}
              body={copy.empty}
              action={
                mode === 'engineering' && (
                  <Btn variant="primary" onClick={() => navigate('/vault')}>
                    Go to projects
                  </Btn>
                )
              }
            />
          ) : (
            <table className="w-full text-[13px]">
              <thead>
                <tr className="bg-canvas">
                  <th className="eyebrow text-left font-medium px-4 h-8">Parts list</th>
                  <th className="eyebrow text-left font-medium px-3 h-8">Project</th>
                  <th className="eyebrow text-left font-medium px-3 h-8">Stage</th>
                  {mode === 'engineering' && <th className="eyebrow text-left font-medium px-3 h-8">Still needed</th>}
                  <th className="eyebrow text-right font-medium px-3 h-8">Lines</th>
                  <th className="eyebrow text-right font-medium px-4 h-8">Updated</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ bom, stage }) => {
                  const meta = STAGES.find((s) => s.key === stage);
                  return (
                    <tr key={bom.id} onClick={() => open(bom.id)} className="border-t border-line hover:bg-canvas cursor-pointer">
                      <td className="px-4 h-11">
                        <div className="flex items-center gap-2 min-w-0">
                          <ClipboardList size={14} className="text-ink-4 shrink-0" />
                          <span className="text-ink font-medium">{bom.reference}</span>
                          <span className="text-ink-3 truncate max-w-[260px]">{bom.source_name}</span>
                        </div>
                      </td>
                      <td className="px-3 text-ink-3 truncate max-w-[180px]">{bom.project_name}</td>
                      <td className="px-3">
                        {stage === 'failed' ? (
                          <Pill tone="negative" dot>Couldn't read</Pill>
                        ) : (
                          meta && <Pill tone={meta.tone} dot>{meta.label}</Pill>
                        )}
                      </td>
                      {mode === 'engineering' && (
                        <td className="px-3 text-[12.5px]">
                          {bom.status === 'needs_review' ? (
                            bom.missing_count > 0 ? (
                              <span className="text-warn">
                                <span className="num">{bom.missing_count}</span> line{bom.missing_count === 1 ? '' : 's'} missing data
                              </span>
                            ) : (
                              <span className="text-positive">Ready to send</span>
                            )
                          ) : (
                            <span className="text-ink-4">—</span>
                          )}
                        </td>
                      )}
                      <td className="px-3 text-right num text-ink-2">{bom.rows.length}</td>
                      <td className="px-4 text-right text-ink-4 text-[12px] num">{ago(bom.approved_at ?? bom.created_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </div>
  );
}
