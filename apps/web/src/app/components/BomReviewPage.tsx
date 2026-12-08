import { Link, useNavigate, useParams } from 'react-router';
import { useRef, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, CheckCircle2, HelpCircle, Loader2, Send } from 'lucide-react';
import { AskOrbitPanel } from './AskOrbitPanel';
import { useApiClient } from '../../api/client';
import type { Bom, BomRow, QuickEstimateReport, RequiredField } from '../../api/types';
import { CostRangeCell, EnteredPriceInput, PriceFlagBadge, PriceFlagSummaryText } from './ShouldCostRange';
import { FlowSteps } from './FlowSteps';
import { Btn, PageHeader, Panel, Pill, type Tone } from './shell/kit';
import { useLens } from '../lib/lens';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip';

type EditableField =
  | 'part_number'
  | 'description'
  | 'material'
  | 'process'
  | 'quantity'
  | 'purchase_unit'
  | 'parts_per_unit'
  | 'spec'
  | 'revision';

/** Numeric cells: saved as numbers; an empty "Parts per pack" means one each. */
const NUMERIC_FIELDS = new Set<EditableField>(['quantity', 'parts_per_unit']);

/** Column header, what it means, and a concrete example (shown in the header tooltip). */
type ColumnHelp = { label: string; width: string; help: string; example?: string };

const FIELD_META: Record<EditableField, ColumnHelp & { numeric?: boolean }> = {
  description: {
    label: 'Part name',
    width: 'min-w-[170px]',
    help: 'What the part is, in plain words a supplier would understand.',
    example: 'Mounting bracket, Miniature figure',
  },
  part_number: {
    label: 'Part number',
    width: 'w-32',
    help: 'Your drawing or catalogue number, if the part has one. Suppliers quote against it.',
    example: 'ORB-1042',
  },
  quantity: {
    label: 'Qty per product',
    width: 'w-20',
    numeric: true,
    help: 'How many of this part go into one finished product. STL files have no quantity, so Orbit starts at 1.',
    example: 'A robot with 4 wheels → 4',
  },
  material: {
    label: 'Material',
    width: 'w-32',
    help: "What it's made of. Leave blank for parts you buy ready-made, like screws.",
    example: '6061-T6 aluminum, PLA, SLA resin',
  },
  process: {
    label: 'Process',
    width: 'w-32',
    help: "How it's made. Use \"purchased\" for parts you buy ready-made.",
    example: 'machined, 3D printed, sheet metal, purchased',
  },
  purchase_unit: {
    label: 'Sold as',
    width: 'w-28',
    help: 'What you actually order from the supplier. Leave blank if you buy each part on its own.',
    example: 'bottle of resin, 1 kg spool, pack of 100',
  },
  parts_per_unit: {
    label: 'Parts per pack',
    width: 'w-20',
    numeric: true,
    help: 'How many of this part one of those gives you. Blank means 1.',
    example: 'One resin bottle prints 40 minis → 40',
  },
  spec: {
    label: 'Spec / tolerance',
    width: 'w-32',
    help: 'Anything the supplier must meet: tolerance, finish or standard. Optional.',
    example: '±0.1 mm, anodized black, ISO 4762',
  },
  revision: {
    label: 'Rev',
    width: 'w-14',
    help: 'Drawing version, so suppliers quote the latest one. Optional.',
    example: 'B',
  },
};

/** Required before purchasing can source a line (mirrors backend bom_agent/readiness.py). */
const REQUIRED_PROMPT: Record<RequiredField, string> = {
  description: 'Add a part name',
  quantity: 'Set qty',
  material: 'Add material',
  process: 'Add process',
};

/** Optional cells show what blank means. */
const OPTIONAL_PLACEHOLDER: Partial<Record<EditableField, string>> = { purchase_unit: 'each', parts_per_unit: '1' };

/** Non-editable columns rendered per row. */
type DerivedColumn = 'to_buy' | 'cost' | 'price' | 'confidence';
type ColumnId = EditableField | DerivedColumn;

