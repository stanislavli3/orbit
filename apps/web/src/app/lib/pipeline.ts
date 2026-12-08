import type { Bom, RfqDraft } from '../../api/types';
import type { Tone } from '../components/shell/kit';
import type { Lens } from './lens';

/* ── Pipeline model ────────────────────────────────────────────────────────
 * Every parts list sits in exactly one stage between "drawing dropped in"
 * and "quote accepted". Each stage has an owner, so both teams can see whose
 * court a part is in. Shared by Home, the parts list and the buyer workspace. */

export type StageKey = 'extracting' | 'eng_review' | 'ready' | 'suppliers' | 'rfq_out' | 'quotes_in' | 'awarded' | 'failed';
export type Owner = 'orbit' | 'engineering' | 'purchasing';

export const STAGES: { key: Exclude<StageKey, 'failed'>; label: string; owner: Owner; tone: Tone }[] = [
  { key: 'extracting', label: 'Reading drawing', owner: 'orbit', tone: 'neutral' },
  { key: 'eng_review', label: 'Engineering check', owner: 'engineering', tone: 'warn' },
  { key: 'ready', label: 'Sent to purchasing', owner: 'purchasing', tone: 'brand' },
  { key: 'suppliers', label: 'Suppliers found', owner: 'purchasing', tone: 'brand' },
  { key: 'rfq_out', label: 'Quotes requested', owner: 'purchasing', tone: 'buy' },
  { key: 'quotes_in', label: 'Quotes in', owner: 'purchasing', tone: 'warn' },
  { key: 'awarded', label: 'Quote accepted', owner: 'purchasing', tone: 'positive' },
];

export const OWNER_LABEL: Record<Owner, string> = { orbit: 'Orbit', engineering: 'Engineering', purchasing: 'Purchasing' };

export function stageOf(bom: Bom, rfqs: RfqDraft[]): StageKey {
  if (bom.status === 'failed') return 'failed';
  if (bom.status === 'extracting') return 'extracting';
  if (bom.status === 'needs_review') return 'eng_review';
  const mine = rfqs.filter((r) => r.bom_id === bom.id);
  if (mine.length === 0) return bom.latest_run_id ? 'suppliers' : 'ready';
  const pricedRows = new Set(mine.filter((r) => r.quote != null).map((r) => r.bom_row));
  if (bom.rows.length > 0 && pricedRows.size >= bom.rows.length) return 'awarded';
  if (mine.some((r) => r.status === 'quoted' || r.status === 'needs_review' || r.quote != null)) return 'quotes_in';
  if (mine.every((r) => r.status === 'draft' || r.status === 'final')) return bom.latest_run_id ? 'suppliers' : 'ready';
  return 'rfq_out';
}

/** Where a parts list opens for each team: engineers edit it, buyers source it. */
export function bomHref(bomId: number, lens: Lens) {
  return lens === 'purchasing' ? `/handoff/${bomId}` : `/boms/${bomId}`;
}
