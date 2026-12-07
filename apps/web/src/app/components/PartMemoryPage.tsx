import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Database, Search, X } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useApiClient } from '../../api/client';
import type { PartDetail, PartSummary } from '../../api/types';
import { useLens } from '../lib/lens';
import { Btn, Empty, PageHeader, Panel, Pill, money } from './shell/kit';

type WhoQuoted = {
  supplier_id: number;
  supplier: string;
  is_approved: boolean;
  certifications: string;
  quotes: { id: number; part_number: string; unit_price: string; lead_time_days: number | null; quoted_at: string }[];
}[];

function useDebounced<T>(value: T, ms = 250) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function PartDrawer({ id, onClose }: { id: number; onClose: () => void }) {
  const apiFetch = useApiClient();
  const { data: part, isLoading } = useQuery<PartDetail>({
    queryKey: ['part', id],
    queryFn: async () => {
      const res = await apiFetch(`/api/parts/${id}/`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
  });
  const { data: who } = useQuery<WhoQuoted>({
    queryKey: ['who-quoted', part?.material],
    queryFn: async () => {
      const res = await apiFetch(`/api/parts/suppliers/who-quoted/?material=${encodeURIComponent(part!.material)}`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    enabled: !!part?.material,
  });

  const points = useMemo(() => {
    if (!part) return [];
    const q = part.quotes
      .filter((x) => x.quoted_at)
      .map((x) => ({ t: new Date(x.quoted_at!).getTime(), price: Number(x.unit_price), label: x.supplier, kind: 'quote' }));
    const c = part.costs
      .filter((x) => x.model_year)
      .map((x) => ({ t: new Date(x.model_year!, 6, 1).getTime(), price: Number(x.unit_cost), label: x.supplier || x.program, kind: 'paid' }));
    return [...q, ...c].sort((a, b) => a.t - b.t);
  }, [part]);

  const prices = part ? [...part.quotes.map((q) => Number(q.unit_price)), ...part.costs.map((c) => Number(c.unit_cost))] : [];
  const suppliers = new Set(part?.quotes.map((q) => q.supplier).concat(part.costs.map((c) => c.supplier).filter(Boolean)) ?? []);
  const anySample = part?.costs.some((c) => c.is_sample);

  return (
    <aside className="w-[460px] shrink-0 h-full border-l border-line bg-surface flex flex-col">
      <div className="h-12 px-4 flex items-center justify-between border-b border-line">
        <span className="eyebrow">Part</span>
        <button onClick={onClose} className="size-7 rounded-md hover:bg-fill flex items-center justify-center text-ink-3" aria-label="Close">
          <X size={15} />
        </button>
      </div>
      {isLoading || !part ? (
        <div className="p-4 space-y-3">
          <div className="h-6 w-40 bg-fill rounded animate-pulse" />
          <div className="h-24 bg-fill rounded animate-pulse" />
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto">
          <div className="px-4 pt-4 pb-3">
            <div className="font-mono text-[13px] text-ink">{part.part_number}</div>
            <div className="text-[14px] text-ink-2 mt-1">{part.description || 'No description'}</div>
            <div className="flex flex-wrap gap-1.5 mt-3">
              {part.material && <Pill>{part.material}</Pill>}
              {part.process && <Pill>{part.process}</Pill>}
              {anySample && <Pill tone="warn">Includes sample data</Pill>}
            </div>
          </div>

          <div className="grid grid-cols-3 border-y border-line divide-x divide-line">
            {[
              ['Last paid', money(part.latest_cost?.unit_cost)],
              ['Range seen', prices.length ? `${money(Math.min(...prices))}–${money(Math.max(...prices))}` : '—'],
              ['Suppliers', String(suppliers.size)],
            ].map(([k, v]) => (
              <div key={k} className="px-4 py-3 min-w-0">
                <div className="eyebrow">{k}</div>
                <div className="text-[14px] font-semibold text-ink mt-1.5 num truncate">{v}</div>
              </div>
            ))}
          </div>

          {points.length > 1 && (
            <div className="px-4 pt-4">
              <div className="eyebrow mb-2">Price over time</div>
              <div className="h-[150px] -ml-2">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={points} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
                    <CartesianGrid stroke="var(--line)" vertical={false} />
                    <XAxis
                      dataKey="t"
                      type="number"
                      domain={['dataMin', 'dataMax']}
                      tickFormatter={(t) => new Date(t).getFullYear().toString()}
                      tick={{ fontSize: 11, fill: 'var(--ink-4)' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={(v) => `$${v}`}
                      tick={{ fontSize: 11, fill: 'var(--ink-4)' }}
                      axisLine={false}
                      tickLine={false}
                      width={48}
                    />
                    <Tooltip
                      contentStyle={{ fontSize: 12, borderRadius: 6, border: '1px solid var(--line)', boxShadow: 'var(--shadow-md)' }}
                      labelFormatter={(t) => new Date(t as number).toLocaleDateString()}
                      formatter={(v: number, _n, p) => [money(v), (p.payload as { label: string }).label]}
                    />
                    <Line type="monotone" dataKey="price" stroke="var(--brand)" strokeWidth={1.75} dot={{ r: 2.5, fill: 'var(--brand)' }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          <div className="px-4 pt-5">
            <div className="eyebrow mb-2">Quotes ({part.quotes.length})</div>
            {part.quotes.length === 0 ? (
              <div className="text-[12.5px] text-ink-3">No quotes recorded for this part yet.</div>
            ) : (
              <table className="w-full text-[12.5px]">
                <thead>
                  <tr className="text-ink-4 text-[11px]">
                    <th className="text-left font-medium pb-1.5">Supplier</th>
                    <th className="text-right font-medium pb-1.5">Unit</th>
                    <th className="text-right font-medium pb-1.5">Qty</th>
                    <th className="text-right font-medium pb-1.5">Lead</th>
                    <th className="text-right font-medium pb-1.5">Date</th>
                  </tr>
                </thead>
                <tbody>
                  {part.quotes.map((q) => (
                    <tr key={q.id} className="border-t border-line">
                      <td className="py-2 text-ink truncate max-w-[140px]" title={q.source}>{q.supplier}</td>
                      <td className="py-2 text-right num text-ink">{money(q.unit_price)}</td>
                      <td className="py-2 text-right num text-ink-3">{q.quantity ?? '—'}</td>
                      <td className="py-2 text-right num text-ink-3">{q.lead_time_days != null ? `${q.lead_time_days}d` : '—'}</td>
                      <td className="py-2 text-right num text-ink-4">
                        {q.quoted_at ? new Date(q.quoted_at).toLocaleDateString('en-US', { month: 'short', year: '2-digit' }) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {part.costs.length > 0 && (
            <div className="px-4 pt-5">
              <div className="eyebrow mb-2">Paid ({part.costs.length})</div>
              <table className="w-full text-[12.5px]">
                <tbody>
                  {part.costs.map((c) => (
                    <tr key={c.id} className="border-t border-line first:border-t-0">
                      <td className="py-2 text-ink-2">
                        {c.supplier || c.program || 'Unknown'}
                        {c.is_sample && <span className="ml-1.5 text-warn text-[11px]">sample</span>}
                      </td>
                      <td className="py-2 text-ink-4 text-[11.5px] truncate max-w-[140px]" title={c.source}>{c.source}</td>
                      <td className="py-2 text-right num text-ink-3">{c.model_year ?? '—'}</td>
                      <td className="py-2 text-right num text-ink">{money(c.unit_cost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {who && who.length > 0 && (
            <div className="px-4 pt-5 pb-6">
              <div className="eyebrow mb-2">Suppliers who quoted {part.material}</div>
              <ul className="space-y-1.5">
                {who.slice(0, 6).map((s) => {
                  const best = Math.min(...s.quotes.map((q) => Number(q.unit_price)));
                  return (
                    <li key={s.supplier_id} className="flex items-center gap-2 text-[12.5px] border border-line rounded-md px-3 h-9">
                      <span className="text-ink truncate">{s.supplier}</span>
                      {s.is_approved && <Pill tone="positive">Approved</Pill>}
                      <span className="ml-auto text-ink-4 num">{s.quotes.length} quote{s.quotes.length === 1 ? '' : 's'}</span>
                      <span className="text-ink num w-16 text-right">{money(best)}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}
    </aside>
  );
}

export function PartMemoryPage() {
  const apiFetch = useApiClient();
  const navigate = useNavigate();
  const { lens } = useLens();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const dq = useDebounced(q);
  const selected = params.get('part') ? Number(params.get('part')) : null;

  const { data: parts, isLoading } = useQuery<PartSummary[]>({
    queryKey: ['parts', dq],
    queryFn: async () => {
      const res = await apiFetch(`/api/parts/${dq ? `?q=${encodeURIComponent(dq)}` : ''}`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    placeholderData: (prev) => prev,
  });

  const select = (id: number | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set('part', String(id));
    else next.delete('part');
    setParams(next, { replace: true });
  };

  const totalQuotes = (parts ?? []).reduce((n, p) => n + p.quote_count, 0);
  const purchasing = lens === 'purchasing';

  const cols = purchasing
    ? (['part', 'last', 'supplier', 'quotes', 'material', 'process'] as const)
    : (['part', 'material', 'process', 'last', 'quotes', 'supplier'] as const);
  const head: Record<(typeof cols)[number], { label: string; right?: boolean }> = {
    part: { label: 'Part' },
    material: { label: 'Material' },
    process: { label: 'Process' },
    last: { label: 'Last paid', right: true },
    supplier: { label: 'Supplier' },
    quotes: { label: 'Quotes', right: true },
  };

  return (
    <div className="flex-1 h-full flex min-w-0">
      <div className="flex-1 min-w-0 h-full overflow-y-auto">
        <PageHeader
          eyebrow="Workspace"
          title="Part memory"
          subtitle="Every part your team has bought or been quoted, with what you paid and who quoted it. Orbit prices new parts from this, and it only gets sharper with every quote."
          actions={
            <Btn variant="secondary" onClick={() => navigate('/estimate')}>
              Import past quotes
            </Btn>
          }
        />
        <div className="px-8 py-6 space-y-4">
          <div className="flex items-center gap-3">
            <div className="relative w-[340px]">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-4" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search part number or description"
                className="w-full h-8 pl-8 pr-3 bg-surface border border-line rounded-md text-[13px] placeholder:text-ink-4 focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15"
              />
            </div>
            <span className="text-[12px] text-ink-4 num">
              {parts ? `${parts.length}${parts.length === 200 ? '+' : ''} parts · ${totalQuotes} quotes` : ''}
            </span>
          </div>

          <Panel bodyClassName="overflow-x-auto">
            {isLoading ? (
              <div className="p-4 space-y-2">
                {[0, 1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-9 rounded-md bg-fill animate-pulse" />
                ))}
              </div>
            ) : !parts || parts.length === 0 ? (
              <Empty
                icon={<Database size={16} />}
                title={dq ? `No parts match “${dq}”` : 'No part history yet'}
                body={
                  dq
                    ? 'Try a shorter part number or a word from the description.'
                    : 'Import a spreadsheet of past quotes or invoices. Each row becomes a part Orbit can compare new drawings against.'
                }
                action={!dq && <Btn variant="primary" onClick={() => navigate('/estimate')}>Import past quotes</Btn>}
              />
            ) : (
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="bg-canvas">
                    {cols.map((c) => (
                      <th key={c} className={`eyebrow font-medium h-8 px-4 ${head[c].right ? 'text-right' : 'text-left'}`}>
                        {head[c].label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {parts.map((p) => (
                    <tr
                      key={p.id}
                      onClick={() => select(p.id)}
                      className={`border-t border-line cursor-pointer ${selected === p.id ? 'bg-brand-soft' : 'hover:bg-canvas'}`}
                    >
                      {cols.map((c) => {
                        switch (c) {
                          case 'part':
                            return (
                              <td key={c} className="px-4 h-10 max-w-[320px]">
                                <div className="font-mono text-[12.5px] text-ink">{p.part_number}</div>
                                <div className="text-[12px] text-ink-3 truncate">{p.description}</div>
                              </td>
                            );
                          case 'material':
                            return <td key={c} className="px-4 text-ink-2 truncate max-w-[180px]">{p.material || <span className="text-ink-4">—</span>}</td>;
                          case 'process':
                            return <td key={c} className="px-4 text-ink-2 truncate max-w-[160px]">{p.process || <span className="text-ink-4">—</span>}</td>;
                          case 'last':
                            return (
                              <td key={c} className="px-4 text-right num text-ink font-medium">
                                {money(p.latest_cost?.unit_cost)}
                                {p.latest_cost?.is_sample && <span className="ml-1 text-warn text-[10px] align-top">S</span>}
                              </td>
                            );
                          case 'supplier':
                            return <td key={c} className="px-4 text-ink-3 truncate max-w-[180px]">{p.latest_cost?.supplier || '—'}</td>;
                          case 'quotes':
                            return <td key={c} className="px-4 text-right num text-ink-2">{p.quote_count}</td>;
                        }
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>
        </div>
      </div>
      {selected && <PartDrawer key={selected} id={selected} onClose={() => select(null)} />}
    </div>
  );
}
