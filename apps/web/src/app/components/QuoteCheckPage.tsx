import { useMemo } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ClipboardCopy, Scale } from 'lucide-react';
import { toast } from 'sonner';
import { useApiClient } from '../../api/client';
import type { QuickEstimateReport, QuickEstimateRow, RfqDraft } from '../../api/types';
import { useLens } from '../lib/lens';
import { Btn, Empty, PageHeader, Panel, Pill, RangeBar, money, pct } from './shell/kit';

/** Pilot success bar from the GTM plan: the range should hold the real quote on 70% of parts. */
const TARGET_HIT_RATE = 0.7;

type QuoteSource = 'accepted' | 'reply' | 'entered';
const SOURCE_LABEL: Record<QuoteSource, string> = {
  accepted: 'Accepted quote',
  reply: 'Supplier reply',
  entered: 'Entered price',
};

type Checked = {
  row: QuickEstimateRow;
  low: number;
  likely: number;
  high: number;
  quote: number | null;
  supplier: string | null;
  source: QuoteSource | null;
  verdict: 'in' | 'above' | 'below' | 'none';
  vsLikely: number | null;
  overHigh: number; // $ per unit above the top of the range
};

function realQuote(row: QuickEstimateRow, rfqs: RfqDraft[]): Pick<Checked, 'quote' | 'supplier' | 'source'> {
  const mine = rfqs.filter((r) => r.bom_row === row.row_id && r.parsed_reply?.unit_price);
  const accepted = mine.find((r) => r.quote != null);
  if (accepted) return { quote: Number(accepted.parsed_reply.unit_price), supplier: accepted.supplier_name, source: 'accepted' };
  const replies = mine
    .filter((r) => r.status === 'quoted' || r.status === 'needs_review')
    .map((r) => ({ r, p: Number(r.parsed_reply.unit_price) }))
    .sort((a, b) => a.p - b.p);
  if (replies.length) return { quote: replies[0].p, supplier: replies[0].r.supplier_name, source: 'reply' };
  if (row.row.entered_price) return { quote: Number(row.row.entered_price), supplier: row.row.entered_price_note || null, source: 'entered' };
  return { quote: null, supplier: null, source: null };
}

function check(row: QuickEstimateRow, rfqs: RfqDraft[]): Checked {
  const low = Number(row.cost_range.low);
  const likely = Number(row.cost_range.likely);
  const high = Number(row.cost_range.high);
  const q = realQuote(row, rfqs);
  let verdict: Checked['verdict'] = 'none';
  if (q.quote != null) verdict = q.quote > high ? 'above' : q.quote < low ? 'below' : 'in';
  return {
    row,
    low,
    likely,
    high,
    ...q,
    verdict,
    vsLikely: q.quote != null && likely > 0 ? (q.quote - likely) / likely : null,
    overHigh: q.quote != null && q.quote > high ? q.quote - high : 0,
  };
}

function Verdict({ c }: { c: Checked }) {
  if (c.verdict === 'none') return <Pill>No quote yet</Pill>;
  if (c.verdict === 'in') return <Pill tone="positive" dot>In range</Pill>;
  const off = c.verdict === 'above' ? (c.quote! - c.high) / c.high : (c.low - c.quote!) / c.low;
  return (
    <Pill tone={c.verdict === 'above' ? 'negative' : 'warn'} dot>
      {c.verdict === 'above' ? 'Above' : 'Below'} by {pct(off)}
    </Pill>
  );
}

function hint(c: Checked, lens: 'engineering' | 'purchasing') {
  if (c.verdict === 'above')
    return lens === 'purchasing'
      ? `Ask ${c.supplier ?? 'the supplier'} for a cost breakdown; ${money(c.overHigh)}/unit over the top of the range.`
      : 'Check for a tolerance, finish or material call-out driving the price up.';
  if (c.verdict === 'below')
    return lens === 'purchasing'
      ? 'Unusually low: confirm material grade, quantity and what is included.'
      : 'Supplier may have quoted a different spec; confirm it matches the drawing.';
  return null;
}

