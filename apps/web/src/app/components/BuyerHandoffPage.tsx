import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, CheckCircle2, FileText, Loader2, Lock, Printer, Search } from 'lucide-react';
import { useApiClient } from '../../api/client';
import type { Bom, BomHandoff, BomResearchRun, RfqDraft } from '../../api/types';
import { BomLivePanel } from './BomLivePanel';
import { BomQuestionsPanel } from './BomQuestionsPanel';
import { BomResultsPanel } from './BomResultsPanel';
import { FlowSteps, useBomRfqs } from './FlowSteps';
import { GalvanicFlags } from './GalvanicFlags';
import { RfqEditor } from './RfqEditor';
import { RfqList, RfqLoopPanel, RfqReviewQueue, STATUS_TONE } from './RfqLoop';
import { Btn, PageHeader, Panel, Pill, Stat, money } from './shell/kit';
import { stageOf } from '../lib/pipeline';

const usd = (v: string) => money(v, { cents: true });

const linkBtn =
  'inline-flex items-center justify-center gap-2 h-8 px-3 rounded-md text-[13px] font-medium bg-surface text-ink border border-line hover:border-line-strong hover:bg-canvas shadow-xs transition-colors';

/**
 * Step 1 for the buyer: research suppliers for exactly the lines engineering
 * approved. Starting a run uses Claude web research (billed, a few cents a part).
 */
