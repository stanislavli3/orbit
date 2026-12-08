import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { GalvanicFlags } from './GalvanicFlags';
import { PageHeader, Panel, Pill } from './shell/kit';
import { useApiClient } from '../../api/client';
import type { Bom, BomCitation, BomComparison, BomNeighbours } from '../../api/types';

const METHOD_LABEL: Record<BomNeighbours['method'], string> = {
  placement_distance: 'by placement distance (STEP positions)',
  assembly_structure: 'by assembly structure (same parent; no positions in the file)',
  not_in_assembly: 'part not found in the assembly',
};

function Cite({ c }: { c: BomCitation }) {
  return (
    <Link to={`/boms/${c.bom_id}`} className="text-[12px] text-ink-3 hover:text-brand underline decoration-line underline-offset-2">
      {c.reference} · {c.source_name}{c.line_no ? `, row ${c.line_no}` : ''}
    </Link>
  );
}

function Recheck({ n }: { n?: BomNeighbours }) {
  if (!n) return null;
  return (
    <div className="mt-2 text-[12px] text-ink-2">
      <span className="eyebrow">Parts to recheck</span> <span className="text-ink-4">— {METHOD_LABEL[n.method]}</span>
      {n.parts.length === 0 ? (
        <span className="text-ink-4"> · none</span>
      ) : (
        <ul className="mt-1.5 flex flex-wrap gap-1.5">
          {n.parts.map((p) => (
            <li key={p.part_number} title={p.reason}>
              <Pill>
                {p.part_number}
                {p.distance !== null && <span className="num text-ink-3">· {p.distance}</span>}
              </Pill>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const fieldCls =
  'h-8 bg-surface border border-line rounded-md px-2.5 text-[13px] text-ink hover:border-line-strong focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15';

function Count({ n, tone = 'neutral' }: { n: number; tone?: 'neutral' | 'warn' }) {
  return <Pill tone={n ? tone : 'neutral'}><span className="num">{n}</span></Pill>;
}

export function BomComparePage() {
  const { id } = useParams();
  const apiFetch = useApiClient();
  const [base, setBase] = useState('');
  const [target, setTarget] = useState('');
  const [radius, setRadius] = useState('50');

  const { data: boms = [] } = useQuery<Bom[]>({
    queryKey: ['boms', 'project', id],
    queryFn: async () => {
      const res = await apiFetch(`/api/bom/structured/?project_id=${id}`);
      if (!res.ok) throw new Error('Could not load BOMs.');
      return res.json();
    },
  });

  const ready = !!base && !!target && base !== target;
  const { data: cmp, isFetching, error } = useQuery<BomComparison>({
    queryKey: ['bom-compare', base, target, radius],
    enabled: ready,
    queryFn: async () => {
      const res = await apiFetch(`/api/bom/structured/compare/?base=${base}&target=${target}&radius=${Number(radius) || 50}`);
      if (!res.ok) throw new Error('Could not compare these BOMs.');
      return res.json();
    },
  });

  const picker = (value: string, set: (v: string) => void, label: string) => (
    <label className="flex flex-col gap-1.5">
      <span className="eyebrow">{label}</span>
      <select value={value} onChange={(e) => set(e.target.value)} className={`${fieldCls} min-w-64`}>
        <option value="">Choose a BOM…</option>
        {boms.filter((b) => b.status !== 'failed' && b.status !== 'extracting').map((b) => (
          <option key={b.id} value={b.id}>{b.reference} · {b.source_name}</option>
        ))}
      </select>
    </label>
  );

  return (
    <div className="flex-1 min-w-0 flex flex-col h-full bg-canvas">
      <PageHeader
        eyebrow="Parts list"
        title="Compare versions"
        subtitle="Pick two BOMs to see what changed, conflicting callouts, and parts to recheck."
      />
      <div className="flex-1 overflow-y-auto px-8 py-6 space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          {picker(base, setBase, 'Older version')}
          {picker(target, setTarget, 'Newer version')}
          <label className="flex flex-col gap-1.5">
            <span className="eyebrow">Neighbour distance</span>
            <input value={radius} onChange={(e) => setRadius(e.target.value)} className={`${fieldCls} w-24 num text-right`} />
          </label>
          {isFetching && <Loader2 className="size-4 mb-2 animate-spin text-ink-3" />}
        </div>
        {error && <p className="text-[13px] text-negative">{(error as Error).message}</p>}

        {cmp && (
          <>
            <div className="bg-surface border border-line rounded-lg shadow-xs px-4 py-3 text-[13px] text-ink-2">
              <span className="eyebrow mr-2">Summary</span>
              <span className="text-ink">{cmp.summary}</span>
              {!cmp.assembly && <span className="text-ink-4"> · neither version is a STEP assembly, so no neighbours</span>}
            </div>

            <Panel
              title={
                <span className="inline-flex items-center gap-1.5">
                  <AlertTriangle className="size-3.5 text-warn" /> Conflicts across project files
                </span>
              }
              actions={<Count n={cmp.conflicts.length} tone="warn" />}
              bodyClassName="p-4"
            >
              {cmp.conflicts.length === 0 && <p className="text-[12.5px] text-ink-4">No conflicting part numbers, revisions, materials or tolerances.</p>}
              {cmp.conflicts.length > 0 && (
                <ul className="divide-y divide-line border border-line rounded-md">
                  {cmp.conflicts.map((f, i) => (
                    <li key={i} className="px-3 py-2.5 text-[13px] space-y-1">
                      <div className="text-ink"><span className="font-medium">{f.title}</span> <span className="text-ink-2">— {f.detail}</span></div>
                      <div className="flex flex-wrap gap-x-3">{f.citations.map((c, j) => <Cite key={j} c={c} />)}</div>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            {cmp.galvanic && <GalvanicFlags report={cmp.galvanic} />}
            <p className="text-[12px]">
              <Link to={`/handoff/${cmp.target.id}`} className="text-brand hover:underline underline-offset-2">Buyer workspace for the newer version →</Link>
            </p>

            <Panel title="Changed" actions={<Count n={cmp.changed.length} />}>
              {cmp.changed.length === 0 && <p className="px-4 py-3 text-[12.5px] text-ink-4">No changed parts.</p>}
              <ul className="divide-y divide-line">
                {cmp.changed.map((c) => (
                  <li key={c.part_number} className="px-4 py-3 text-[13px]">
                    <div className="font-medium text-ink">{c.part_number}</div>
                    <table className="mt-1.5 text-[12px]">
                      <tbody>
                        {c.fields.map((f) => (
                          <tr key={f.field} className="h-6">
                            <td className="pr-4 eyebrow">{f.field}</td>
                            <td className="pr-2 text-ink-4 line-through">{String(f.before) || '—'}</td>
                            <td className="pr-2 text-ink-4">→</td>
                            <td className="text-ink">{String(f.after) || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <div className="mt-1 flex flex-wrap gap-x-3">{c.rows.map((r, j) => <Cite key={j} c={r} />)}</div>
                    <Recheck n={cmp.recheck[c.part_number]} />
                  </li>
                ))}
              </ul>
            </Panel>

            <div className="grid grid-cols-2 gap-4">
              {(['added', 'removed'] as const).map((k) => (
                <Panel key={k} title={k === 'added' ? 'Added' : 'Removed'} actions={<Count n={cmp[k].length} />}>
                  {cmp[k].length === 0 && <p className="px-4 py-3 text-[12.5px] text-ink-4">None.</p>}
                  <ul className="divide-y divide-line">
                    {cmp[k].map((p) => (
                      <li key={p.part_number} className="px-4 py-3 text-[13px]">
                        <div className="font-medium text-ink">{p.part_number}</div>
                        <Cite c={p.row} />
                        <Recheck n={cmp.recheck[p.part_number]} />
                      </li>
                    ))}
                  </ul>
                </Panel>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