/**
 * Same columns for both lenses; only the order changes. Engineering reads
 * what the part is first; Purchasing reads quantity and cost first.
 */
const LENS_COLUMNS: Record<'engineering' | 'purchasing', ColumnId[]> = {
  engineering: [
    'description', 'part_number', 'quantity', 'material', 'process',
    'purchase_unit', 'parts_per_unit', 'to_buy', 'spec', 'revision', 'confidence', 'cost', 'price',
  ],
  purchasing: [
    'description', 'part_number', 'quantity', 'purchase_unit', 'parts_per_unit', 'to_buy',
    'cost', 'price', 'material', 'process', 'spec', 'revision', 'confidence',
  ],
};

const EMPHASIS: Record<'engineering' | 'purchasing', Set<ColumnId>> = {
  engineering: new Set<ColumnId>(['quantity', 'material', 'process', 'spec']),
  purchasing: new Set<ColumnId>(['to_buy', 'cost', 'price']),
};

const DERIVED_META: Record<DerivedColumn, ColumnHelp & { align?: 'right' }> = {
  to_buy: {
    label: 'To buy',
    width: 'w-32',
    help: "What purchasing orders: qty per product × how many you're building ÷ parts per pack, rounded up.",
    example: '2 × 50 robots ÷ 40 per bottle → 3 bottles',
  },
  cost: {
    label: 'Should-cost',
    width: 'w-36',
    align: 'right',
    help: "Orbit's estimate of a fair price for one part, from its material, process and size.",
  },
  price: {
    label: 'Entered price',
    width: 'w-32',
    help: 'A price you already have, from a prototype or an old quote. Orbit compares it with the should-cost.',
  },
  confidence: {
    label: 'Confidence',
    width: 'w-24',
    help: 'How sure Orbit is that it read this line right from the file. Editing a line marks it reviewed.',
  },
};

const STATUS: Record<Bom['status'], { label: string; tone: Tone }> = {
  extracting: { label: 'Reading file…', tone: 'brand' },
  needs_review: { label: 'Engineering check', tone: 'warn' },
  approved: { label: 'Sent to purchasing', tone: 'positive' },
  failed: { label: 'Failed', tone: 'negative' },
};

const linkBtn =
  'inline-flex items-center justify-center gap-2 h-8 px-3 rounded-md text-[13px] font-medium bg-surface text-ink border border-line hover:border-line-strong hover:bg-canvas shadow-xs transition-colors';

/** One cell: shows the value, saves on blur when it changed. Hover shows where the value came from. */
function EditableCell({
  row,
  field,
  onSave,
  inputRef,
}: {
  row: BomRow;
  field: EditableField;
  onSave: (value: string) => void;
  inputRef: (el: HTMLInputElement | null) => void;
}) {
  const original = String(row[field] ?? '');
  const [value, setValue] = useState(original);
  const required = (row.missing as string[]).includes(field);
  const assumedQty = field === 'quantity' && !row.edited && (row.sources.quantity ?? '').startsWith('assumed');
  // Pre-filled from a BOM run: highlighted until the engineer edits it (the source then says "edited by").
  const suggested = (row.sources[field] ?? '').startsWith('suggested');
  return (
    <input
      ref={inputRef}
      value={value}
      placeholder={required ? REQUIRED_PROMPT[field as RequiredField] : (OPTIONAL_PLACEHOLDER[field] ?? '')}
      title={row.sources[field] ? `Source: ${row.sources[field]}` : 'No source'}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => value !== original && onSave(value)}
      className={`w-full h-7 px-1.5 rounded-md border text-[12.5px] text-ink focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15 focus:outline-none ${
        required || assumedQty || suggested
          ? 'bg-warn-soft border-warn-line placeholder:text-warn'
          : 'bg-transparent border-transparent hover:border-line placeholder:text-ink-4'
      } ${FIELD_META[field].numeric ? 'num text-right' : ''} ${field === 'part_number' ? 'font-medium' : ''}`}
    />
  );
}

