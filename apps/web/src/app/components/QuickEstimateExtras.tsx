import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Printer } from 'lucide-react';
import { useApiClient } from '../../api/client';
import type { CallSheet, HandoffStepKey, HandoffSummary, HandoffTimeline, PartComparison } from '../../api/types';
import { Dialog, DialogContent, DialogTitle } from './ui/dialog';
import { Btn, Pill } from './shell/kit';

function useJson<T>(key: unknown[], path: string | null) {
  const apiFetch = useApiClient();
  return useQuery<T>({
    queryKey: key,
    enabled: path !== null,
    queryFn: async () => {
      const res = await apiFetch(path!);
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail ?? 'Request failed');
      return data;
    },
  });
}

/** Opens the rendered sheet alone in a new window and prints it. */
function printNode(node: HTMLElement | null, title: string) {
  const w = window.open('', '_blank');
  if (!w || !node) return;
  w.document.title = title;
  w.document.body.style.fontFamily = 'system-ui, sans-serif';
  w.document.body.style.fontSize = '12px';
  w.document.body.innerHTML = node.innerHTML;
  w.print();
}

const SELECT =
  'h-7 px-2 bg-surface border border-line rounded-md text-[12px] text-ink hover:border-line-strong focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15';

/** SCRUM-71: what to say and ask when phoning a shortlisted supplier about one BOM line. */
export function CallSheetDialog({ rowId, supplierId, onClose }: { rowId: number; supplierId: number; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const { data, error, isLoading } = useJson<CallSheet>(
    ['call-sheet', rowId, supplierId],
    `/api/parts/call-sheet/?row_id=${rowId}&supplier_id=${supplierId}`,
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogTitle className="text-[15px] font-semibold text-ink">Call sheet</DialogTitle>
        {isLoading && <Loader2 className="w-4 h-4 animate-spin text-ink-3" />}
        {error && <p className="text-[13px] text-negative">{(error as Error).message}</p>}
        {data && (
          <>
            <div ref={ref} className="text-[13px] text-ink space-y-4">
              <div>
                <h2 className="text-[15px] font-semibold tracking-normal">{data.supplier.name}</h2>
                <p className="text-ink-2">Contact: {data.supplier.contact_email}</p>
                <p className="text-[12px] text-ink-3">
                  {data.supplier.approval}
                  {data.supplier.certifications && ` · ${data.supplier.certifications}`}
                </p>
              </div>
              <div>
                <h3 className="eyebrow mb-1">Part ({data.bom_reference} line {data.line_no})</h3>
                <p className="text-ink-2">{data.part_summary}</p>
              </div>
              <div>
                <h3 className="eyebrow mb-1.5">Quote-critical specs</h3>
                <table className="w-full text-[12.5px] border border-line rounded-md">
                  <tbody>
                    {data.specs.map((s) => (
                      <tr key={s.label} className="border-t border-line first:border-t-0">
                        <td className="px-2.5 py-1.5 text-ink-3 w-40">{s.label}</td>
                        <td className={`px-2.5 py-1.5 ${s.value === 'Confirm on call' ? 'text-warn font-medium' : 'text-ink'}`}>{s.value}</td>
                        <td className="px-2.5 py-1.5 text-ink-4">{s.source}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div>
                <h3 className="eyebrow mb-1">Volume and timing</h3>
                <p className="num text-ink-2">
                  {data.volume_and_timing.quantity} per build · needed by: {data.volume_and_timing.needed_by}
                  {data.volume_and_timing.last_quote && ` · last quote ${data.volume_and_timing.last_quote}`}
                  {data.volume_and_timing.last_lead_time_days && `, ${data.volume_and_timing.last_lead_time_days} days`}
                </p>
              </div>
              <div>
                <h3 className="eyebrow mb-1">Questions to ask</h3>
                <ol className="list-decimal pl-5 space-y-1 text-ink-2">
                  {data.questions.map((q) => <li key={q}>{q}</li>)}
                </ol>
              </div>
              {(data.pros.length > 0 || data.cons.length > 0) && (
                <div className="text-[12.5px] space-y-0.5">
                  {data.pros.map((p) => <p key={p} className="text-positive">+ {p}</p>)}
                  {data.cons.map((c) => <p key={c} className="text-warn">− {c}</p>)}
                </div>
              )}
            </div>
            <Btn
              variant="primary"
              className="self-start"
              onClick={() => printNode(ref.current, `Call sheet — ${data.supplier.name}`)}
            >
              <Printer className="w-3.5 h-3.5" /> Print
            </Btn>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** SCRUM-53: the current BOM line next to a prior-program part. */
export function CompareDialog({ rowId, partId, onClose }: { rowId: number; partId: number; onClose: () => void }) {
  const { data, error, isLoading } = useJson<PartComparison>(
    ['compare', rowId, partId],
    `/api/parts/compare/?row_id=${rowId}&b=${partId}`,
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogTitle className="text-[15px] font-semibold text-ink">Compare with past part</DialogTitle>
        {isLoading && <Loader2 className="w-4 h-4 animate-spin text-ink-3" />}
        {error && <p className="text-[13px] text-negative">{(error as Error).message}</p>}
        {data && (
          <div className="border border-line rounded-md overflow-hidden">
            <table className="w-full text-[12.5px] text-ink">
              <thead className="bg-canvas">
                <tr className="h-8">
                  <th className="px-3 text-left w-36" />
                  <th className="eyebrow font-medium px-3 text-left">Current (BOM line)</th>
                  <th className="eyebrow font-medium px-3 text-left">
                    Past part ·{' '}
                    <a href={data.right.link} target="_blank" rel="noreferrer" className="normal-case tracking-normal text-brand hover:underline">
                      source
                    </a>
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.key} className={`border-t border-line ${r.same ? 'bg-positive-soft' : ''}`}>
                    <td className="px-3 py-1.5 text-ink-3">{r.label}</td>
                    <td className="px-3 py-1.5" title={data.left.sources[r.key] ? `Source: ${data.left.sources[r.key]}` : ''}>
                      {r.left || '—'}
                    </td>
                    <td className="px-3 py-1.5" title={data.right.sources[r.key] ? `Source: ${data.right.sources[r.key]}` : ''}>
                      {r.right || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

const hours = (h: number | null) => (h === null ? '—' : h >= 48 ? `${(h / 24).toFixed(1)} d` : `${h} h`);

/** SCRUM-75: when each CAD-to-quote step happened, per part, with manual dates and CSV export. */
export function HandoffPanel({ bomId }: { bomId: number }) {
  const apiFetch = useApiClient();
  const queryClient = useQueryClient();
  const { data } = useJson<HandoffTimeline>(['handoff', bomId], `/api/parts/handoff/bom/${bomId}/`);
  const { data: summary } = useJson<HandoffSummary>(['handoff-summary'], '/api/parts/handoff/summary/');
  const [step, setStep] = useState<HandoffStepKey>('quote_accepted');
  const [part, setPart] = useState('');
  const [day, setDay] = useState('');
  const [error, setError] = useState('');

  async function save() {
    setError('');
    const res = await apiFetch(`/api/parts/handoff/bom/${bomId}/`, {
      method: 'POST',
      body: JSON.stringify({ step, date: day, part_number: part }),
    });
    const body = await res.json();
    if (!res.ok) return setError(body.detail ?? 'Could not save');
    queryClient.setQueryData(['handoff', bomId], body);
    queryClient.invalidateQueries({ queryKey: ['handoff-summary'] });
  }

  async function exportCsv() {
    const res = await apiFetch(`/api/parts/handoff/bom/${bomId}/?export=csv`);
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = `${data?.reference ?? 'bom'}-handoff.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (!data) return null;
  return (
    <section className="bg-surface border border-line rounded-lg text-[12.5px] text-ink overflow-hidden">
      <div className="flex items-center gap-3 px-3 h-10 border-b border-line">
        <h3 className="text-[13px] font-semibold">CAD-to-quote time</h3>
        <span className="num text-ink-3">BOM total {hours(data.total_hours)}</span>
        {data.slowest_step && (
          <Pill tone="warn" dot>
            Slowest: {data.slowest_step.label} ({hours(data.slowest_step.median_hours)})
          </Pill>
        )}
        {summary?.median_total_hours != null && (
          <span className="num text-ink-3">Median across {summary.parts_timed} parts: {hours(summary.median_total_hours)}</span>
        )}
        <div className="flex-1" />
        <Btn size="sm" variant="ghost" onClick={exportCsv}>Export CSV</Btn>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead className="bg-canvas">
            <tr className="h-8">
              <th className="eyebrow font-medium px-3 text-left">Part</th>
              {data.steps.map((s) => <th key={s.key} className="eyebrow font-medium px-3 text-left">{s.label}</th>)}
              <th className="eyebrow font-medium px-3 text-right">Elapsed</th>
              <th className="eyebrow font-medium px-3 text-left">Slowest step</th>
            </tr>
          </thead>
          <tbody>
            {data.parts.map((p) => (
              <tr key={p.part_number} className="h-9 border-t border-line hover:bg-canvas">
                <td className="px-3 font-medium">{p.part_number}</td>
                {data.steps.map((s) => (
                  <td key={s.key} className="px-3 num text-ink-2" title={p.manual.includes(s.key) ? 'Set by hand' : 'Recorded by Orbit'}>
                    {p.steps[s.key] ? new Date(p.steps[s.key]!).toLocaleDateString() : '—'}
                    {p.manual.includes(s.key) && '*'}
                  </td>
                ))}
                <td className="px-3 text-right num font-medium">{hours(p.total_hours)}</td>
                <td className="px-3 text-ink-3">{p.slowest ? `${p.slowest.label} (${hours(p.slowest.hours)})` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center gap-2 px-3 py-2 border-t border-line bg-canvas flex-wrap">
        <span className="text-ink-3">Set a date:</span>
        <select value={step} onChange={(e) => setStep(e.target.value as HandoffStepKey)} className={SELECT}>
          {data.steps.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>
        <select value={part} onChange={(e) => setPart(e.target.value)} className={SELECT}>
          <option value="">Whole BOM</option>
          {data.parts.map((p) => <option key={p.part_number} value={p.part_number}>{p.part_number}</option>)}
        </select>
        <input type="date" value={day} onChange={(e) => setDay(e.target.value)} className={SELECT} />
        <Btn size="sm" variant="primary" onClick={save} disabled={!day}>Save</Btn>
        {error && <span className="text-negative">{error}</span>}
        <span className="ml-auto text-ink-4">* set by hand</span>
      </div>
    </section>
  );
}
