import { Link, useParams } from 'react-router';
import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, FileText, HelpCircle, Loader2, ShieldCheck } from 'lucide-react';
import { AskOrbitPanel } from './AskOrbitPanel';
import { useApiClient } from '../../api/client';
import type { Bom, BomCompliance, BomRow, ComplianceLine, ComplianceStatus, QuickEstimateReport, RfqDraft } from '../../api/types';
import { CostRangeCell, EnteredPriceInput, PriceFlagBadge, PriceFlagSummaryText } from './ShouldCostRange';
import { RfqList, RfqLoopPanel, RfqReviewQueue } from './RfqLoop';
import { Btn, PageHeader, Panel, Pill, type Tone } from './shell/kit';
import { useLens } from '../lib/lens';

type EditableField = 'part_number' | 'description' | 'material' | 'process' | 'quantity' | 'spec' | 'revision';

const FIELD_META: Record<EditableField, { label: string; width: string; numeric?: boolean }> = {
  part_number: { label: 'Part number', width: 'w-36' },
  description: { label: 'Description', width: 'min-w-[200px]' },
  material: { label: 'Material', width: 'w-32' },
  process: { label: 'Process', width: 'w-32' },
  quantity: { label: 'Qty', width: 'w-16', numeric: true },
  spec: { label: 'Spec / tolerance', width: 'w-32' },
  revision: { label: 'Rev', width: 'w-14' },
};

/** Non-editable columns rendered per row. */
type DerivedColumn = 'cost' | 'price' | 'confidence' | 'compliance';
type ColumnId = EditableField | DerivedColumn;

/**
 * Same columns for both lenses; only the order changes. Engineering reads
 * material, process and flags first; Purchasing reads should-cost, entered
 * price and quantity first.
 */
const LENS_COLUMNS: Record<'engineering' | 'purchasing', ColumnId[]> = {
  engineering: ['part_number', 'description', 'material', 'process', 'quantity', 'spec', 'revision', 'cost', 'price', 'confidence', 'compliance'],
  purchasing: ['part_number', 'description', 'quantity', 'cost', 'price', 'material', 'process', 'spec', 'revision', 'confidence', 'compliance'],
};

const EMPHASIS: Record<'engineering' | 'purchasing', Set<ColumnId>> = {
  engineering: new Set<ColumnId>(['material', 'process', 'spec', 'compliance']),
  purchasing: new Set<ColumnId>(['quantity', 'cost', 'price']),
};

const DERIVED_META: Record<DerivedColumn, { label: string; width: string; align?: 'right' }> = {
  cost: { label: 'Should-cost', width: 'w-44', align: 'right' },
  price: { label: 'Entered price', width: 'w-32' },
  confidence: { label: 'Confidence', width: 'w-24' },
  compliance: { label: 'Compliance', width: 'w-28' },
};

const STATUS: Record<Bom['status'], { label: string; tone: Tone }> = {
  extracting: { label: 'Extracting…', tone: 'brand' },
  needs_review: { label: 'Needs review', tone: 'warn' },
  approved: { label: 'Approved', tone: 'positive' },
  failed: { label: 'Failed', tone: 'negative' },
};

const linkBtn =
  'inline-flex items-center justify-center gap-2 h-8 px-3 rounded-md text-[13px] font-medium bg-surface text-ink border border-line hover:border-line-strong hover:bg-canvas shadow-xs transition-colors';

const inputCls =
  'w-full h-8 bg-surface border border-line rounded-md px-2.5 text-[13px] text-ink placeholder:text-ink-4 hover:border-line-strong focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15';

/** One cell: shows the value, saves on blur when it changed. Hover shows where the value came from. */
function EditableCell({ row, field, onSave }: { row: BomRow; field: EditableField; onSave: (value: string) => void }) {
  const original = String(row[field] ?? '');
  const [value, setValue] = useState(original);
  return (
    <input
      value={value}
      title={row.sources[field] ? `Source: ${row.sources[field]}` : 'No source'}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => value !== original && onSave(value)}
      className={`w-full h-7 bg-transparent px-1.5 rounded-md border border-transparent text-[12.5px] text-ink hover:border-line focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15 focus:outline-none ${
        FIELD_META[field].numeric ? 'num text-right' : ''
      } ${field === 'part_number' ? 'font-medium' : ''}`}
    />
  );
}

