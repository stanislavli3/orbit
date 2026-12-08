import { AskOrbitPanel } from './AskOrbitPanel';
import { Fragment, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ChevronDown, ChevronRight, Download, Loader2, Upload } from 'lucide-react';
import { useApiClient } from '../../api/client';
import { EnteredPriceInput, PriceFlagBadge } from './ShouldCostRange';
import { CallSheetDialog, CompareDialog, HandoffPanel } from './QuickEstimateExtras';
import { Btn, Empty, Panel, Pill, RangeBar, Stat, money, type Tone } from './shell/kit';
import type { CostRange, CostReductionReport, Project, SupplierResearch, QuickEstimateReport, QuickEstimateRow } from '../../api/types';

const CONFIDENCE_TONE: Record<QuickEstimateRow['confidence'], Tone> = {
  high: 'positive',
  medium: 'neutral',
  low: 'warn',
  none: 'neutral',
};

const INPUT =
  'h-8 px-2.5 bg-surface border border-line rounded-md text-[13px] text-ink hover:border-line-strong focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15';
const LINK_BTN =
  'inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border border-line bg-surface text-[12px] font-medium text-ink shadow-xs hover:border-line-strong hover:bg-canvas transition-colors';
const TEXT_BTN = 'text-[12px] font-medium text-brand hover:underline underline-offset-2';

function toNum(v: string | number | null | undefined): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Backend notes flag warnings with a leading "⚠"; render that as an icon, not a glyph. */
function isWarning(text: string) {
  return text.trimStart().startsWith('⚠');
}
function stripWarning(text: string) {
  return text.replace(/^\s*⚠️?\s*/, '');
}

function Note({ text }: { text: string }) {
  if (!isWarning(text)) return <li className="text-ink-2">{text}</li>;
  return (
    <li className="flex items-start gap-1.5 text-warn">
      <AlertTriangle className="w-3 h-3 mt-[3px] shrink-0" strokeWidth={2} />
      <span>{stripWarning(text)}</span>
    </li>
  );
}

function rangeTitle(range: CostRange) {
  return [range.method, ...range.similar_parts.map((p) => `${p.part_number} $${p.unit_cost} · ${p.source}`), ...range.rates].join('\n');
}

/** Compact low / likely / high for the table: bar + likely, with the spread underneath. */
function RangeCell({ range, entered }: { range: CostRange; entered: number | null }) {
  const low = toNum(range.low);
  const likely = toNum(range.likely);
  const high = toNum(range.high);
  return (
    <div title={rangeTitle(range)} className="flex items-center justify-end gap-3">
      {low !== null && likely !== null && high !== null && (
        <RangeBar low={low} likely={likely} high={high} marker={entered} width={88} />
      )}
      <div className="text-right leading-tight whitespace-nowrap">
        <div className="num text-[13px] font-medium text-ink">{money(range.likely)}</div>
        <div className="num text-[11px] text-ink-4">
          {money(range.low)}–{money(range.high)}
        </div>
      </div>
    </div>
  );
}

function Section({ label, aside, children, className = '' }: { label: ReactNode; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`bg-surface border border-line rounded-lg ${className}`}>
      <div className="flex items-center justify-between gap-3 px-3 h-9 border-b border-line">
        <span className="eyebrow">{label}</span>
        {aside && <div className="flex items-center gap-1.5 text-[11.5px] text-ink-3">{aside}</div>}
      </div>
      {children}
    </section>
  );
}

