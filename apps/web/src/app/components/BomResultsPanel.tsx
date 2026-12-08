import { Fragment, useMemo, useState } from 'react';
import {
  Download,
  ChevronDown,
  ChevronRight,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  FileSpreadsheet,
  AlertTriangle,
  Clock3,
  CircleAlert,
  ExternalLink,
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useApiClient } from '../../api/client';
import type { BomExcelDownloadResponse, BomLineItem, BomResearchRun } from '../../api/types';
import { Btn, Empty, Pill, type Tone } from './shell/kit';
import { bestQuote as pickBestQuote, costPerPart, extendedCost as quoteExtendedCost, isPackQuote } from './quoteCost';

type SortKey =
  | 'index'
  | 'part_name'
  | 'material'
  | 'quantity'
  | 'unit_cost'
  | 'extended_cost'
  | 'supplier'
  | 'lead_time'
  | 'status';

type SortDirection = 'asc' | 'desc';
type FilterValue = 'all' | 'sourced' | 'needs_input' | 'cots';

type BomItemResult = {
  risk_flags?: string[];
  summary?: string;
};

interface Props {
  runs: BomResearchRun[];
  selectedRun: BomResearchRun | null;
  selectedRunId: number | null;
  onSelectRun: (runId: number) => void;
}

interface RowData {
  item: BomLineItem;
  index: number;
  bestQuote: BomLineItem['quotes'][number] | null;
  unitCost: number | null;
  extendedCost: number | null;
  leadTime: number | null;
  supplier: string;
  material: string;
  displayStatus: string;
  sortStatus: string;
  riskFlags: string[];
  hasNonAvl: boolean;
  summary?: string;
}

function formatCurrency(value: number | null): string {
  if (value == null) return '—';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    // Cost per printed part can be a fraction of a cent: $0.014, not $0.01.
    maximumFractionDigits: value > 0 && value < 1 ? 3 : 2,
  }).format(value);
}

