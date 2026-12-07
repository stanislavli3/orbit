import { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useApiClient } from '../../api/client';
import type { CostRange, PriceFlag, PriceFlagSummary } from '../../api/types';
import { RangeBar, money } from './shell/kit';

/**
 * SCRUM-73: "likely $X ($low–$high)" with the data behind it on hover.
 * With `bar`, the low/likely/high spread is drawn on one axis, and `marker`
 * (an entered or quoted price) lands on the same axis.
 */
export function CostRangeCell({
  range,
  bar = false,
  marker,
}: {
  range: CostRange;
  bar?: boolean;
  marker?: number | null;
}) {
  const title = [range.method, ...range.similar_parts.map((p) => `${p.part_number} $${p.unit_cost} · ${p.source}`), ...range.rates].join('\n');
  const low = Number(range.low);
  const likely = Number(range.likely);
  const high = Number(range.high);
  const drawable = bar && [low, likely, high].every(Number.isFinite);
  return (
    <span title={title} className="inline-flex flex-col items-end gap-1 whitespace-nowrap">
      <span className="num text-[12.5px] leading-none">
        <span className="font-medium text-ink">{money(range.likely)}</span>
        <span className="text-ink-4"> · {money(range.low)}–{money(range.high)}</span>
      </span>
      {drawable && <RangeBar low={low} likely={likely} high={high} marker={marker} width={128} />}
    </span>
  );
}

/** The data behind the range, for expanded row details. */
export function CostRangeDetails({ range }: { range: CostRange }) {
  return (
    <div className="space-y-1">
      <p className="eyebrow">Should-cost basis</p>
      <p className="num text-ink">
        Low {money(range.low)} · likely <span className="font-medium">{money(range.likely)}</span> · high {money(range.high)}
      </p>
      <p className="text-ink-2">{range.method}</p>
      {range.similar_parts.map((p) => (
        <p key={p.part_number} className="num text-ink-3">
          {p.part_number} · {money(p.unit_cost)} · {Math.round(p.similarity * 100)}% similar · Source: {p.source}
        </p>
      ))}
      <ul className="space-y-0.5">
        {range.rates.map((b) => (
          <li key={b} className={b.startsWith('⚠') ? 'text-warn' : 'text-ink-3'}>{b}</li>
        ))}
      </ul>
    </div>
  );
}

export function PriceFlagBadge({ flag }: { flag: PriceFlag | null }) {
  if (!flag || flag.level === 'ok') return null;
  const below = flag.level === 'far_below';
  return (
    <p className={`mt-1 flex items-start justify-end gap-1 text-[11px] leading-snug text-right whitespace-normal ${below ? 'text-negative' : 'text-warn'}`}>
      <AlertTriangle className="size-3 mt-px shrink-0" />
      {flag.message}
    </p>
  );
}

export function PriceFlagSummaryText({ summary }: { summary: PriceFlagSummary }) {
  const n = summary.far_below + summary.far_above;
  if (!summary.priced) return null;
  return (
    <span
      className={`num ${n ? 'text-negative' : 'text-ink-3'}`}
      title={`Flagged when an entered price is more than ${Math.round(summary.margin * 100)}% outside the should-cost range`}
    >
      {n} price surprise{n !== 1 ? 's' : ''} ({summary.far_below} far below, {summary.far_above} far above) of {summary.priced} priced
    </span>
  );
}

const fieldCls =
  'h-7 bg-surface border border-line rounded-md px-2 text-[12px] text-ink placeholder:text-ink-4 hover:border-line-strong focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15';

/** SCRUM-74: editable prototype / entered unit price for one BOM line. */
export function EnteredPriceInput({
  rowId, price, note, onSaved,
}: { rowId: number; price: string | null; note: string; onSaved: () => void }) {
  const apiFetch = useApiClient();
  const [value, setValue] = useState(price ?? '');
  const [source, setSource] = useState(note);
  const [error, setError] = useState('');

  async function save() {
    if (value === (price ?? '') && source === note) return;
    setError('');
    const res = await apiFetch(`/api/parts/rows/${rowId}/price/`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entered_price: value === '' ? null : value, entered_price_note: source }),
    });
    if (!res.ok) {
      setError((await res.json()).detail ?? 'Could not save');
      return;
    }
    onSaved();
  }

  return (
    <div className="flex flex-col gap-1" onClick={(e) => e.stopPropagation()}>
      <input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={save}
        placeholder="$ entered"
        inputMode="decimal"
        className={`${fieldCls} w-24 num text-right`}
      />
      <input
        value={source}
        onChange={(e) => setSource(e.target.value)}
        onBlur={save}
        placeholder="source, e.g. Amazon"
        className={`${fieldCls} w-28 h-6 text-[11px] text-ink-3`}
      />
      {error && <span className="text-[11px] text-negative">{error}</span>}
    </div>
  );
}