function SupplierResearch({ bom }: { bom: Bom }) {
  const apiFetch = useApiClient();
  const qc = useQueryClient();
  const [questionsRunId, setQuestionsRunId] = useState<number | null>(null);
  const [liveRun, setLiveRun] = useState<BomResearchRun | null>(null);
  const runId = bom.latest_run_id;

  const { data: run } = useQuery<BomResearchRun>({
    queryKey: ['bom-run', runId],
    queryFn: async () => {
      const res = await apiFetch(`/api/bom/runs/${runId}/`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    enabled: runId != null,
    refetchInterval: (q) => {
      const st = (q.state.data as BomResearchRun | undefined)?.status;
      return st === 'researching' || st === 'generating_report' ? 3000 : false;
    },
  });

  const create = useMutation({
    mutationFn: async () => {
      const res = await apiFetch('/api/bom/runs/', {
        method: 'POST',
        body: JSON.stringify({ bom_id: bom.id }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.detail ?? 'Could not start supplier research.');
      return body as BomResearchRun;
    },
    onSuccess: (created) => {
      qc.invalidateQueries({ queryKey: ['bom', String(bom.id)] });
      setQuestionsRunId(created.id);
    },
  });

  const locked = bom.status !== 'approved';
  const awaitingStart = run?.status === 'gathering_inputs';

  return (
    <div id="find-suppliers" className="scroll-mt-4">
      <Panel
        eyebrow="Step 1"
        title="Find suppliers"
        actions={
          run && (
            <Link to={`/bom/${run.id}`} className="text-[12px] text-ink-3 hover:text-ink inline-flex items-center gap-1">
              Full research page <ArrowRight className="size-3" />
            </Link>
          )
        }
        bodyClassName="p-4 space-y-3"
      >
        {!run || awaitingStart ? (
          <div className="flex flex-wrap items-center gap-3">
            <Btn
              variant="primary"
              disabled={locked || create.isPending}
              onClick={() => (awaitingStart && run ? setQuestionsRunId(run.id) : create.mutate())}
            >
              {create.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Search className="size-3.5" />}
              {awaitingStart
                ? 'Finish setting up research'
                : `Find suppliers for ${bom.rows.length} part${bom.rows.length === 1 ? '' : 's'}`}
            </Btn>
            <span className="text-[12px] text-ink-3">
              {locked
                ? 'Available once engineering approves the parts list.'
                : 'Orbit searches the web for suppliers, prices, pack sizes, lead times and buy links for each line. Uses Claude research: a few cents per part.'}
            </span>
            {create.error && <p className="w-full text-[12px] text-negative">{(create.error as Error).message}</p>}
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3 text-[12px] text-ink-3">
              <span>
                {run.bom == null
                  ? `From engineering's BOM run #${run.id}; no need to run it again.`
                  : `From supplier research run #${run.id}.`}
              </span>
              <span className="flex-1" />
              <Btn size="sm" disabled={locked || create.isPending} onClick={() => create.mutate()}>
                {create.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Search className="size-3.5" />}
                Find more suppliers
              </Btn>
              <span>New Claude research: a few cents per part.</span>
              {create.error && <p className="w-full text-negative">{(create.error as Error).message}</p>}
            </div>
            <BomResultsPanel runs={[run]} selectedRun={run} selectedRunId={run.id} onSelectRun={() => {}} />
          </>
        )}

        {questionsRunId !== null && (
          <BomQuestionsPanel
            runId={questionsRunId}
            onClose={() => setQuestionsRunId(null)}
            onDraftEmail={() => {}}
            onComplete={(started) => {
              setQuestionsRunId(null);
              setLiveRun(started);
              qc.invalidateQueries({ queryKey: ['bom-run', started.id] });
            }}
          />
        )}
        {liveRun && <BomLivePanel runId={liveRun.id} initialRun={liveRun} onClose={() => setLiveRun(null)} />}
      </Panel>
    </div>
  );
}

const RFQ_STATUS_LABEL: Partial<Record<RfqDraft['status'], string>> = {
  draft: 'Draft, not requested',
  final: 'Draft, not requested',
  send_failed: 'Draft, not requested',
  sent: 'Requested, waiting for reply',
  escalated: 'No reply yet',
  info_requested: 'Supplier asked a question',
  quoted: 'Quote received',
  needs_review: 'Quote needs review',
  declined: 'Supplier declined',
};

/**
 * One line telling the buyer what to do next, from the same stage as the
 * progress bar, with a button that does it.
 */
function NextStep({
  bom,
  rfqs,
  onRequestQuote,
  pending,
}: {
  bom: Bom;
  rfqs: RfqDraft[];
  onRequestQuote: (rowId: number) => void;
  pending: boolean;
}) {
  const stage = stageOf(bom, rfqs);
  const withRfq = new Set(rfqs.map((r) => r.bom_row));
  const nextRow = bom.rows.find((r) => !withRfq.has(r.id)) ?? bom.rows[0];
  const sent = rfqs.filter((r) => !['draft', 'final', 'send_failed'].includes(r.status)).length;

  let title: string;
  let body: string;
  let action: ReactNode = null;
  if (stage === 'ready') {
    title = 'Next: find suppliers';
    body =
      'Orbit looks up suppliers, prices and lead times for each line. Or skip straight to requesting a quote from a supplier you already use.';
    action = (
      <Btn
        variant="primary"
        size="sm"
        onClick={() => document.getElementById('find-suppliers')?.scrollIntoView({ behavior: 'smooth' })}
      >
        <Search className="size-3.5" /> Go to Find suppliers
      </Btn>
    );
  } else if (stage === 'suppliers') {
    title = 'Next: request quotes';
    body =
      "For each line, click Request quote. Orbit drafts the email with the part details and the best supplier it found; copy it into your own email, send it, then click Mark requested.";
    action = nextRow && (
      <Btn variant="primary" size="sm" disabled={pending} onClick={() => onRequestQuote(nextRow.id)}>
        <FileText className="size-3.5" /> Request quote for line {nextRow.line_no}
      </Btn>
    );
  } else if (stage === 'rfq_out') {
    title = 'Waiting on suppliers';
    body = `${sent} quote${sent === 1 ? '' : 's'} requested. When a supplier answers, click Quote received on that line and enter their price. Lines without a request still need one.`;
    action = nextRow && !withRfq.has(nextRow.id) && (
      <Btn size="sm" disabled={pending} onClick={() => onRequestQuote(nextRow.id)}>
        <FileText className="size-3.5" /> Request quote for line {nextRow.line_no}
      </Btn>
    );
  } else if (stage === 'quotes_in') {
    title = 'Next: review the quotes';
    body = 'Suppliers have replied. Log a quote on each line, then use Quote check to compare prices with the should-cost.';
    action = (
      <Link to={`/boms/${bom.id}/quote-check`} className={linkBtn}>
        Open Quote check <ArrowRight className="size-3.5" />
      </Link>
    );
  } else if (stage === 'awarded') {
    title = 'Every line has an accepted quote';
    body = 'Sourcing is done for this parts list.';
  } else {
    return null;
  }

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-brand/30 bg-brand/5 px-4 py-3">
      {stage === 'awarded' ? <CheckCircle2 className="size-4 text-positive" /> : <ArrowRight className="size-4 text-brand" />}
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-semibold text-ink">{title}</p>
        <p className="text-[12.5px] text-ink-2">{body}</p>
      </div>
      {action}
    </div>
  );
}

/** Buyer workspace (SCRUM-69): what engineering approved, then research → RFQ → quote. */
export function BuyerHandoffPage() {
  const { bomId } = useParams();
  const navigate = useNavigate();
  const apiFetch = useApiClient();
  const [rfq, setRfq] = useState<RfqDraft | null>(null);
  const { data, isLoading, error } = useQuery<BomHandoff>({
    queryKey: ['bom-handoff', bomId],
    queryFn: async () => {
      // The project's "harsh environment" setting decides how strict the metal-pair check is.
      const res = await apiFetch(`/api/bom/structured/${bomId}/handoff/`);
      if (!res.ok) throw new Error('Could not load the buyer workspace.');
      return res.json();
    },
    staleTime: 5 * 60_000, // the handoff can call Claude for wording; don't refetch on every visit
  });
  const { data: bom } = useQuery<Bom>({
    queryKey: ['bom', bomId],
    queryFn: async () => {
      const res = await apiFetch(`/api/bom/structured/${bomId}/`);
      if (!res.ok) throw new Error('Could not load this parts list.');
      return res.json();
    },
  });

  const { data: rfqs = [] } = useBomRfqs(bom?.id);
  const latestRfq = (rowId: number) =>
    rfqs.filter((r) => r.bom_row === rowId).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  const showRfq = (r: RfqDraft) => {
    setRfq(r);
    requestAnimationFrame(() =>
      document.getElementById(`rfq-${r.bom_row}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
    );
  };
  // Reopen this line's request if there is one, otherwise draft a new one.
  const requestQuote = (rowId: number) => {
    const existing = latestRfq(rowId);
    if (existing) showRfq(existing);
    else draftRfq.mutate(rowId);
  };

  const draftRfq = useMutation({
    mutationFn: async (rowId: number) => {
      const res = await apiFetch(`/api/bom/structured/${bomId}/rows/${rowId}/rfq/`, { method: 'POST' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.detail ?? 'Could not draft an RFQ for that line.');
      return body as RfqDraft;
    },
    onSuccess: showRfq,
  });

  const approved = bom?.status === 'approved';

  return (
    <div className="flex-1 min-w-0 flex flex-col h-full bg-canvas print:bg-surface">
      <PageHeader
        eyebrow={
          <span className="inline-flex items-center gap-2">
            Buyer workspace · purchasing
            {bom && (
              <Pill tone={approved ? 'positive' : 'warn'} dot>
                {approved ? 'Approved by engineering' : 'Waiting on engineering'}
              </Pill>
            )}
          </span>
        }
        title={data ? `${data.bom.reference} · ${data.bom.source_name}` : 'Parts list'}
        subtitle="Engineering's validated lines. Find suppliers, request quotes, then check them against the should-cost."
        actions={
          <div className="flex items-center gap-2 print:hidden">
            <Link to={`/boms/${bomId}/quote-check`} className={linkBtn}>
              Quote check
            </Link>
            <Btn onClick={() => window.print()}>
              <Printer className="size-3.5" /> Print
            </Btn>
            <Btn variant="ghost" onClick={() => navigate(`/boms/${bomId}`)}>
              Open in Engineering
            </Btn>
          </div>
        }
      />
      <div className="flex-1 overflow-y-auto print:overflow-visible">
        <div className="max-w-[1440px] px-8 py-6 space-y-4">
          {isLoading && <Loader2 className="size-4 animate-spin text-ink-3" />}
          {error && <p className="text-[13px] text-negative">{(error as Error).message}</p>}
          {bom && (
            <div className="print:hidden space-y-4">
              <FlowSteps bom={bom} />
              {approved && <NextStep bom={bom} rfqs={rfqs} onRequestQuote={requestQuote} pending={draftRfq.isPending} />}
              {!approved && (
                <div className="flex flex-wrap items-center gap-3 rounded-lg border border-warn-line bg-warn-soft px-4 py-3 text-[13px]">
                  <Lock className="size-4 text-warn" />
                  <span className="text-ink">
                    Engineering hasn't approved this parts list yet
                    {bom.missing_count > 0
                      ? ` (${bom.missing_count} line${bom.missing_count === 1 ? '' : 's'} still missing data)`
                      : ''}
                    . Sourcing and RFQs unlock once they send it.
                  </span>
                  <Link to={`/boms/${bom.id}`} className="ml-auto text-[12.5px] font-medium text-ink underline">
                    View engineering list
                  </Link>
                </div>
              )}
              <RfqReviewQueue />
              <SupplierResearch bom={bom} />
            </div>
          )}
          {data && (
            <>
              <div className="pt-2 print:hidden">
                <h2 className="eyebrow">Step 2 · Request quotes</h2>
                <p className="mt-1 text-[12.5px] text-ink-3">
                  On each line: Request quote → copy the drafted email and send it yourself → Mark requested → Quote received when they reply.
                </p>
              </div>
              <section className="bg-surface border border-line rounded-lg shadow-xs">
                <div className="grid grid-cols-4 divide-x divide-line">
                  <Stat label="Lines" value={data.lines.length} />
                  <Stat
                    label="Estimated build cost"
                    value={
                      <span className="text-[20px]">
                        {money(data.total.low)} – {money(data.total.high)}
                      </span>
                    }
                  />
                  <Stat
                    label="Open questions"
                    value={data.open_question_count}
                    tone={data.open_question_count ? 'warn' : 'default'}
                  />
                  <Stat
                    label="Material-pair flags"
                    value={data.galvanic.flags.length}
                    tone={data.galvanic.flags.length ? 'warn' : 'default'}
                  />
                </div>
                <p className="border-t border-line px-4 py-2.5 text-[12px] text-ink-3">
                  {data.note}
                  {data.uses_sample_data ? ' Includes sample history data.' : ''}
                </p>
              </section>

              {data.lines.map((l) => (
                <section key={l.row_id} className="bg-surface border border-line rounded-lg shadow-xs break-inside-avoid">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2 min-h-11 border-b border-line">
                    <span className="num text-[12px] text-ink-4">#{l.line_no}</span>
                    <span className="text-[13px] font-semibold text-ink">{l.part_number || '(no part number)'}</span>
                    <span className="text-[13px] text-ink-2 truncate min-w-0 flex-1">{l.description}</span>
                    <span
                      className="text-[12px] text-ink-3"
                      title={`${l.quantity} per product × products built = ${l.total_needed} parts${
                        (l.parts_per_unit ?? 1) > 1 ? `; one ${l.purchase_unit || 'unit'} makes ${l.parts_per_unit}` : ''
                      }`}
                    >
                      {(l.parts_per_unit ?? 1) > 1 || l.purchase_unit ? (
                        <>
                          Buy <span className="num font-medium text-ink">{l.units_to_buy}</span> × {l.purchase_unit || 'unit'}
                          <span className="text-ink-4">
                            {' '}
                            (<span className="num">{l.total_needed}</span> parts)
                          </span>
                        </>
                      ) : (
                        <>
                          Need <span className="num font-medium text-ink">{l.total_needed}</span>
                        </>
                      )}
                    </span>
                    {latestRfq(l.row_id) && (
                      <Pill tone={STATUS_TONE[latestRfq(l.row_id).status] ?? 'neutral'} dot>
                        {RFQ_STATUS_LABEL[latestRfq(l.row_id).status] ?? latestRfq(l.row_id).status}
                      </Pill>
                    )}
                    <Btn
                      size="sm"
                      variant={latestRfq(l.row_id) ? 'secondary' : 'primary'}
                      className="print:hidden"
                      onClick={() => requestQuote(l.row_id)}
                      disabled={!approved || draftRfq.isPending}
                      title={
                        approved
                          ? 'Ask a supplier for a price on this line'
                          : 'Available once engineering approves the parts list'
                      }
                    >
                      <FileText className="size-3.5" /> {latestRfq(l.row_id) ? 'Open request' : 'Request quote'}
                    </Btn>
                  </div>
                  <div className="p-4 space-y-4">
                    <p className="text-[13px] text-ink-2 leading-relaxed">
                      {l.explanation}
                      {l.explanation_source === 'claude' && (
                        <span className="ml-1 text-[11px] text-ink-4">(worded by Claude)</span>
                      )}
                    </p>
                    <div className="grid grid-cols-3 gap-6 text-[12.5px] text-ink-2">
                      <div className="space-y-1">
                        <div className="eyebrow">Unit cost range</div>
                        <div className="num font-medium text-ink">
                          {usd(l.cost.low)} – {usd(l.cost.high)}
                        </div>
                        <div className="text-[12px] text-ink-3">
                          Should-cost <span className="num">{usd(l.cost.should_cost.expected)}</span> (
                          {l.cost.should_cost.confidence})
                          {l.cost.historical ? (
                            <>
                              {' '}
                              · history <span className="num">{usd(l.cost.historical.unit_cost)}</span>
                            </>
                          ) : (
                            ' · no history'
                          )}
                        </div>
                      </div>
                      <div className="space-y-1">
                        <div className="eyebrow">Approved supplier</div>
                        {l.supplier ? (
                          <>
                            <div className="text-ink">
                              {l.supplier.supplier}
                              {l.supplier.best_quote && (
                                <>
                                  {' '}
                                  · quoted <span className="num font-medium">{usd(l.supplier.best_quote.unit_price)}</span>
                                </>
                              )}
                              {l.supplier.best_quote?.lead_time_days ? (
                                <span className="num">, {l.supplier.best_quote.lead_time_days} days</span>
                              ) : (
                                ''
                              )}
                            </div>
                            {l.alternates.length > 0 && (
                              <div className="text-[12px] text-ink-3">Alternates: {l.alternates.join(', ')}</div>
                            )}
                          </>
                        ) : (
                          <span className="text-ink-4">None on the approved list yet</span>
                        )}
                      </div>
                      <div className="space-y-1">
                        <div className="eyebrow flex items-center gap-1.5">
                          Open questions
                          <Pill tone={l.open_questions.length ? 'warn' : 'neutral'}>
                            <span className="num">{l.open_questions.length}</span>
                          </Pill>
                        </div>
                        {l.open_questions.length === 0 ? (
                          <span className="text-ink-4">None</span>
                        ) : (
                          <ul className="list-disc ml-4 space-y-0.5">
                            {l.open_questions.map((q) => (
                              <li key={q}>{q}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                  </div>
                  {rfq && rfq.bom_row === l.row_id && (
                    <div id={`rfq-${l.row_id}`} className="border-t border-line bg-canvas p-4 space-y-4 print:hidden scroll-mt-4">
                      <RfqEditor key={rfq.id} rfq={rfq} onChange={setRfq} />
                      <RfqLoopPanel rfq={rfq} onChange={setRfq} />
                    </div>
                  )}
                </section>
              ))}

              {draftRfq.error && <p className="text-[13px] text-negative">{(draftRfq.error as Error).message}</p>}
              <div className="print:hidden">
                <RfqList bomId={data.bom.id} onOpen={showRfq} />
              </div>

              <GalvanicFlags report={data.galvanic} />
              <p className="text-[12px] print:hidden">
                <Link to={`/boms/${data.bom.id}`} className="inline-flex items-center gap-1 text-ink-3 hover:text-ink">
                  <ArrowLeft className="size-3.5" /> Engineering parts list
                </Link>
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