function HeaderLabel({ label, help, example }: { label: string; help: string; example?: string }) {
  return (
    <Tooltip delayDuration={150}>
      <TooltipTrigger asChild>
        <button
          type="button"
          className="inline-flex items-center gap-1 cursor-help uppercase tracking-[inherit] focus:outline-none focus-visible:text-ink"
        >
          {label}
          <HelpCircle className="size-3 opacity-50" aria-hidden="true" />
        </button>
      </TooltipTrigger>
      <TooltipContent
        side="bottom"
        sideOffset={6}
        className="max-w-[260px] bg-ink text-white text-left text-[12px] font-normal normal-case tracking-normal leading-snug px-3 py-2 [&_svg]:bg-ink [&_svg]:fill-ink"
      >
        <p className="font-semibold mb-0.5">{label}</p>
        <p className="text-white/85">{help}</p>
        {example && <p className="mt-1 text-white/60">e.g. {example}</p>}
      </TooltipContent>
    </Tooltip>
  );
}

/** What's left before the list can go to purchasing, with one click to each empty cell. */
function ReadinessPanel({ bom, onFocus }: { bom: Bom; onFocus: (rowId: number, field: EditableField) => void }) {
  const incomplete = bom.rows.filter((r) => r.missing.length > 0);
  const done = bom.rows.length - incomplete.length;
  const assumed = bom.rows.filter((r) => !r.edited && (r.sources.quantity ?? '').startsWith('assumed'));
  const ready = incomplete.length === 0;
  return (
    <Panel
      eyebrow="Engineering check"
      title={ready ? 'Ready for purchasing' : 'Fill in what purchasing needs'}
      actions={
        <Pill tone={ready ? 'positive' : 'warn'} dot>
          <span className="num">{done}</span>/<span className="num">{bom.rows.length}</span> lines complete
        </Pill>
      }
      bodyClassName="px-4 py-3 space-y-2"
    >
      <p className="text-[12px] text-ink-3">
        A buyer needs to know what each part is, how many, what it's made of and how it's made. Spec and revision are optional but
        help suppliers quote the right thing. If one bottle or pack makes many of a part, fill in Sold as and Parts per pack. Hover a column title for what it means and an example.
      </p>
      {incomplete.length > 0 && (
        <ul className="space-y-1.5">
          {incomplete.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-1.5 text-[12.5px]">
              <span className="text-ink-2 num w-14 shrink-0">Line {r.line_no}</span>
              <span className="text-ink truncate max-w-[220px]">{r.part_number || r.description || 'Unnamed part'}</span>
              {r.missing.map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => onFocus(r.id, f === 'description' ? 'description' : f)}
                  className="h-6 px-2 rounded-full border border-warn-line bg-warn-soft text-warn text-[11.5px] hover:brightness-95"
                >
                  {REQUIRED_PROMPT[f]}
                </button>
              ))}
            </li>
          ))}
        </ul>
      )}
      {assumed.length > 0 && (
        <p className="text-[12px] text-warn inline-flex items-center gap-1.5">
          <AlertTriangle className="size-3.5" />
          Quantity was assumed as 1 on {assumed.length === 1 ? 'one line' : `${assumed.length} lines`} (an STL file has no
          quantity). Set how many you need.
        </p>
      )}
    </Panel>
  );
}