function formatBytes(bytes: number | null): string {
  if (bytes == null) return 'Unknown size';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return 'Unknown time';
  return new Date(iso).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function getBestQuote(item: BomLineItem) {
  return pickBestQuote(item.quotes);
}

/** Supplier name linked to the page the agent found it on (where to buy or contact). */
function SupplierLink({ name, url }: { name: string; url?: string | null }) {
  if (!url || !/^https?:\/\//i.test(url)) return <span>{name}</span>;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      title={url}
      className="inline-flex items-center gap-1 text-ink underline decoration-line underline-offset-2 hover:decoration-ink"
    >
      {name}
      <ExternalLink className="w-3 h-3 shrink-0 text-ink-3" aria-hidden />
    </a>
  );
}

function getDisplayStatus(item: BomLineItem, bestQuote: BomLineItem['quotes'][number] | null) {
  if (item.status === 'needs_input') return { label: 'Needs Input', sortValue: 'needs_input' as const };
  if (item.status === 'sourced' && bestQuote?.is_cots) {
    return { label: 'COTS', sortValue: 'cots' as const };
  }
  if (item.status === 'sourced') return { label: 'Sourced', sortValue: 'sourced' as const };
  if (item.status === 'researching') return { label: 'Researching', sortValue: 'researching' as const };
  return { label: 'Pending', sortValue: 'pending' as const };
}

function getRiskBadges(row: RowData) {
  const badges: { key: string; label: string; tone: Tone }[] = [];
  if (row.riskFlags.includes('single-source')) {
    badges.push({ key: 'single-source', label: 'Single source', tone: 'negative' });
  }
  if (row.riskFlags.includes('long-lead-time')) {
    badges.push({ key: 'long-lead-time', label: 'Long lead time', tone: 'warn' });
  }
  if (row.hasNonAvl) {
    badges.push({ key: 'not-on-avl', label: 'Not on AVL', tone: 'warn' });
  }
  return badges;
}

const STATUS_TONE: Record<string, Tone> = {
  sourced: 'positive',
  cots: 'positive',
  needs_input: 'warn',
  researching: 'brand',
  pending: 'neutral',
};

const RUN_STATUS_TONE: Record<BomResearchRun['status'], Tone> = {
  gathering_inputs: 'neutral',
  researching: 'brand',
  generating_report: 'brand',
  awaiting_team_input: 'warn',
  completed: 'positive',
  failed: 'negative',
};

function SortButton({
  label,
  sortKey,
  activeSort,
  onClick,
  align = 'left',
}: {
  label: string;
  sortKey: SortKey;
  activeSort: { key: SortKey; direction: SortDirection };
  onClick: (key: SortKey) => void;
  align?: 'left' | 'right';
}) {
  const active = activeSort.key === sortKey;
  return (
    <button
      type="button"
      onClick={() => onClick(sortKey)}
      className={`inline-flex items-center gap-1 font-mono text-[10.5px] font-medium uppercase tracking-[0.08em] transition-colors ${align === 'right' ? 'flex-row-reverse' : ''} ${active ? 'text-ink' : 'text-ink-3 hover:text-ink'}`}
    >
      <span>{label}</span>
      {active ? (
        activeSort.direction === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />
      ) : (
        <ArrowUpDown className="w-3 h-3 opacity-50" />
      )}
    </button>
  );
}

function ResultsTable({ run }: { run: BomResearchRun }) {
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [sort, setSort] = useState<{ key: SortKey; direction: SortDirection }>({
    key: 'index',
    direction: 'asc',
  });
  const [filter, setFilter] = useState<FilterValue>('all');

  const rows = useMemo<RowData[]>(() => {
    return run.line_items.map((item, index) => {
      const bestQuote = getBestQuote(item);
      const results = (run.results_json[`item_${item.id}`] ?? {}) as BomItemResult;
      const unitCost = bestQuote ? costPerPart(bestQuote, Number(bestQuote.unit_price)) : null;
      const extendedCost = bestQuote ? quoteExtendedCost(bestQuote, item.quantity, Number(bestQuote.unit_price)) : null;
      const status = getDisplayStatus(item, bestQuote);
      return {
        item,
        index: index + 1,
        bestQuote,
        unitCost,
        extendedCost,
        leadTime: bestQuote?.lead_time_days ?? null,
        supplier: bestQuote?.supplier_name ?? '—',
        material: item.material_spec || (results as { material?: string }).material || '—',
        displayStatus: status.label,
        sortStatus: status.sortValue,
        riskFlags: results.risk_flags ?? [],
        hasNonAvl: item.quotes.some((quote) => !quote.is_avl),
        summary: results.summary,
      };
    });
  }, [run]);

  const filteredRows = useMemo(() => {
    return rows.filter((row) => {
      if (filter === 'all') return true;
      return row.sortStatus === filter;
    });
  }, [filter, rows]);

  const sortedRows = useMemo(() => {
    const direction = sort.direction === 'asc' ? 1 : -1;
    const sorted = [...filteredRows];
    sorted.sort((left, right) => {
      const compare = (() => {
        switch (sort.key) {
          case 'index':
            return left.index - right.index;
          case 'part_name':
            return left.item.part_name.localeCompare(right.item.part_name);
          case 'material':
            return left.material.localeCompare(right.material);
          case 'quantity':
            return left.item.quantity - right.item.quantity;
          case 'unit_cost':
            return (left.unitCost ?? Number.POSITIVE_INFINITY) - (right.unitCost ?? Number.POSITIVE_INFINITY);
          case 'extended_cost':
            return (left.extendedCost ?? Number.POSITIVE_INFINITY) - (right.extendedCost ?? Number.POSITIVE_INFINITY);
          case 'supplier':
            return left.supplier.localeCompare(right.supplier);
          case 'lead_time':
            return (left.leadTime ?? Number.POSITIVE_INFINITY) - (right.leadTime ?? Number.POSITIVE_INFINITY);
          case 'status':
            return left.displayStatus.localeCompare(right.displayStatus);
        }
      })();
      return compare * direction;
    });
    return sorted;
  }, [filteredRows, sort]);

  function toggleSort(key: SortKey) {
    setSort((current) => {
      if (current.key === key) {
        return { key, direction: current.direction === 'asc' ? 'desc' : 'asc' };
      }
      return { key, direction: 'asc' };
    });
  }

  return (
    <div className="rounded-lg border border-line bg-surface overflow-hidden">
      <div className="px-4 h-11 border-b border-line flex items-center justify-between gap-3">
        <div className="flex items-baseline gap-2.5 min-w-0">
          <h3 className="text-[13px] font-semibold text-ink">Results</h3>
          <span className="num text-[12px] text-ink-3">
            {run.line_items.length} part{run.line_items.length !== 1 ? 's' : ''}
          </span>
        </div>
        <div className="inline-flex items-center p-0.5 rounded-md border border-line bg-fill">
          {[
            { value: 'all', label: 'All' },
            { value: 'sourced', label: 'Sourced' },
            { value: 'needs_input', label: 'Needs Input' },
            { value: 'cots', label: 'COTS' },
          ].map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => setFilter(option.value as FilterValue)}
              className={`h-6 px-2.5 rounded-[4px] text-[12px] font-medium transition-colors ${
                filter === option.value ? 'bg-surface text-ink shadow-xs' : 'text-ink-3 hover:text-ink'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[1080px] text-[13px]">
          <thead className="bg-canvas border-b border-line">
            <tr className="h-8 text-left">
              <th className="px-3 w-12"><SortButton label="#" sortKey="index" activeSort={sort} onClick={toggleSort} /></th>
              <th className="px-3"><SortButton label="Part" sortKey="part_name" activeSort={sort} onClick={toggleSort} /></th>
              <th className="px-3"><SortButton label="Material" sortKey="material" activeSort={sort} onClick={toggleSort} /></th>
              <th className="px-3 text-right w-16"><SortButton label="Qty" sortKey="quantity" activeSort={sort} onClick={toggleSort} align="right" /></th>
              <th className="px-3 text-right w-32"><SortButton label="Best cost / part" sortKey="unit_cost" activeSort={sort} onClick={toggleSort} align="right" /></th>
              <th className="px-3 text-right w-32"><SortButton label="Extended cost" sortKey="extended_cost" activeSort={sort} onClick={toggleSort} align="right" /></th>
              <th className="px-3"><SortButton label="Supplier" sortKey="supplier" activeSort={sort} onClick={toggleSort} /></th>
              <th className="px-3 text-right w-24"><SortButton label="Lead time" sortKey="lead_time" activeSort={sort} onClick={toggleSort} align="right" /></th>
              <th className="px-3 w-32"><SortButton label="Status" sortKey="status" activeSort={sort} onClick={toggleSort} /></th>
              <th className="px-3 w-12"><span className="sr-only">Expand</span></th>
            </tr>
          </thead>
          <tbody>
            {sortedRows.length === 0 && (
              <tr>
                <td colSpan={10} className="px-4 py-10 text-center text-[13px] text-ink-3">
                  No rows match the current filter.
                </td>
              </tr>
            )}
            {sortedRows.map((row) => {
              const riskBadges = getRiskBadges(row);
              const open = expandedId === row.item.id;
              return (
                <Fragment key={row.item.id}>
                  <tr className={`border-t border-line first:border-t-0 align-top ${open ? 'bg-canvas' : 'hover:bg-canvas'}`}>
                    <td className="px-3 py-2.5 num text-ink-4">{row.index}</td>
                    <td className="px-3 py-2.5">
                      <p className="font-medium text-ink">{row.item.part_name}</p>
                      {row.item.part_number && (
                        <p className="text-[11px] font-mono text-ink-4 mt-0.5">{row.item.part_number}</p>
                      )}
                      {riskBadges.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1.5">
                          {riskBadges.map((badge) => (
                            <Pill key={badge.key} tone={badge.tone} dot>{badge.label}</Pill>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-ink-2">{row.material}</td>
                    <td className="px-3 py-2.5 text-right num text-ink">{row.item.quantity}</td>
                    <td className="px-3 py-2.5 text-right num text-ink-2">
                      {formatCurrency(row.unitCost)}
                      {row.bestQuote && isPackQuote(row.bestQuote) && (
                        <p className="text-[11px] text-ink-4 mt-0.5 whitespace-nowrap">
                          {formatCurrency(Number(row.bestQuote.unit_price))} pack ÷ {row.bestQuote.parts_per_pack!.toLocaleString()}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right num font-medium text-ink">{formatCurrency(row.extendedCost)}</td>
                    <td className="px-3 py-2.5 text-ink-2">
                      <SupplierLink name={row.supplier} url={row.bestQuote?.source_url} />
                    </td>
                    <td className="px-3 py-2.5 text-right num text-ink-2">{row.leadTime != null ? `${row.leadTime}d` : '—'}</td>
                    <td className="px-3 py-2.5">
                      <Pill tone={STATUS_TONE[row.sortStatus] ?? 'neutral'} dot>{row.displayStatus}</Pill>
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => setExpandedId(open ? null : row.item.id)}
                        className="inline-flex size-7 items-center justify-center rounded-md text-ink-3 hover:bg-fill hover:text-ink"
                        aria-label={open ? 'Collapse' : 'Expand'}
                      >
                        {open ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                      </button>
                    </td>
                  </tr>
                  {open && (
                    <tr className="bg-canvas">
                      <td colSpan={10} className="px-3 pb-3">
                        <div className="rounded-md border border-line bg-surface overflow-hidden">
                          <div className="px-3 py-2 border-b border-line">
                            <p className="eyebrow">Supplier comparison</p>
                            {row.summary && <p className="text-[12.5px] text-ink-2 mt-1">{row.summary}</p>}
                          </div>
                          <div className="overflow-x-auto">
                            <table className="w-full min-w-[760px] text-[12.5px]">
                              <thead className="bg-canvas border-b border-line">
                                <tr className="h-8 text-left">
                                  <th className="eyebrow font-medium px-3">Supplier</th>
                                  <th className="eyebrow font-medium px-3 text-right w-28">Price</th>
                                  <th className="eyebrow font-medium px-3 text-right w-24">Per part</th>
                                  <th className="eyebrow font-medium px-3 text-right w-24">Min quantity</th>
                                  <th className="eyebrow font-medium px-3 text-right w-24">Lead time</th>
                                  <th className="eyebrow font-medium px-3 text-right w-28">Tooling cost</th>
                                  <th className="eyebrow font-medium px-3">Notes</th>
                                </tr>
                              </thead>
                              <tbody>
                                {[...row.item.quotes]
                                  .sort((a, b) => costPerPart(a, Number(a.unit_price)) - costPerPart(b, Number(b.unit_price)))
                                  .map((quote) => (
                                  <tr key={quote.id} className="border-t border-line first:border-t-0 align-top">
                                    <td className="px-3 py-2 text-ink">
                                      <div className="flex items-center gap-2 flex-wrap">
                                        <SupplierLink name={quote.supplier_name} url={quote.source_url} />
                                        {!quote.is_avl && <Pill tone="warn" dot>Non-AVL</Pill>}
                                      </div>
                                    </td>
                                    <td className="px-3 py-2 text-right num text-ink">
                                      {formatCurrency(Number(quote.unit_price))}
                                      {isPackQuote(quote) && (
                                        <p className="text-[11px] text-ink-4 whitespace-nowrap">
                                          pack of {quote.parts_per_pack!.toLocaleString()} parts
                                        </p>
                                      )}
                                    </td>
                                    <td className="px-3 py-2 text-right num font-medium text-ink">
                                      {formatCurrency(costPerPart(quote, Number(quote.unit_price)))}
                                    </td>
                                    <td className="px-3 py-2 text-right num text-ink-2">{quote.moq}</td>
                                    <td className="px-3 py-2 text-right num text-ink-2">{quote.lead_time_days}d</td>
                                    <td className="px-3 py-2 text-right num text-ink-2">{formatCurrency(Number(quote.tooling_cost))}</td>
                                    <td className="px-3 py-2 text-ink-3">{quote.notes || '—'}</td>
                                  </tr>
                                ))}
                                {row.item.quotes.length === 0 && (
                                  <tr>
                                    <td colSpan={7} className="px-3 py-6 text-center text-[12.5px] text-ink-3">
                                      No supplier quotes captured for this part.
                                    </td>
                                  </tr>
                                )}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function BomResultsPanel({ runs, selectedRun, selectedRunId, onSelectRun }: Props) {
  const apiFetch = useApiClient();

  const { data: excelDownload, isFetching: excelLoading } = useQuery<BomExcelDownloadResponse>({
    queryKey: ['bom-excel', selectedRunId],
    queryFn: async () => {
      const res = await apiFetch(`/api/bom/runs/${selectedRunId}/excel/`);
      if (!res.ok) {
        const error = await res.json().catch(() => ({}));
        throw new Error(error.detail ?? "Couldn't load Excel metadata");
      }
      return res.json();
    },
    enabled: !!selectedRunId && selectedRun?.status === 'completed',
    staleTime: 60_000,
  });

  async function openExcelDownload(runId: number) {
    try {
      const res = await apiFetch(`/api/bom/runs/${runId}/excel/`);
      if (!res.ok) {
        const error = await res.json().catch(() => ({}));
        throw new Error(error.detail ?? 'Excel report not available yet');
      }
      const payload = (await res.json()) as BomExcelDownloadResponse;
      window.open(payload.url, '_blank', 'noopener');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't open Excel report");
    }
  }

  return (
    <section className="mb-6 bg-surface border border-line rounded-lg shadow-xs overflow-hidden">
      <div className="px-4 h-12 border-b border-line flex items-center justify-between gap-4">
        <div className="flex items-baseline gap-2.5 min-w-0">
          <span className="eyebrow inline-flex items-center gap-1.5">
            <FileSpreadsheet className="w-3 h-3" />
            BOM research
          </span>
          <h2 className="text-[13px] font-semibold text-ink tracking-normal">Results &amp; run history</h2>
        </div>

        <div className="flex items-center gap-3">
          {selectedRun?.status === 'completed' && excelDownload && (
            <span className="num text-[12px] text-ink-3">
              {formatBytes(excelDownload.file_size)} · generated {formatDateTime(excelDownload.generated_at)}
            </span>
          )}
          <Btn
            variant="primary"
            size="sm"
            onClick={() => selectedRunId && openExcelDownload(selectedRunId)}
            disabled={!selectedRunId || selectedRun?.status !== 'completed' || excelLoading}
          >
            <Download className="w-3.5 h-3.5" />
            Download Excel
          </Btn>
        </div>
      </div>

      <div className="grid gap-0 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="p-4 min-w-0 border-b border-line lg:border-b-0 lg:border-r">
          {!selectedRun ? (
            <div className="rounded-lg border border-dashed border-line-strong">
              <Empty title="No BOM runs yet" body="Start a BOM run to see the in-app results table and Excel export." />
            </div>
          ) : selectedRun.status === 'completed' ? (
            <ResultsTable run={selectedRun} />
          ) : (
            <div className="rounded-lg border border-line bg-canvas px-4 py-5 flex items-start gap-3">
              {selectedRun.status === 'failed' ? (
                <CircleAlert className="w-4 h-4 mt-0.5 text-negative shrink-0" />
              ) : (
                <Clock3 className="w-4 h-4 mt-0.5 text-brand shrink-0" />
              )}
              <div>
                <p className="text-[13px] font-medium text-ink">
                  {selectedRun.status === 'failed' ? 'This BOM run failed' : 'This BOM run is still in progress'}
                </p>
                <p className="text-[12.5px] text-ink-3 mt-0.5">
                  {selectedRun.status === 'failed'
                    ? 'Reopen the run from history or start a new one once inputs are fixed.'
                    : 'The live panel will keep polling while research continues. Results table appears when the run completes.'}
                </p>
              </div>
            </div>
          )}
        </div>

        <aside className="bg-canvas">
          <div className="flex items-center justify-between gap-2 px-4 h-10 border-b border-line">
            <span className="eyebrow">Run history</span>
            <span className="num text-[12px] text-ink-3">{runs.length} run{runs.length !== 1 ? 's' : ''}</span>
          </div>

          <div className="p-3 space-y-2">
            {runs.length === 0 && (
              <div className="rounded-md border border-dashed border-line-strong bg-surface px-4 py-6 text-center text-[12.5px] text-ink-3">
                No BOM runs yet.
              </div>
            )}
            {runs.map((run) => {
              const active = selectedRunId === run.id;
              const partCount = run.line_items.length;
              return (
                <div
                  key={run.id}
                  className={`rounded-md border bg-surface px-3 py-2.5 transition-colors ${
                    active ? 'border-brand-line ring-2 ring-brand/10' : 'border-line hover:border-line-strong'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="num text-[13px] font-medium text-ink">Run #{run.id}</p>
                      <p className="num text-[12px] text-ink-3 mt-0.5">
                        {formatDateTime(run.completed_at ?? run.created_at)}
                      </p>
                    </div>
                    <Pill tone={RUN_STATUS_TONE[run.status] ?? 'neutral'} dot>
                      {run.status.replace(/_/g, ' ')}
                    </Pill>
                  </div>
                  <div className="mt-1.5 flex items-center gap-1.5 flex-wrap text-[12px] text-ink-3">
                    <span className="num">{partCount} part{partCount !== 1 ? 's' : ''}</span>
                    {run.excel_s3_key && <span>· Excel ready</span>}
                  </div>
                  <div className="mt-2.5 flex items-center gap-1.5">
                    <Btn size="sm" onClick={() => onSelectRun(run.id)}>
                      View
                    </Btn>
                    <Btn size="sm" variant="ghost" onClick={() => openExcelDownload(run.id)} disabled={!run.excel_s3_key}>
                      <Download className="w-3.5 h-3.5" />
                      Download
                    </Btn>
                  </div>
                </div>
              );
            })}
          </div>

          {selectedRun?.status === 'completed' && selectedRun.line_items.some((item) => item.quotes.some((quote) => !quote.is_avl)) && (
            <div className="mx-3 mb-3 rounded-md border border-warn-line bg-warn-soft px-3 py-2.5 flex items-start gap-2">
              <AlertTriangle className="w-3.5 h-3.5 text-warn mt-0.5 shrink-0" />
              <p className="text-[12px] text-warn">
                At least one selected run includes non-AVL supplier options. Expand affected rows to review them.
              </p>
            </div>
          )}
        </aside>
      </div>
    </section>
  );
}