export function BomReviewPage() {
  const { id } = useParams();
  const apiFetch = useApiClient();
  const qc = useQueryClient();
  const queryKey = ['bom', id];
  const { lens } = useLens();

  const { data: bom, isLoading, error } = useQuery<Bom>({
    queryKey,
    queryFn: async () => {
      const res = await apiFetch(`/api/bom/structured/${id}/`);
      if (!res.ok) throw new Error('Could not load this BOM.');
      return res.json();
    },
    refetchInterval: (q) => (q.state.data?.status === 'extracting' ? 2000 : false),
  });

  // SCRUM-38: re-run whenever the BOM (and so its rows) changes.
  const { data: compliance } = useQuery<BomCompliance>({
    queryKey: ['bom-compliance', id, bom?.rows.map((r) => `${r.id}:${r.material}:${r.spec}:${r.description}:${r.process}:${r.part_number}`).join('|')],
    queryFn: async () => {
      const res = await apiFetch(`/api/bom/structured/${id}/compliance/`);
      if (!res.ok) throw new Error('Could not run the compliance check.');
      return res.json();
    },
    enabled: !!bom && bom.status !== 'extracting',
  });
  const complianceByRow = new Map(compliance?.lines.map((l) => [l.row_id, l]) ?? []);
  const [openFindings, setOpenFindings] = useState<number | null>(null);

  const saveRow = useMutation({
    mutationFn: async ({ rowId, field, value }: { rowId: number; field: EditableField; value: string }) => {
      const res = await apiFetch(`/api/bom/structured/${id}/rows/${rowId}/`, {
        method: 'PATCH',
        body: JSON.stringify({ [field]: field === 'quantity' ? Number(value) : value }),
      });
      if (!res.ok) throw new Error('Could not save that change.');
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey });
      qc.invalidateQueries({ queryKey: ['bom-should-cost', id] });
    },
  });

  const approve = useMutation({
    mutationFn: async () => {
      const res = await apiFetch(`/api/bom/structured/${id}/approve/`, { method: 'POST' });
      if (!res.ok) throw new Error('Could not approve this BOM.');
    },
    onSettled: () => qc.invalidateQueries({ queryKey }),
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

  const [rfq, setRfq] = useState<RfqDraft | null>(null);
  const draftRfq = useMutation({
    mutationFn: async (rowId: number) => {
      const res = await apiFetch(`/api/bom/structured/${id}/rows/${rowId}/rfq/`, { method: 'POST' });
      if (!res.ok) throw new Error('Could not draft an RFQ for that row.');
      return (await res.json()) as RfqDraft;
    },
    onSuccess: setRfq,
  });

  const columns = LENS_COLUMNS[lens];
  const emphasis = EMPHASIS[lens];

  const header = (col: ColumnId) => {
    const meta = col in FIELD_META ? FIELD_META[col as EditableField] : DERIVED_META[col as DerivedColumn];
    const right = ('numeric' in meta && meta.numeric) || ('align' in meta && meta.align === 'right');
    return (
      <th
        key={col}
        className={`eyebrow font-medium px-2.5 whitespace-nowrap ${right ? 'text-right' : 'text-left'} ${meta.width} ${
          emphasis.has(col) ? 'text-ink!' : ''
        }`}
      >
        {meta.label}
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
      case 'compliance':
        return (
          <td key={col} className="px-2.5 py-2">
            <ComplianceBadge
              line={complianceByRow.get(row.id)}
              onClick={() => setOpenFindings(openFindings === row.id ? null : row.id)}
            />
          </td>
        );
    }
  };

  const status = bom ? STATUS[bom.status] : null;
  const mutationError = saveRow.error || approve.error || draftRfq.error;

  return (
    <div className="flex-1 flex flex-col h-full bg-canvas">
      <PageHeader
        eyebrow={
          <span className="inline-flex items-center gap-2">
            Parts list
            {status && <Pill tone={status.tone} dot>{status.label}</Pill>}
          </span>
        }
        title={bom ? `${bom.reference} · ${bom.source_name}` : 'BOM'}
        subtitle="Check the extracted parts, fix anything flagged, then approve."
        actions={
          <>
            <Pill tone={lens === 'purchasing' ? 'buy' : 'brand'}>
              {lens === 'purchasing' ? 'Purchasing view' : 'Engineering view'}
            </Pill>
            {bom && (
              <>
                <Link to={`/boms/${id}/quote-check`} className={linkBtn}>
                  Quote check
                </Link>
                <Link to={`/handoff/${bom.id}`} className={linkBtn}>
                  Buyer handoff view
                </Link>
                {bom.status === 'needs_review' && (
                  <Btn variant="primary" onClick={() => approve.mutate()} disabled={approve.isPending}>
                    <CheckCircle2 className="size-3.5" />
                    Approve BOM
                  </Btn>
                )}
              </>
            )}
          </>
        }
      />
      <div className="flex-1 overflow-y-auto px-8 py-6 space-y-4">
        {isLoading && <Loader2 className="size-4 animate-spin text-ink-3" />}
        {error && <p className="text-[13px] text-negative">{(error as Error).message}</p>}
        <RfqReviewQueue />
        {mutationError && <p className="text-[13px] text-negative">{(mutationError as Error).message}</p>}

        {bom && (
          <>
            {(bom.review_count > 0 || bom.error || costs) && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px]">
                {bom.review_count > 0 && (
                  <span className="inline-flex items-center gap-1.5 text-warn">
                    <AlertTriangle className="size-3.5" />
                    <span className="num">{bom.review_count}</span> row{bom.review_count !== 1 ? 's' : ''} flagged for review
                  </span>
                )}
                {bom.error && <span className="text-negative">{bom.error}</span>}
                {costs && <PriceFlagSummaryText summary={costs.price_flags} />}
              </div>
            )}

            <section className="bg-surface border border-line rounded-lg shadow-xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-[12.5px]">
                  <thead className="bg-canvas border-b border-line">
                    <tr className="h-8">
                      <th className="eyebrow font-medium px-3 text-left w-10">#</th>
                      {columns.map(header)}
                      <th className="w-24" />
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
                        <td className="px-2.5 py-1.5 text-right">
                          <Btn size="sm" variant="ghost" onClick={() => draftRfq.mutate(row.id)} disabled={draftRfq.isPending}>
                            <FileText className="size-3.5" />
                            Draft RFQ
                          </Btn>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
            {compliance && (
              <CompliancePanel
                compliance={compliance}
                line={openFindings != null ? complianceByRow.get(openFindings) : undefined}
              />
            )}
            <AskOrbitPanel bomId={bom.id} placeholder={`Ask Orbit about ${bom.reference}…`} />
            {rfq && <RfqEditor key={rfq.id} rfq={rfq} onChange={setRfq} />}
            {rfq && <RfqLoopPanel rfq={rfq} onChange={setRfq} />}
            <RfqList bomId={Number(id)} onOpen={setRfq} />
            <p className="text-[12px] text-ink-4">Hover a value to see where it came from. Edited rows are marked reviewed.</p>
          </>
        )}
      </div>
    </div>
  );
}