export function BomReviewPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const apiFetch = useApiClient();
  const qc = useQueryClient();
  const queryKey = ['bom', id];
  const { lens } = useLens();
  const cellRefs = useRef(new Map<string, HTMLInputElement>());

  const { data: bom, isLoading, error } = useQuery<Bom>({
    queryKey,
    queryFn: async () => {
      const res = await apiFetch(`/api/bom/structured/${id}/`);
      if (!res.ok) throw new Error('Could not load this parts list.');
      return res.json();
    },
    refetchInterval: (q) => (q.state.data?.status === 'extracting' ? 2000 : false),
  });

  const saveRow = useMutation({
    mutationFn: async ({ rowId, field, value }: { rowId: number; field: EditableField; value: string }) => {
      const trimmed = value.trim();
      const parsed = NUMERIC_FIELDS.has(field) ? (trimmed === '' ? null : Number(trimmed)) : value;
      const res = await apiFetch(`/api/bom/structured/${id}/rows/${rowId}/`, {
        method: 'PATCH',
        body: JSON.stringify({ [field]: parsed }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        const first = Object.values(body as Record<string, string[]>)[0];
        throw new Error(Array.isArray(first) ? `${FIELD_META[field].label}: ${first[0]}` : 'Could not save that change.');
      }
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey });
      qc.invalidateQueries({ queryKey: ['bom-should-cost', id] });
    },
  });

  const saveBuild = useMutation({
    mutationFn: async (build_quantity: number) => {
      const res = await apiFetch(`/api/bom/structured/${id}/`, { method: 'PATCH', body: JSON.stringify({ build_quantity }) });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.detail ?? 'Could not save how many you are building.');
      }
    },
    onSettled: () => qc.invalidateQueries({ queryKey }),
  });

  const approve = useMutation({
    mutationFn: async () => {
      const res = await apiFetch(`/api/bom/structured/${id}/approve/`, { method: 'POST' });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error([body.detail ?? 'Could not send this to purchasing.', ...(body.lines ?? [])].join(' '));
      }
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey });
      qc.invalidateQueries({ queryKey: ['structured-boms'] });
    },
  });

  // SCRUM-73/74: should-cost range and price flags per line, from the quick-estimate report.
  const costKey = ['bom-should-cost', id];
  const { data: costs } = useQuery<QuickEstimateReport>({
    queryKey: costKey,
    queryFn: async () => {
      const res = await apiFetch(`/api/parts/quick-estimate/${id}/`);
      if (!res.ok) throw new Error('Could not load should-cost');
      return res.json();
    },
    enabled: !!bom,
  });
  const costByRow = new Map((costs?.rows ?? []).map((r) => [r.row_id, r]));

  const columns = LENS_COLUMNS[lens];
  const emphasis = EMPHASIS[lens];

  const focusCell = (rowId: number, field: EditableField) => {
    const el = cellRefs.current.get(`${rowId}:${field}`);
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el?.focus();
  };

  const header = (col: ColumnId) => {
    const meta = col in FIELD_META ? FIELD_META[col as EditableField] : DERIVED_META[col as DerivedColumn];
    const right = ('numeric' in meta && meta.numeric) || ('align' in meta && meta.align === 'right');
    const secondary = lens === 'engineering' && (col === 'cost' || col === 'price');
    return (
      <th
        key={col}
        className={`eyebrow font-medium px-2.5 whitespace-nowrap ${right ? 'text-right' : 'text-left'} ${meta.width} ${
          emphasis.has(col) ? 'text-ink!' : ''
        } ${secondary ? 'opacity-70' : ''}`}
      >
        <HeaderLabel label={meta.label} help={meta.help} example={meta.example} />
      </th>
    );
  };

  const cell = (row: BomRow, col: ColumnId): ReactNode => {
    if (col in FIELD_META) {
      const field = col as EditableField;
      return (
        <td key={col} className="px-1.5 py-1">
          <EditableCell
            key={`${row.id}-${String(row[field])}`}
            row={row}
            field={field}
            inputRef={(el) => {
              if (el) cellRefs.current.set(`${row.id}:${field}`, el);
              else cellRefs.current.delete(`${row.id}:${field}`);
            }}
            onSave={(value) => saveRow.mutate({ rowId: row.id, field, value })}
          />
          {field === 'description' && row.flags.length > 0 && (
            <p className="mt-0.5 px-1.5 text-[11px] leading-snug text-warn">{row.flags.join(' · ')}</p>
          )}
        </td>
      );
    }
    const cost = costByRow.get(row.id);
    const entered = row.entered_price != null && row.entered_price !== '' ? Number(row.entered_price) : null;
    switch (col as DerivedColumn) {
      case 'cost':
        return (
          <td key={col} className="px-2.5 py-1.5 text-right">
            {cost ? (
              <CostRangeCell range={cost.cost_range} bar marker={entered != null && Number.isFinite(entered) ? entered : null} />
            ) : (
              <span className="text-ink-4">—</span>
            )}
            <PriceFlagBadge flag={cost?.price_flag ?? null} />
          </td>
        );
      case 'price':
        return (
          <td key={col} className="px-2.5 py-1">
            <EnteredPriceInput
              key={`${row.id}-${row.entered_price}-${row.entered_price_note}`}
              rowId={row.id}
              price={row.entered_price}
              note={row.entered_price_note}
              onSaved={() => {
                qc.invalidateQueries({ queryKey });
                qc.invalidateQueries({ queryKey: costKey });
              }}
            />
          </td>
        );
      case 'confidence':
        return (
          <td key={col} className="px-2.5 py-2">
            {row.edited ? (
              <Pill tone="positive" dot>Reviewed</Pill>
            ) : (
              <span className={`num text-[12.5px] ${row.needs_review ? 'text-warn font-medium' : 'text-ink-3'}`}>
                {Math.round(row.confidence * 100)}%
              </span>
            )}
          </td>
        );
      case 'to_buy':
        return (
          <td key={col} className="px-2.5 py-2">
            <ToBuy row={row} />
          </td>
        );
    }
  };

  const status = bom ? STATUS[bom.status] : null;
  const mutationError = saveRow.error || saveBuild.error || approve.error;
  const canSend = !!bom && bom.status === 'needs_review' && bom.missing_count === 0;

  return (
    <div className="flex-1 min-w-0 flex flex-col h-full bg-canvas">
      <PageHeader
        eyebrow={
          <span className="inline-flex items-center gap-2">
            Parts list · engineering
            {status && <Pill tone={status.tone} dot>{status.label}</Pill>}
          </span>
        }
        title={bom ? `${bom.reference} · ${bom.source_name}` : 'Parts list'}
        subtitle={
          bom?.status === 'approved'
            ? 'Sent to purchasing. Buyers source these lines in the buyer workspace.'
            : 'Confirm what each part is (quantity, material, process), then send it to purchasing.'
        }
        actions={
          bom && (
            <>
              <Link to={`/handoff/${bom.id}`} className={linkBtn}>
                Open in Purchasing <ArrowRight className="size-3.5" />
              </Link>
              {bom.status === 'needs_review' && (
                <Btn
                  variant="primary"
                  onClick={() => approve.mutate()}
                  disabled={!canSend || approve.isPending}
                  title={canSend ? 'Approve and hand these lines to purchasing' : 'Fill in the highlighted fields first'}
                >
                  <Send className="size-3.5" />
                  Approve &amp; send to purchasing
                </Btn>
              )}
            </>
          )
        }
      />
      <div className="flex-1 overflow-y-auto px-8 py-6 space-y-4">
        {isLoading && <Loader2 className="size-4 animate-spin text-ink-3" />}
        {error && <p className="text-[13px] text-negative">{(error as Error).message}</p>}
        {mutationError && <p className="text-[13px] text-negative">{(mutationError as Error).message}</p>}

        {bom && (
          <>
            <FlowSteps bom={bom} />

            {bom.status === 'approved' && (
              <div className="flex flex-wrap items-center gap-3 rounded-lg border border-positive-line bg-positive-soft px-4 py-3 text-[13px]">
                <CheckCircle2 className="size-4 text-positive" />
                <span className="text-ink">
                  Sent to purchasing{bom.approved_at ? ` ${new Date(bom.approved_at).toLocaleDateString()}` : ''}. Changes you make
                  here still reach the buyer, so tell them if you change something.
                </span>
                <Btn size="sm" variant="primary" onClick={() => navigate(`/handoff/${bom.id}`)} className="ml-auto">
                  Open buyer workspace <ArrowRight className="size-3.5" />
                </Btn>
              </div>
            )}
            {lens === 'purchasing' && bom.status !== 'approved' && (
              <p className="text-[12.5px] text-ink-3">
                Engineering hasn't sent this list yet. You can look, but sourcing starts once they approve it.
              </p>
            )}

            {bom.status !== 'extracting' && <ReadinessPanel bom={bom} onFocus={focusCell} />}

            {(bom.review_count > 0 || bom.error || costs) && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px]">
                {bom.review_count > 0 && (
                  <span className="inline-flex items-center gap-1.5 text-warn">
                    <AlertTriangle className="size-3.5" />
                    <span className="num">{bom.review_count}</span> line{bom.review_count !== 1 ? 's' : ''} Orbit wasn't sure about:
                    check the note under the description
                  </span>
                )}
                {bom.error && <span className="text-negative">{bom.error}</span>}
                {costs && <PriceFlagSummaryText summary={costs.price_flags} />}
              </div>
            )}

            <BuildQuantity
              key={bom.build_quantity}
              value={bom.build_quantity}
              onSave={(n) => saveBuild.mutate(n)}
              saving={saveBuild.isPending}
            />

            <section className="bg-surface border border-line rounded-lg shadow-xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-[12.5px]">
                  <thead className="bg-canvas border-b border-line">
                    <tr className="h-8">
                      <th className="eyebrow font-medium px-3 text-left w-10">
                        <HeaderLabel label="#" help="The line's position in the file Orbit read." />
                      </th>
                      {columns.map(header)}
                    </tr>
                  </thead>
                  <tbody>
                    {bom.rows.map((row) => (
                      <tr
                        key={row.id}
                        className={`border-t border-line align-top ${row.needs_review ? 'bg-warn-soft/50' : 'hover:bg-canvas'}`}
                      >
                        <td className="px-3 py-2 num text-ink-4">{row.line_no}</td>
                        {columns.map((col) => cell(row, col))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
            <AskOrbitPanel bomId={bom.id} placeholder={`Ask Orbit about ${bom.reference}…`} />
            <p className="text-[12px] text-ink-4">Hover a value to see where it came from. Edited lines are marked reviewed.</p>
          </>
        )}
      </div>
    </div>
  );
}

/** Packs / bottles to order for the whole build, with the arithmetic underneath. */
function ToBuy({ row }: { row: BomRow }) {
  const per = row.parts_per_unit ?? 1;
  const unit = row.purchase_unit.trim();
  if (per <= 1 && !unit) {
    return <span className="num text-ink">{row.total_needed}</span>;
  }
  const made = row.units_to_buy * per;
  return (
    <div className="leading-tight">
      <span className="text-ink">
        <span className="num font-medium">{row.units_to_buy}</span> × {unit || 'unit'}
      </span>
      <p className="text-[11px] text-ink-4 num">
        need {row.total_needed}
        {per > 1 && ` · makes ${made}`}
      </p>
    </div>
  );
}

/** How many finished products this list builds; row quantities are per product. */
function BuildQuantity({ value, onSave, saving }: { value: number; onSave: (n: number) => void; saving: boolean }) {
  const [draft, setDraft] = useState(String(value));
  const commit = () => {
    const n = Number(draft);
    if (Number.isInteger(n) && n >= 1 && n !== value) onSave(n);
    else setDraft(String(value));
  };
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-line bg-surface px-4 py-2.5 text-[13px] shadow-xs">
      <label htmlFor="build-qty" className="font-medium text-ink">
        How many are we building?
      </label>
      <input
        id="build-qty"
        type="number"
        min={1}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        disabled={saving}
        className="num w-20 h-7 px-2 rounded-md border border-line bg-surface text-right text-ink focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15"
      />
      <span className="text-[12px] text-ink-3">
        finished products. Each line's qty is per product; <span className="text-ink-2">To buy</span> multiplies by this and
        divides by what one pack or bottle makes.
      </span>
    </div>
  );
}