export function QuoteCheckPage() {
  const { id } = useParams();
  const bomId = Number(id);
  const navigate = useNavigate();
  const apiFetch = useApiClient();
  const { lens } = useLens();

  const report = useQuery<QuickEstimateReport>({
    queryKey: ['quick-estimate', bomId],
    queryFn: async () => {
      const res = await apiFetch(`/api/parts/quick-estimate/${bomId}/`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
  });
  const rfqs = useQuery<RfqDraft[]>({
    queryKey: ['rfqs', 'bom', bomId],
    queryFn: async () => {
      const res = await apiFetch(`/api/bom/rfqs/?bom=${bomId}`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
  });

  const checked = useMemo(
    () => (report.data?.rows ?? []).map((r) => check(r, rfqs.data ?? [])),
    [report.data, rfqs.data],
  );
  const quoted = checked.filter((c) => c.quote != null);
  const inRange = quoted.filter((c) => c.verdict === 'in');
  const hitRate = quoted.length ? inRange.length / quoted.length : null;
  const quotedTotal = quoted.reduce((s, c) => s + c.quote! * c.row.quantity, 0);
  const likelyTotal = quoted.reduce((s, c) => s + c.likely * c.row.quantity, 0);
  const room = quoted.reduce((s, c) => s + c.overHigh * c.row.quantity, 0);
  const sorted = [...checked].sort((a, b) => {
    const rank = { above: 0, below: 1, in: 2, none: 3 } as const;
    return rank[a.verdict] - rank[b.verdict] || Math.abs(b.vsLikely ?? 0) - Math.abs(a.vsLikely ?? 0);
  });

  const copySummary = async () => {
    const ref = report.data?.bom.reference ?? `BOM ${bomId}`;
    const lines = [
      `Quote check: ${ref}`,
      `${inRange.length} of ${quoted.length} quoted parts landed inside Orbit's should-cost range (${pct(hitRate)}).`,
      `Quoted total ${money(quotedTotal)} vs should-cost ${money(likelyTotal)}.`,
      room > 0 ? `${money(room)} quoted above the top of the range: worth negotiating.` : '',
      '',
      ...sorted
        .filter((c) => c.verdict === 'above' || c.verdict === 'below')
        .map(
          (c) =>
            `- ${c.row.part_number || `Line ${c.row.line_no}`}: quoted ${money(c.quote)} vs range ${money(c.low)}–${money(c.high)} (${c.supplier ?? SOURCE_LABEL[c.source!]})`,
        ),
    ].filter((l, i, a) => l !== '' || a[i - 1] !== '');
    await navigator.clipboard.writeText(lines.join('\n'));
    toast.success('Summary copied');
  };

  const loading = report.isLoading || rfqs.isLoading;

  return (
    <div className="flex-1 h-full overflow-y-auto">
      <PageHeader
        eyebrow={
          <button onClick={() => navigate(`/boms/${bomId}`)} className="inline-flex items-center gap-1 hover:text-ink">
            <ArrowLeft size={11} /> {report.data?.bom.reference ?? 'Parts list'}
          </button>
        }
        title="Quote check"
        subtitle="Orbit's should-cost range next to the price you actually got, for every line. Quotes far outside the range are where a spec question or a negotiation is worth having."
        actions={
          <>
            <Btn variant="secondary" onClick={() => navigate(`/handoff/${bomId}`)}>
              Buyer handoff
            </Btn>
            <Btn variant="primary" onClick={copySummary} disabled={!quoted.length}>
              <ClipboardCopy size={14} /> Copy summary
            </Btn>
          </>
        }
      />

      <div className="px-8 py-6 space-y-5 max-w-[1440px]">
        <section className="bg-surface border border-line rounded-lg shadow-xs grid grid-cols-2 lg:grid-cols-4 divide-x divide-line">
          <div className="px-4 py-3.5">
            <div className="eyebrow">Range held the quote</div>
            <div className="mt-2 flex items-baseline gap-2">
              <span
                className={`text-[24px] leading-none font-semibold num tracking-[-0.02em] ${
                  hitRate == null ? 'text-ink' : hitRate >= TARGET_HIT_RATE ? 'text-positive' : 'text-warn'
                }`}
              >
                {loading ? '…' : pct(hitRate)}
              </span>
              <span className="text-[12px] text-ink-3 num">
                {inRange.length}/{quoted.length} parts
              </span>
            </div>
            <div className="mt-2.5 relative h-1 rounded-full bg-fill">
              <div
                className={`absolute inset-y-0 left-0 rounded-full ${hitRate != null && hitRate >= TARGET_HIT_RATE ? 'bg-positive' : 'bg-warn'}`}
                style={{ width: `${(hitRate ?? 0) * 100}%` }}
              />
              <div className="absolute -top-1 -bottom-1 w-px bg-ink" style={{ left: `${TARGET_HIT_RATE * 100}%` }} title="Pilot target: 70%" />
            </div>
            <div className="mt-1.5 text-[11px] text-ink-4">Pilot target {pct(TARGET_HIT_RATE)}</div>
          </div>
          <div className="px-4 py-3.5">
            <div className="eyebrow">Quoted total</div>
            <div className="mt-2 text-[24px] leading-none font-semibold num tracking-[-0.02em] text-ink">{loading ? '…' : money(quotedTotal, { compact: true })}</div>
            <div className="mt-1.5 text-[12px] text-ink-3 num">
              vs {money(likelyTotal, { compact: true })} should-cost
              {likelyTotal > 0 && (
                <span className={quotedTotal > likelyTotal ? 'text-negative' : 'text-positive'}>
                  {' '}
                  ({quotedTotal >= likelyTotal ? '+' : ''}
                  {pct((quotedTotal - likelyTotal) / likelyTotal, 1)})
                </span>
              )}
            </div>
          </div>
          <div className="px-4 py-3.5">
            <div className="eyebrow">Room to negotiate</div>
            <div className={`mt-2 text-[24px] leading-none font-semibold num tracking-[-0.02em] ${room > 0 ? 'text-buy' : 'text-ink'}`}>
              {loading ? '…' : money(room, { compact: true })}
            </div>
            <div className="mt-1.5 text-[12px] text-ink-3">quoted above the top of the range</div>
          </div>
          <div className="px-4 py-3.5">
            <div className="eyebrow">Not quoted yet</div>
            <div className="mt-2 text-[24px] leading-none font-semibold num tracking-[-0.02em] text-ink">{loading ? '…' : checked.length - quoted.length}</div>
            <div className="mt-1.5 text-[12px] text-ink-3">of {checked.length} lines</div>
          </div>
        </section>

        {report.data?.uses_sample_data && (
          <div className="flex items-center gap-2 text-[12.5px] text-warn bg-warn-soft border border-warn-line rounded-md px-3 h-9">
            <Pill tone="warn">Sample data</Pill>
            Some ranges use Orbit's sample rates, not your own history. Import past quotes to tighten them.
          </div>
        )}

        <Panel
          eyebrow="Lines"
          title="Estimate vs. quote"
          actions={
            <span className="flex items-center gap-3 text-[11px] text-ink-4">
              <span className="flex items-center gap-1.5"><span className="w-3 h-1.5 rounded-full bg-brand/25" /> range</span>
              <span className="flex items-center gap-1.5"><span className="w-[2px] h-3 bg-brand" /> likely</span>
              <span className="flex items-center gap-1.5"><span className="size-2 rotate-45 bg-positive" /> quote</span>
            </span>
          }
          bodyClassName="overflow-x-auto"
        >
          {loading ? (
            <div className="p-4 space-y-2">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-11 rounded-md bg-fill animate-pulse" />
              ))}
            </div>
          ) : report.isError ? (
            <Empty title="Couldn't load the estimate" body="The parts list may still be extracting. Try again in a moment." />
          ) : checked.length === 0 ? (
            <Empty icon={<Scale size={16} />} title="No lines to check" />
          ) : (
            <table className="w-full text-[13px]">
              <thead>
                <tr className="bg-canvas">
                  <th className="eyebrow font-medium text-left h-8 px-4">Part</th>
                  <th className="eyebrow font-medium text-right h-8 px-3">Qty</th>
                  <th className="eyebrow font-medium text-right h-8 px-3">Should-cost</th>
                  <th className="eyebrow font-medium text-left h-8 px-3 w-[190px]" />
                  <th className="eyebrow font-medium text-right h-8 px-3">Quote</th>
                  <th className="eyebrow font-medium text-right h-8 px-3">vs likely</th>
                  <th className="eyebrow font-medium text-left h-8 px-4">Read</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((c) => {
                  const h = hint(c, lens);
                  return (
                    <tr key={c.row.row_id} className="border-t border-line align-top">
                      <td className="px-4 py-2.5 max-w-[280px]">
                        <div className="font-mono text-[12.5px] text-ink">{c.row.part_number || `Line ${c.row.line_no}`}</div>
                        <div className="text-[12px] text-ink-3 truncate">{c.row.description}</div>
                      </td>
                      <td className="px-3 py-2.5 text-right num text-ink-2">{c.row.quantity}</td>
                      <td className="px-3 py-2.5 text-right num whitespace-nowrap">
                        <div className="text-ink">{money(c.likely)}</div>
                        <div className="text-[11.5px] text-ink-4">
                          {money(c.low)}–{money(c.high)}
                        </div>
                      </td>
                      <td className="px-3 py-3.5">
                        <RangeBar low={c.low} likely={c.likely} high={c.high} marker={c.quote} width={170} />
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        {c.quote != null ? (
                          <>
                            <div className="num text-ink font-medium">{money(c.quote)}</div>
                            <div className="text-[11.5px] text-ink-4 truncate max-w-[150px] ml-auto" title={c.supplier ?? ''}>
                              {c.supplier ?? SOURCE_LABEL[c.source!]}
                            </div>
                          </>
                        ) : (
                          <span className="text-ink-4">—</span>
                        )}
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right num ${
                          c.vsLikely == null ? 'text-ink-4' : c.verdict === 'in' ? 'text-ink-2' : c.verdict === 'above' ? 'text-negative' : 'text-warn'
                        }`}
                      >
                        {c.vsLikely == null ? '—' : `${c.vsLikely >= 0 ? '+' : ''}${pct(c.vsLikely)}`}
                      </td>
                      <td className="px-4 py-2.5 max-w-[320px]">
                        <Verdict c={c} />
                        {h && <div className="text-[12px] text-ink-3 mt-1 leading-snug">{h}</div>}
                        {c.source && c.source !== 'accepted' && (
                          <div className="text-[11px] text-ink-4 mt-1">{SOURCE_LABEL[c.source]}</div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Panel>

        <p className="text-[11.5px] text-ink-4 max-w-[760px] leading-relaxed">
          The range comes from {report.data?.rows[0]?.cost_range.basis === 'history + model' ? 'your own past parts plus' : ''} Orbit's
          material and process model. The quote is the accepted supplier quote when there is one, otherwise the lowest supplier reply,
          otherwise a price someone entered on the parts list.
        </p>
      </div>
    </div>
  );
}