/** SCRUM-73: the should-cost range, its basis and the cost drivers behind it. */
function ShouldCostBlock({ range, entered }: { range: CostRange; entered: number | null }) {
  const low = toNum(range.low);
  const likely = toNum(range.likely);
  const high = toNum(range.high);
  const n = range.similar_parts.length;
  return (
    <Section
      label="Should-cost"
      aside={
        <>
          <Pill tone="brand">{range.basis}</Pill>
          {range.uses_sample_data && <Pill tone="warn" dot>Sample data</Pill>}
        </>
      }
    >
      <div className="p-3 space-y-3">
        <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-end gap-4">
          <div>
            <div className="eyebrow">Low</div>
            <div className="num mt-1 text-[15px] text-ink-2">{money(range.low)}</div>
          </div>
          <div className="text-center">
            <div className="font-mono text-[10.5px] font-medium uppercase tracking-[0.08em] text-brand">Likely</div>
            <div className="num mt-1 text-[22px] leading-none font-semibold tracking-[-0.02em] text-ink">{money(range.likely)}</div>
          </div>
          <div className="text-right">
            <div className="eyebrow">High</div>
            <div className="num mt-1 text-[15px] text-ink-2">{money(range.high)}</div>
          </div>
        </div>
        {low !== null && likely !== null && high !== null && (
          <div className="flex justify-center">
            <RangeBar low={low} likely={likely} high={high} marker={entered} width={280} />
          </div>
        )}
        <p className="text-[12px] text-ink-3">
          {n > 0 ? `From ${n} similar past part${n !== 1 ? 's' : ''}` : 'No similar past parts'}
          {range.basis === 'history + model' ? ' plus the material/process model.' : '; material/process model only.'}
          {entered !== null && ' Diamond = entered price.'}
        </p>
        <dl className="grid grid-cols-2 gap-px bg-line border border-line rounded-md overflow-hidden text-[12px]">
          <div className="bg-surface px-2.5 py-1.5">
            <dt className="text-ink-3">History</dt>
            <dd className="num font-medium text-ink">{money(range.history_unit_cost)}</dd>
          </div>
          <div className="bg-surface px-2.5 py-1.5">
            <dt className="text-ink-3">Model</dt>
            <dd className="num font-medium text-ink">{money(range.model_unit_cost)}</dd>
          </div>
        </dl>
        <p className="text-[12px] text-ink-2 leading-relaxed">{range.method}</p>
      </div>
      {range.rates.length > 0 && (
        <div className="border-t border-line px-3 py-2.5">
          <div className="eyebrow mb-1.5">Cost drivers</div>
          <ul className="space-y-1 text-[12px] leading-relaxed">
            {range.rates.map((b) => <Note key={b} text={b} />)}
          </ul>
        </div>
      )}
    </Section>
  );
}