const COMPLIANCE_STYLE: Record<ComplianceStatus, { label: string; tone: Tone }> = {
  pass: { label: 'Pass', tone: 'positive' },
  warning: { label: 'Warning', tone: 'negative' },
  needs_info: { label: 'Needs info', tone: 'warn' },
};

function ComplianceBadge({ line, onClick }: { line?: ComplianceLine; onClick: () => void }) {
  if (!line) return <span className="text-[12px] text-ink-4">…</span>;
  const style = COMPLIANCE_STYLE[line.status];
  return (
    <button onClick={onClick} title="Show findings and citations" className="rounded hover:opacity-80 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/30">
      <Pill tone={style.tone} dot>
        {style.label} · <span className="num">{line.findings.length}</span>
      </Pill>
    </button>
  );
}

/** SCRUM-37/38: summary of the standards check plus the selected line's findings with citations. */
function CompliancePanel({ compliance, line }: { compliance: BomCompliance; line?: ComplianceLine }) {
  return (
    <Panel
      title={
        <span className="inline-flex items-center gap-1.5">
          <ShieldCheck className="size-3.5 text-ink-3" /> Standards &amp; permit check
        </span>
      }
      actions={(Object.keys(COMPLIANCE_STYLE) as ComplianceStatus[]).map((s) => (
        <Pill key={s} tone={COMPLIANCE_STYLE[s].tone}>
          <span className="num">{compliance.summary[s]}</span> {COMPLIANCE_STYLE[s].label.toLowerCase()}
        </Pill>
      ))}
      bodyClassName="p-4 space-y-3"
    >
      <p className="text-[12px] text-warn inline-flex items-center gap-1.5">
        <HelpCircle className="size-3.5" />
        {compliance.corpus.label} (corpus {compliance.corpus.version}).
      </p>
      {line ? (
        <div className="space-y-2">
          <p className="eyebrow">Line {line.line_no} · {line.part_number || 'no part number'}</p>
          {line.findings.map((f, i) => (
            <div key={i} className="border border-line rounded-md px-3 py-2.5 text-[13px]">
              <div className="flex items-center gap-2">
                <Pill tone={COMPLIANCE_STYLE[f.status].tone} dot>{COMPLIANCE_STYLE[f.status].label}</Pill>
                <span className="text-ink">{f.message}</span>
              </div>
              {f.rule && (
                <div className="mt-2 text-[12px] text-ink-2 space-y-1">
                  <p><span className="font-medium text-ink">{f.rule.id}</span> · {f.rule.title}</p>
                  <p className="text-ink-3">Cites: {f.rule.citation}</p>
                  <p>{f.rule.explanation}</p>
                </div>
              )}
            </div>
          ))}
        </div>
      ) : (
        <p className="text-[12px] text-ink-4">Click a line's compliance badge to see its findings and cited rules.</p>
      )}
    </Panel>
  );
}

