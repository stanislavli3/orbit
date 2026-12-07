import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Loader2, Printer } from 'lucide-react';
import { useApiClient } from '../../api/client';
import type { BomHandoff } from '../../api/types';
import { GalvanicFlags } from './GalvanicFlags';
import { Btn, PageHeader, Pill, Stat, money } from './shell/kit';

const usd = (v: string) => money(v, { cents: true });

/** Read-only buyer view of a BOM (SCRUM-69). No edit controls; printable. */
export function BuyerHandoffPage() {
  const { bomId } = useParams();
  const apiFetch = useApiClient();
  const [harsh, setHarsh] = useState(false);
  const { data, isLoading, error } = useQuery<BomHandoff>({
    queryKey: ['bom-handoff', bomId, harsh],
    queryFn: async () => {
      const res = await apiFetch(`/api/bom/structured/${bomId}/handoff/${harsh ? '?environment=harsh' : ''}`);
      if (!res.ok) throw new Error('Could not load the handoff view.');
      return res.json();
    },
  });

  return (
    <div className="flex-1 flex flex-col h-full bg-canvas print:bg-surface">
      <PageHeader
        eyebrow="Buyer handoff · read-only"
        title={data ? `${data.bom.reference} · ${data.bom.source_name}` : 'BOM'}
        actions={
          <div className="flex items-center gap-3 print:hidden">
            <label className="inline-flex items-center gap-1.5 text-[12.5px] text-ink-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={harsh}
                onChange={(e) => setHarsh(e.target.checked)}
                className="size-3.5 accent-brand"
              />
              Harsh environment
            </label>
            <Btn onClick={() => window.print()}>
              <Printer className="size-3.5" /> Print
            </Btn>
          </div>
        }
      />
      <div className="flex-1 overflow-y-auto print:overflow-visible">
        <div className="max-w-6xl px-8 py-6 space-y-4">
          {isLoading && <Loader2 className="size-4 animate-spin text-ink-3" />}
          {error && <p className="text-[13px] text-negative">{(error as Error).message}</p>}
          {data && (
            <>
              <section className="bg-surface border border-line rounded-lg shadow-xs">
                <div className="grid grid-cols-4 divide-x divide-line">
                  <Stat label="Lines" value={data.lines.length} />
                  <Stat label="Estimated build cost" value={<span className="text-[20px]">{money(data.total.low)} – {money(data.total.high)}</span>} />
                  <Stat label="Open questions" value={data.open_question_count} tone={data.open_question_count ? 'warn' : 'default'} />
                  <Stat label="Material-pair flags" value={data.galvanic.flags.length} tone={data.galvanic.flags.length ? 'warn' : 'default'} />
                </div>
                <p className="border-t border-line px-4 py-2.5 text-[12px] text-ink-3">
                  {data.note}
                  {data.uses_sample_data ? ' Includes sample history data.' : ''}
                </p>
              </section>

              {data.lines.map((l) => (
                <section key={l.row_id} className="bg-surface border border-line rounded-lg shadow-xs break-inside-avoid">
                  <div className="flex items-center gap-3 px-4 h-11 border-b border-line">
                    <span className="num text-[12px] text-ink-4">#{l.line_no}</span>
                    <span className="text-[13px] font-semibold text-ink">{l.part_number || '(no part number)'}</span>
                    <span className="text-[13px] text-ink-2 truncate">{l.description}</span>
                    <span className="flex-1" />
                    <span className="text-[12px] text-ink-3">
                      Qty <span className="num font-medium text-ink">{l.quantity}</span>
                    </span>
                  </div>
                  <div className="p-4 space-y-4">
                    <p className="text-[13px] text-ink-2 leading-relaxed">
                      {l.explanation}
                      {l.explanation_source === 'claude' && <span className="ml-1 text-[11px] text-ink-4">(worded by Claude)</span>}
                    </p>
                    <div className="grid grid-cols-3 gap-6 text-[12.5px] text-ink-2">
                      <div className="space-y-1">
                        <div className="eyebrow">Unit cost range</div>
                        <div className="num font-medium text-ink">{usd(l.cost.low)} – {usd(l.cost.high)}</div>
                        <div className="text-[12px] text-ink-3">
                          Should-cost <span className="num">{usd(l.cost.should_cost.expected)}</span> ({l.cost.should_cost.confidence})
                          {l.cost.historical ? <> · history <span className="num">{usd(l.cost.historical.unit_cost)}</span></> : ' · no history'}
                        </div>
                      </div>
                      <div className="space-y-1">
                        <div className="eyebrow">Approved supplier</div>
                        {l.supplier ? (
                          <>
                            <div className="text-ink">
                              {l.supplier.supplier}
                              {l.supplier.best_quote && <> · quoted <span className="num font-medium">{usd(l.supplier.best_quote.unit_price)}</span></>}
                              {l.supplier.best_quote?.lead_time_days ? <span className="num">, {l.supplier.best_quote.lead_time_days} days</span> : ''}
                            </div>
                            {l.alternates.length > 0 && <div className="text-[12px] text-ink-3">Alternates: {l.alternates.join(', ')}</div>}
                          </>
                        ) : <span className="text-ink-4">None on the approved list yet</span>}
                      </div>
                      <div className="space-y-1">
                        <div className="eyebrow flex items-center gap-1.5">
                          Open questions
                          <Pill tone={l.open_questions.length ? 'warn' : 'neutral'}><span className="num">{l.open_questions.length}</span></Pill>
                        </div>
                        {l.open_questions.length === 0 ? <span className="text-ink-4">None</span> : (
                          <ul className="list-disc ml-4 space-y-0.5">{l.open_questions.map((q) => <li key={q}>{q}</li>)}</ul>
                        )}
                      </div>
                    </div>
                  </div>
                </section>
              ))}

              <GalvanicFlags report={data.galvanic} />
              <p className="text-[12px] print:hidden">
                <Link to={`/boms/${data.bom.id}`} className="inline-flex items-center gap-1 text-ink-3 hover:text-ink">
                  <ArrowLeft className="size-3.5" /> Back to BOM review
                </Link>
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