/** SCRUM-60: ranked, cited ideas to challenge a line's cost assumptions. */
function CostReduction({ rowId }: { rowId: number }) {
  const apiFetch = useApiClient();
  const [data, setData] = useState<CostReductionReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function load() {
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch(`/api/parts/cost-reduction/${rowId}/?target=0.10`);
      const body = await res.json();
      if (!res.ok) throw new Error(body.detail ?? "Couldn't find savings");
      setData(body);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section
      label="Cost reduction"
      aside={
        data ? (
          <Pill tone={data.target_met ? 'positive' : 'neutral'} dot>
            {data.target_met ? 'Reaches 10%' : 'Below 10%'}
          </Pill>
        ) : undefined
      }
    >
      <div className="p-3 text-[12px] text-ink">
        {!data && (
          <div className="flex items-center gap-3">
            <Btn size="sm" onClick={load} disabled={busy}>
              {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {busy ? 'Looking…' : 'Find 10% cost reduction'}
            </Btn>
            <span className="text-ink-4">Ranked ideas from your part history, each with its source.</span>
          </div>
        )}
        {error && <p className="text-negative mt-2">{error}</p>}
        {data && (
          <div className="space-y-3">
            <p className="text-ink-3">
              Baseline <span className="num font-medium text-ink">{data.baseline.unit_cost ? money(data.baseline.unit_cost) : '—'}</span> ({data.baseline.basis}).{' '}
              {data.target_met ? 'At least one idea reaches 10%.' : 'No single idea reaches 10%.'}
            </p>
            {data.suggestions.length === 0 && <p className="text-ink-4">No ideas from your part history yet.</p>}
            {data.suggestions.length > 0 && (
              <ol className="divide-y divide-line border border-line rounded-md">
                {data.suggestions.map((s) => (
                  <li key={`${s.kind}-${s.rank}`} className="px-3 py-2 space-y-0.5">
                    <div className="flex items-baseline gap-2">
                      <span className="num text-ink-4 w-4 shrink-0">{s.rank}</span>
                      <span className="font-medium text-ink flex-1 min-w-0">{s.title}</span>
                      <span className={`num shrink-0 ${s.meets_target ? 'text-positive font-medium' : 'text-ink-3'}`}>
                        ~{Math.round(s.estimated_saving_pct * 100)}%
                        {s.estimated_saving_per_unit && ` (${money(s.estimated_saving_per_unit)}/unit)`}
                      </span>
                    </div>
                    <div className="pl-6 space-y-0.5">
                      <p className="text-ink-2">{s.rationale}</p>
                      {s.evidence.map((e) => (
                        <p key={e.text} className="text-ink-4">{e.text} · Source: {e.source}</p>
                      ))}
                      {s.assumption && <p className="text-warn">Assumption: {s.assumption}</p>}
                    </div>
                  </li>
                ))}
              </ol>
            )}
            {data.questions.length > 0 && (
              <div>
                <div className="eyebrow mb-1">Open questions</div>
                <ul className="list-disc pl-4 text-ink-2 space-y-0.5">
                  {data.questions.map((q) => <li key={q}>{q}</li>)}
                </ul>
              </div>
            )}
            <p className="text-[11.5px] text-ink-4">{data.disclaimer}</p>
          </div>
        )}
      </div>
    </Section>
  );
}

/** SCRUM-70: optional, clearly UNVERIFIED suppliers beyond the approved list. Never added to the AVL. */
function BeyondApprovedList({ rowId }: { rowId: number }) {
  const apiFetch = useApiClient();
  const [on, setOn] = useState(false);
  const { data, isFetching, error } = useQuery<SupplierResearch>({
    queryKey: ['supplier-research', rowId],
    enabled: on,
    staleTime: Infinity,
    queryFn: async () => {
      const res = await apiFetch(`/api/parts/supplier-research/${rowId}/`, { method: 'POST' });
      if (!res.ok) throw new Error('Supplier research failed');
      return res.json();
    },
  });
  return (
    <div className="border-t border-line px-3 py-2.5 text-[12px]">
      <label className="inline-flex items-center gap-2 text-[12px] font-normal text-ink-2 cursor-pointer">
        <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} className="accent-[var(--brand)]" />
        Look beyond approved list
        {on && isFetching && <Loader2 className="w-3 h-3 animate-spin text-ink-3" />}
      </label>
      {on && error && <p className="text-negative mt-1">{(error as Error).message}</p>}
      {on && data && (
        <div className="mt-2 border border-warn-line bg-warn-soft rounded-md">
          <div className="flex items-center gap-2 px-2.5 h-8 border-b border-warn-line">
            <Pill tone="warn" dot>Unverified</Pill>
            <span className="text-warn">Not on the approved list</span>
          </div>
          <div className="px-2.5 py-2 space-y-2">
            <p className="text-warn">{data.note}</p>
            {data.results.length === 0 && <p className="text-ink-4">No other suppliers found.</p>}
            {data.results.map((s) => (
              <div key={s.supplier} className="space-y-0.5">
                <p className="flex items-baseline gap-2">
                  <span className="font-medium text-ink">{s.supplier}</span>
                  {s.unit_price && <span className="num text-ink">{money(s.unit_price)}</span>}
                  {s.lead_time_days && <span className="num text-ink-3">{s.lead_time_days} days</span>}
                  <span className="ml-auto text-[11px] text-ink-3">{s.origin === 'web' ? 'web' : 'part history'}</span>
                </p>
                {s.risk_notes.map((n) => (
                  <p key={n} className="flex items-start gap-1.5 text-warn">
                    <AlertTriangle className="w-3 h-3 mt-[3px] shrink-0" strokeWidth={2} />
                    {n}
                  </p>
                ))}
                {s.sources.map((src) =>
                  src.startsWith('http') ? (
                    <a key={src} href={src} target="_blank" rel="noreferrer" className="block text-brand hover:underline truncate">
                      {src}
                    </a>
                  ) : (
                    <p key={src} className="text-ink-4">Source: {src}</p>
                  ),
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** One row's "why": matched parts and their cost sources, assumptions, and the supplier shortlist. */
function RowDetails({ r }: { r: QuickEstimateRow }) {
  const [callSheet, setCallSheet] = useState<number | null>(null);
  const [compare, setCompare] = useState<number | null>(null);
  const entered = toNum(r.row.entered_price);
  const matched = new Set(r.matches.map((m) => m.part_number));
  const rangeOnly = r.cost_range.similar_parts.filter((p) => !matched.has(p.part_number));
  const comparableCount = r.matches.length + rangeOnly.length;

  return (
    <div className="p-4 space-y-4">
      <AskOrbitPanel rowId={r.row_id} placeholder={`Ask Orbit about ${r.part_number || 'this part'}…`} />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="space-y-4 min-w-0">
          <ShouldCostBlock range={r.cost_range} entered={entered} />

          <Section label="Comparables" aside={<span className="num">{comparableCount} similar past part{comparableCount !== 1 ? 's' : ''}</span>}>
            {comparableCount === 0 ? (
              <p className="px-3 py-3 text-[12px] text-ink-4">None found.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-[12.5px]">
                  <thead className="bg-canvas">
                    <tr className="h-8">
                      <th className="eyebrow text-left font-medium px-3">Part</th>
                      <th className="eyebrow text-right font-medium px-3 w-16">Match</th>
                      <th className="eyebrow text-right font-medium px-3 w-24">Past cost</th>
                      <th className="eyebrow text-right font-medium px-3 w-24">Today</th>
                      <th className="w-20" />
                    </tr>
                  </thead>
                  <tbody>
                    {r.matches.map((m) => (
                      <tr key={m.part_id} className="border-t border-line align-top hover:bg-canvas">
                        <td className="px-3 py-2 min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-medium text-ink">{m.part_number}</span>
                            {m.cost.is_sample && <Pill tone="warn">Sample</Pill>}
                          </div>
                          {m.reasons.length > 0 && <p className="text-[11.5px] text-ink-3 mt-0.5">{m.reasons.join(' · ')}</p>}
                          <p className="text-[11.5px] text-ink-4">Source: {m.cost.source}</p>
                        </td>
                        <td className="px-3 py-2 text-right num text-ink-2">{Math.round(m.similarity * 100)}%</td>
                        <td className="px-3 py-2 text-right">
                          <div className="num text-ink-2">{money(m.cost.unit_cost)}</div>
                          {m.cost.model_year && <div className="num text-[11px] text-ink-4">{m.cost.model_year}</div>}
                        </td>
                        <td className="px-3 py-2 text-right num font-medium text-ink">{money(m.adjusted_unit_cost)}</td>
                        <td className="px-3 py-2 text-right">
                          <button onClick={() => setCompare(m.part_id)} className={TEXT_BTN}>Compare</button>
                        </td>
                      </tr>
                    ))}
                    {rangeOnly.map((p) => (
                      <tr key={p.part_number} className="border-t border-line align-top hover:bg-canvas">
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-1.5">
                            <span className="font-medium text-ink">{p.part_number}</span>
                            {p.is_sample && <Pill tone="warn">Sample</Pill>}
                          </div>
                          <p className="text-[11.5px] text-ink-4">Source: {p.source}</p>
                        </td>
                        <td className="px-3 py-2 text-right num text-ink-2">{Math.round(p.similarity * 100)}%</td>
                        <td className="px-3 py-2 text-right">
                          <div className="num text-ink-2">{money(p.unit_cost)}</div>
                          {p.model_year && <div className="num text-[11px] text-ink-4">{p.model_year}</div>}
                        </td>
                        <td className="px-3 py-2 text-right num text-ink-4">—</td>
                        <td />
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>

          <CostReduction rowId={r.row_id} />
        </div>

        <div className="space-y-4 min-w-0">
          <Section label="Lead time" aside={r.lead_time.is_bottleneck ? <Pill tone="warn" dot>Bottleneck</Pill> : undefined}>
            <div className="px-3 py-2.5 flex items-baseline gap-2 text-[12px]">
              <span className="num text-[15px] font-medium text-ink">{r.lead_time.days !== null ? `${r.lead_time.days} days` : 'No data'}</span>
              <span className="text-ink-3 min-w-0">{r.lead_time.source}</span>
            </div>
            {r.assumptions.length > 0 && (
              <div className="border-t border-line px-3 py-2.5">
                <div className="eyebrow mb-1.5">Assumptions</div>
                <ul className="space-y-1 text-[12px] leading-relaxed">
                  {r.assumptions.map((a) => <Note key={a} text={a} />)}
                </ul>
              </div>
            )}
          </Section>

          <Section label="Approved suppliers" aside={<span className="num">{r.shortlist.suppliers.length} on shortlist</span>}>
            {r.shortlist.suppliers.length === 0 && (
              <p className="px-3 py-2.5 text-[12px] text-ink-4">No approved supplier has done this before.</p>
            )}
            <ul className="divide-y divide-line">
              {r.shortlist.suppliers.map((s) => (
                <li key={s.supplier_id} className="px-3 py-2.5 text-[12px] space-y-1">
                  <div className="flex items-baseline gap-2">
                    <span className="font-medium text-ink text-[13px] flex-1 min-w-0 truncate">{s.supplier}</span>
                    {s.best_quote && <span className="num font-medium text-ink">{money(s.best_quote.unit_price)}</span>}
                    {s.best_quote?.lead_time_days && <span className="num text-ink-3">{s.best_quote.lead_time_days} days</span>}
                  </div>
                  {s.evidence.map((e) => (
                    <p key={e.text} className="text-ink-3" title={`Source: ${e.source}`}>{e.text}</p>
                  ))}
                  {(s.pros.length > 0 || s.cons.length > 0) && (
                    <ul className="space-y-0.5">
                      {s.pros.map((p) => (
                        <li key={p} className="flex gap-1.5 text-positive"><span className="w-2 shrink-0">+</span>{p}</li>
                      ))}
                      {s.cons.map((c) => (
                        <li key={c} className="flex gap-1.5 text-warn"><span className="w-2 shrink-0">−</span>{c}</li>
                      ))}
                    </ul>
                  )}
                  <button onClick={() => setCallSheet(s.supplier_id)} className={TEXT_BTN}>Call sheet</button>
                </li>
              ))}
            </ul>
            {r.shortlist.non_approved_left_out > 0 && (
              <p className="border-t border-line px-3 py-2 text-[11.5px] text-ink-4">
                {r.shortlist.non_approved_left_out} non-approved supplier(s) left out.
              </p>
            )}
            <BeyondApprovedList rowId={r.row_id} />
          </Section>
        </div>
      </div>

      {callSheet !== null && <CallSheetDialog rowId={r.row_id} supplierId={callSheet} onClose={() => setCallSheet(null)} />}
      {compare !== null && <CompareDialog rowId={r.row_id} partId={compare} onClose={() => setCompare(null)} />}
    </div>
  );
}

/** Thin slice: drop a STEP/PDF/STL → BOM → estimate per line → approved-supplier shortlist. */
export function QuickEstimateCard() {
  const apiFetch = useApiClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [projectId, setProjectId] = useState('');
  const [report, setReport] = useState<QuickEstimateReport | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const { data: projects = [] } = useQuery<Project[]>({
    queryKey: ['projects'],
    queryFn: async () => {
      const res = await apiFetch('/api/projects/');
      if (!res.ok) throw new Error("Couldn't load projects");
      return res.json();
    },
  });

  async function downloadStages(bomId: number) {
    const res = await apiFetch(`/api/parts/estimate/bom/${bomId}/stages.xlsx`);
    if (!res.ok) {
      setError('Export failed');
      return;
    }
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = `estimate_stages_bom_${bomId}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function refresh(bomId: number) {
    const res = await apiFetch(`/api/parts/quick-estimate/${bomId}/`);
    if (res.ok) setReport({ ...(await res.json()), elapsed_ms: undefined });
  }

  async function run(file: File) {
    setBusy(true);
    setError('');
    setReport(null);
    const body = new FormData();
    body.append('file', file);
    body.append('project_id', projectId);
    try {
      const res = await apiFetch('/api/parts/quick-estimate/', { method: 'POST', body });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail ?? 'Estimate failed');
      setReport(data);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const flags = report?.price_flags;
  const surprises = flags ? flags.far_below + flags.far_above : 0;
  const cp = report?.critical_path ?? null;

  return (
    <Panel
      eyebrow="Quick estimate"
      title="Estimate a STEP, PDF or STL"
      actions={
        <>
          <select value={projectId} onChange={(e) => setProjectId(e.target.value)} className={`${INPUT} max-w-[220px]`}>
            <option value="">Choose project…</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
          <input
            ref={inputRef}
            type="file"
            accept=".step,.stp,.pdf,.stl"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) run(file);
            }}
          />
          <Btn variant="primary" onClick={() => inputRef.current?.click()} disabled={busy || !projectId}>
            <Upload className="w-3.5 h-3.5" strokeWidth={2} />
            Upload file
          </Btn>
        </>
      }
    >
      {!report && !busy && !error && (
        <Empty
          icon={<Upload className="w-4 h-4" strokeWidth={1.75} />}
          title="Drop a STEP, PDF or STL: get its BOM, a cost per line and approved suppliers."
          body={projectId ? 'Each line gets a low / likely / high range and the past parts it came from.' : 'Choose a project, then upload a file.'}
        />
      )}

      {busy && (
        <p className="flex items-center gap-2 px-4 py-6 text-[13px] text-ink-3">
          <Loader2 className="w-4 h-4 animate-spin" /> Reading the file and estimating…
        </p>
      )}
      {error && <p className="px-4 py-3 text-[13px] text-negative border-b border-line">{error}</p>}

      {report && (
        <div>
          {report.uses_sample_data && (
            <div className="flex items-center gap-2 px-4 h-9 bg-warn-soft border-b border-warn-line text-[12.5px] text-warn">
              <Pill tone="warn" dot>Sample data</Pill>
              These estimates use sample data, not real costs.
            </div>
          )}
          {report.bom.error && <p className="px-4 py-2.5 text-[13px] text-negative border-b border-line">{report.bom.error}</p>}

          <div className="flex items-center gap-3 px-4 h-11 border-b border-line">
            <Link to={`/boms/${report.bom.id}`} className="text-[13px] font-medium text-ink hover:text-brand truncate">
              {report.bom.reference}
            </Link>
            <span className="text-[12.5px] text-ink-3 truncate">{report.bom.source_name}</span>
            {report.bom.review_count > 0 && <Pill tone="warn" dot>{report.bom.review_count} line(s) need review</Pill>}
            <div className="flex-1" />
            {report.elapsed_ms !== undefined && (
              <span className="num text-[12px] text-ink-4">{(report.elapsed_ms / 1000).toFixed(1)} s</span>
            )}
            <Link to={`/handoff/${report.bom.id}`} className={LINK_BTN}>Buyer workspace</Link>
            <Btn
              size="sm"
              onClick={() => downloadStages(report.bom.id)}
              title="Historical estimate → should-cost → supplier quotes, rebuilt from live data"
            >
              <Download className="w-3.5 h-3.5" /> Estimate stages (.xlsx)
            </Btn>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 divide-x divide-line border-b border-line">
            <Stat
              label="Estimated total"
              value={money(report.total.extended_cost)}
              sub={`${report.total.rows_estimated} of ${report.rows.length} lines estimated`}
            />
            <Stat
              label="Lines"
              value={report.rows.length}
              sub={report.total.rows_without_estimate > 0 ? `${report.total.rows_without_estimate} without an estimate` : 'All lines estimated'}
            />
            <div title={cp ? `${cp.summary}\n${cp.source}` : undefined} className="min-w-0">
              <Stat
                label="Critical path"
                value={cp ? `${cp.days} d` : '—'}
                tone={cp ? 'warn' : 'default'}
                sub={cp ? cp.summary : 'No lead-time data'}
              />
            </div>
            <div
              className="min-w-0"
              title={flags ? `Flagged when an entered price is more than ${Math.round(flags.margin * 100)}% outside the should-cost range` : undefined}
            >
              <Stat
                label="Price surprises"
                value={flags?.priced ? surprises : '—'}
                tone={surprises ? 'negative' : 'default'}
                sub={flags?.priced ? `${flags.far_below} far below · ${flags.far_above} far above · ${flags.priced} priced` : 'No entered prices yet'}
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[1080px] text-[13px]">
              <thead className="bg-canvas border-b border-line">
                <tr className="h-8">
                  <th className="eyebrow font-medium px-3 text-left w-12">#</th>
                  <th className="eyebrow font-medium px-3 text-left">Part</th>
                  <th className="eyebrow font-medium px-3 text-right w-14">Qty</th>
                  <th className="eyebrow font-medium px-3 text-right w-24">Unit est.</th>
                  <th className="eyebrow font-medium px-3 text-right w-24">Line total</th>
                  <th className="eyebrow font-medium px-3 text-right w-24">Lead time</th>
                  <th className="eyebrow font-medium px-3 text-right w-52" title="Similar-part history + material/process model; hover for the data">
                    Should-cost
                  </th>
                  <th className="eyebrow font-medium px-3 text-left w-36">Entered price</th>
                  <th className="eyebrow font-medium px-3 text-left w-24">Confidence</th>
                  <th className="eyebrow font-medium px-3 text-left w-44">Top approved supplier</th>
                </tr>
              </thead>
              <tbody>
                {report.rows.map((r) => {
                  const isOpen = open === r.row_id;
                  return (
                    <Fragment key={r.row_id}>
                      <tr
                        onClick={() => setOpen(isOpen ? null : r.row_id)}
                        className={`border-t border-line cursor-pointer transition-colors ${
                          isOpen ? 'bg-canvas' : r.lead_time.is_bottleneck ? 'bg-warn-soft/60 hover:bg-warn-soft' : 'hover:bg-canvas'
                        }`}
                      >
                        <td className="px-3 py-2 text-ink-4">
                          <span className="inline-flex items-center gap-1 num">
                            {isOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                            {r.line_no}
                          </span>
                        </td>
                        <td className="px-3 py-2 min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-medium text-ink whitespace-nowrap">{r.part_number || '(no part number)'}</span>
                            {r.row.needs_review && <AlertTriangle className="w-3.5 h-3.5 text-warn shrink-0" />}
                          </div>
                          <div className="text-[12px] text-ink-3 truncate max-w-[280px]">{r.description}</div>
                        </td>
                        <td className="px-3 py-2 text-right num text-ink-2" title={`Source: ${r.row.sources.quantity ?? '—'}`}>{r.quantity}</td>
                        <td className="px-3 py-2 text-right num text-ink-2">{r.estimate ? money(r.estimate.unit_cost) : '—'}</td>
                        <td className="px-3 py-2 text-right num font-medium text-ink">{r.estimate ? money(r.estimate.extended_cost) : '—'}</td>
                        <td className="px-3 py-2 text-right" title={r.lead_time.source}>
                          <div className={`num whitespace-nowrap ${r.lead_time.is_bottleneck ? 'font-medium text-warn' : 'text-ink-2'}`}>
                            {r.lead_time.days !== null ? `${r.lead_time.days} d` : '—'}
                            {r.lead_time.basis === 'similar_parts' && r.lead_time.days !== null && '*'}
                          </div>
                          {r.lead_time.is_bottleneck && <div className="text-[11px] text-warn">bottleneck</div>}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <RangeCell range={r.cost_range} entered={toNum(r.row.entered_price)} />
                          <PriceFlagBadge flag={r.price_flag} />
                        </td>
                        <td className="px-3 py-2">
                          <EnteredPriceInput
                            key={`${r.row_id}-${r.row.entered_price}-${r.row.entered_price_note}`}
                            rowId={r.row_id}
                            price={r.row.entered_price}
                            note={r.row.entered_price_note}
                            onSaved={() => refresh(report.bom.id)}
                          />
                        </td>
                        <td className="px-3 py-2">
                          <Pill tone={CONFIDENCE_TONE[r.confidence]} dot={r.confidence !== 'none'}>{r.confidence}</Pill>
                        </td>
                        <td className="px-3 py-2 text-[12.5px] text-ink-2 truncate max-w-[176px]">{r.shortlist.suppliers[0]?.supplier ?? '—'}</td>
                      </tr>
                      {isOpen && (
                        <tr className="border-t border-line bg-canvas">
                          <td colSpan={10} className="p-0">
                            <RowDetails r={r} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="px-4 py-2.5 border-t border-line text-[12px] text-ink-4">
            Click a line to see where each number came from, or to find a 10% cost reduction. * lead time from similar parts.
          </p>
          <div className="px-4 pb-4">
            <HandoffPanel bomId={report.bom.id} />
          </div>
        </div>
      )}
    </Panel>
  );
}