type RfqField = 'supplier_name' | 'supplier_email' | 'part_context' | 'material' | 'blank_size' | 'tolerance' | 'quantity' | 'due_date' | 'notes';

const RFQ_FIELDS: { field: RfqField; label: string; type?: string }[] = [
  { field: 'supplier_name', label: 'Supplier' },
  { field: 'supplier_email', label: 'Supplier email', type: 'email' },
  { field: 'part_context', label: 'Part description' },
  { field: 'material', label: 'Material' },
  { field: 'blank_size', label: 'Blank / stock size' },
  { field: 'tolerance', label: 'Tolerance' },
  { field: 'quantity', label: 'Quantity', type: 'number' },
  { field: 'due_date', label: 'Quote due date', type: 'date' },
  { field: 'notes', label: 'Notes' },
];

/** SCRUM-32: edit an RFQ draft; blanks stay "assumption — confirm" in the export. */
function RfqEditor({ rfq, onChange }: { rfq: RfqDraft; onChange: (rfq: RfqDraft) => void }) {
  const apiFetch = useApiClient();
  const [form, setForm] = useState(() =>
    Object.fromEntries(RFQ_FIELDS.map(({ field }) => [field, rfq[field] == null ? '' : String(rfq[field])])),
  );

  const save = useMutation({
    mutationFn: async () => {
      const body = Object.fromEntries(
        RFQ_FIELDS.map(({ field }) => {
          const value = form[field].trim();
          if (field === 'quantity' || field === 'due_date') return [field, value === '' ? null : value];
          return [field, value];
        }),
      );
      const res = await apiFetch(`/api/bom/rfqs/${rfq.id}/`, { method: 'PATCH', body: JSON.stringify(body) });
      if (!res.ok) throw new Error('Could not save the RFQ draft.');
      return (await res.json()) as RfqDraft;
    },
    onSuccess: onChange,
  });

  const openPrintable = async () => {
    const res = await apiFetch(`/api/bom/rfqs/${rfq.id}/export/`);
    const url = URL.createObjectURL(await res.blob());
    window.open(url, '_blank');
  };

  return (
    <Panel
      eyebrow="RFQ spec sheet"
      title={`${rfq.part_number || 'part'} (${rfq.bom_reference})`}
      actions={<Pill tone="neutral"><span className="capitalize">{rfq.status}</span></Pill>}
      bodyClassName="p-4 space-y-4"
    >
      <div className="grid grid-cols-2 gap-x-4 gap-y-3">
        {RFQ_FIELDS.map(({ field, label, type }) => (
          <label key={field} className="flex flex-col gap-1.5">
            <span className="eyebrow">{label}</span>
            <input
              type={type ?? 'text'}
              value={form[field]}
              onChange={(e) => setForm({ ...form, [field]: e.target.value })}
              placeholder="Assumption — confirm"
              className={`${inputCls} ${type === 'number' ? 'num' : ''}`}
            />
          </label>
        ))}
      </div>
      {rfq.assumptions.length > 0 && (
        <ul className="text-[12px] text-warn list-disc pl-5 space-y-0.5">
          {rfq.assumptions.map((a) => <li key={a}>{a}</li>)}
        </ul>
      )}
      {save.error && <p className="text-[12px] text-negative">{(save.error as Error).message}</p>}
      <div className="flex gap-2">
        <Btn variant="primary" onClick={() => save.mutate()} disabled={save.isPending}>
          Save draft
        </Btn>
        <Btn onClick={openPrintable}>Open printable sheet</Btn>
      </div>
    </Panel>
  );
}
