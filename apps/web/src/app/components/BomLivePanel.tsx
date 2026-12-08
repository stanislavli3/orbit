/**
 * BomLivePanel — real-time agent activity for one BOM research run.
 *
 * Polls GET /api/bom/runs/<id>/log/?since=<ts> every 3 s while active,
 * accumulates entries incrementally, and stops when status is
 * "completed" or "failed". Also polls run detail every 3 s.
 */

import { useEffect, useRef, useState } from 'react';
import {
  X,
  Search,
  Wrench,
  DollarSign,
  AlertTriangle,
  Sparkles,
  BookOpen,
  Mail,
  Info,
  AlertCircle,
  CheckCircle2,
  Loader2,
  ChevronDown,
  ChevronRight,
  Package,
  Radio,
  Minimize2,
  Maximize2,
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useApiClient } from '../../api/client';
import type { BomResearchRun, BomLineItem, BomLogEntry, BomLogResponse } from '../../api/types';
import { Pill, type Tone } from './shell/kit';

// ── Types ─────────────────────────────────────────────────────────────────────

interface Props {
  runId: number;
  initialRun?: BomResearchRun;
  onClose: () => void;
}

// ── Log entry config ─────────────────────────────────────────────────────────

interface LogConfig {
  Icon: React.ComponentType<React.SVGProps<SVGSVGElement>>;
  color: string; // text color class for icon + label
  label: string;
}

const LOG_CONFIG: Record<string, LogConfig> = {
  search:   { Icon: Search,        color: 'text-brand',    label: 'SEARCH'   },
  material: { Icon: Wrench,        color: 'text-buy',      label: 'MATERIAL' },
  quote:    { Icon: DollarSign,    color: 'text-positive', label: 'QUOTE'    },
  risk:     { Icon: AlertTriangle, color: 'text-warn',     label: 'RISK'     },
  summary:  { Icon: Sparkles,      color: 'text-ink-2',    label: 'SUMMARY'  },
  library:  { Icon: BookOpen,      color: 'text-ink-3',    label: 'LIBRARY'  },
  email:    { Icon: Mail,          color: 'text-ink-3',    label: 'EMAIL'    },
  info:     { Icon: Info,          color: 'text-ink-4',    label: 'INFO'     },
  warn:     { Icon: AlertTriangle, color: 'text-warn',     label: 'WARN'     },
  error:    { Icon: AlertCircle,   color: 'text-negative', label: 'ERROR'    },
};

const DEFAULT_LOG_CONFIG: LogConfig = {
  Icon: Info, color: 'text-ink-4', label: 'LOG',
};

// ── Helpers ───────────────────────────────────────────────────────────────────

function isActive(s: BomResearchRun['status']): boolean {
  return s === 'researching' || s === 'generating_report';
}

function isDone(s: BomResearchRun['status'] | undefined): boolean {
  return s === 'completed' || s === 'failed';
}

// ── Sub-components ────────────────────────────────────────────────────────────

const RUN_STATUS: Record<string, { tone: Tone; label: string; spin: boolean }> = {
  gathering_inputs:    { tone: 'neutral',  label: 'Gathering inputs',  spin: false },
  researching:         { tone: 'brand',    label: 'Researching',       spin: true  },
  generating_report:   { tone: 'brand',    label: 'Generating report', spin: true  },
  awaiting_team_input: { tone: 'warn',     label: 'Awaiting input',    spin: false },
  completed:           { tone: 'positive', label: 'Completed',         spin: false },
  failed:              { tone: 'negative', label: 'Failed',            spin: false },
};

function RunStatusStamp({ status }: { status: BomResearchRun['status'] }) {
  const cfg = RUN_STATUS[status] ?? RUN_STATUS['gathering_inputs'];
  return (
    <Pill tone={cfg.tone} dot={!cfg.spin}>
      {cfg.spin && <Loader2 className="w-3 h-3 animate-spin" />}
      {cfg.label}
    </Pill>
  );
}

const ITEM_STATUS: Record<string, { tone: Tone; label: string; spin: boolean }> = {
  pending:     { tone: 'neutral',  label: 'Pending',     spin: false },
  researching: { tone: 'brand',    label: 'Researching', spin: true  },
  sourced:     { tone: 'positive', label: 'Sourced',     spin: false },
  needs_input: { tone: 'warn',     label: 'Needs input', spin: false },
};

function LineItemCard({ item, resultsJson }: { item: BomLineItem; resultsJson: Record<string, unknown> }) {
  const [open, setOpen] = useState(false);
  const result = (resultsJson[`item_${item.id}`] ?? {}) as Record<string, unknown>;
  const riskFlags = (result.risk_flags ?? []) as string[];
  const summary = result.summary as string | undefined;
  const sc = ITEM_STATUS[item.status] ?? ITEM_STATUS['pending'];

  return (
    <div className="rounded-lg border border-line bg-surface overflow-hidden">
      <button
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-start gap-3 px-3 py-2.5 text-left hover:bg-canvas transition-colors"
      >
        <div className="size-7 rounded-md bg-fill border border-line flex items-center justify-center shrink-0 mt-0.5">
          <Package className="w-3.5 h-3.5 text-ink-3" strokeWidth={1.75} />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-baseline gap-2">
            <p className="text-[13px] font-medium text-ink truncate">{item.part_name}</p>
            {item.part_number && (
              <span className="text-[11px] font-mono text-ink-4 shrink-0">{item.part_number}</span>
            )}
          </div>
          {item.material_spec && (
            <p className="text-[12px] text-ink-3 truncate">{item.material_spec}</p>
          )}
          <div className="flex items-center gap-2 mt-1.5 flex-wrap">
            <Pill tone={sc.tone} dot={!sc.spin}>
              {sc.spin && <Loader2 className="w-2.5 h-2.5 animate-spin" />}
              {sc.label}
            </Pill>
            {item.quotes.length > 0 && (
              <span className="num text-[11.5px] text-ink-3">
                {item.quotes.length} quote{item.quotes.length !== 1 ? 's' : ''}
              </span>
            )}
            {riskFlags.length > 0 && (
              <span className="num inline-flex items-center gap-1 text-[11.5px] text-warn">
                <AlertTriangle className="w-3 h-3" />
                {riskFlags.length} risk{riskFlags.length !== 1 ? 's' : ''}
              </span>
            )}
          </div>
        </div>
        <div className="shrink-0 mt-1 text-ink-4">
          {open ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
        </div>
      </button>

      {open && (
        <div className="border-t border-line bg-canvas px-3 py-3 space-y-3">
          {item.quotes.length > 0 && (
            <div>
              <p className="eyebrow mb-1.5">Supplier quotes</p>
              <div className="rounded-md border border-line bg-surface divide-y divide-line">
                {item.quotes.map((q) => (
                  <div key={q.id} className="px-2.5 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12.5px] font-medium text-ink">{q.supplier_name}</span>
                      <span className="num text-[12.5px] font-semibold text-ink">${Number(q.unit_price).toFixed(2)}</span>
                    </div>
                    <div className="num flex items-center gap-1.5 mt-0.5 text-[11.5px] text-ink-3">
                      <span>Min quantity {q.moq}</span>
                      <span className="text-ink-4">·</span>
                      <span>{q.lead_time_days}d lead</span>
                      {Number(q.tooling_cost) > 0 && (
                        <>
                          <span className="text-ink-4">·</span>
                          <span>tooling ${Number(q.tooling_cost).toFixed(0)}</span>
                        </>
                      )}
                    </div>
                    {q.notes && <p className="text-[11.5px] mt-1 leading-snug text-ink-3">{q.notes}</p>}
                  </div>
                ))}
              </div>
            </div>
          )}

          {riskFlags.length > 0 && (
            <div>
              <p className="eyebrow mb-1.5">Risk flags</p>
              <div className="flex flex-wrap gap-1">
                {riskFlags.map((f) => (
                  <Pill key={f} tone="warn">{f.replace(/-/g, ' ')}</Pill>
                ))}
              </div>
            </div>
          )}

          {summary && (
            <div>
              <p className="eyebrow mb-1.5">Summary</p>
              <p className="text-[12.5px] leading-relaxed text-ink-2">{summary}</p>
            </div>
          )}

          {!item.quotes.length && !summary && (
            <p className="text-[12px] text-ink-4">No notes yet.</p>
          )}
        </div>
      )}
    </div>
  );
}

function LogRow({ entry }: { entry: BomLogEntry }) {
  const cfg = LOG_CONFIG[entry.type] ?? DEFAULT_LOG_CONFIG;
  const { Icon, color, label } = cfg;
  return (
    <div className="flex items-start gap-2.5 px-4 py-1 hover:bg-canvas animate-[fadeSlideIn_0.25s_ease_forwards]">
      <span className="shrink-0 mt-[3px] w-[58px] text-[10.5px] font-mono num text-ink-4">
        {entry.ts}
      </span>
      <Icon className={`w-3 h-3 shrink-0 mt-[4px] ${color}`} />
      <span className={`shrink-0 mt-[3px] w-[62px] font-mono text-[10px] font-medium tracking-[0.06em] ${color}`}>
        {label}
      </span>
      <span className="flex-1 min-w-0 font-mono text-[12px] leading-[1.6] text-ink-2 break-words">
        {entry.message}
      </span>
    </div>
  );
}

function CompletionBanner({ run }: { run: BomResearchRun }) {
  const allPrices = run.line_items.flatMap((i) => i.quotes.map((q) => Number(q.unit_price)));
  const avgPrice = allPrices.length ? allPrices.reduce((a, b) => a + b, 0) / allPrices.length : null;
  const sourced = run.line_items.filter((i) => i.status === 'sourced').length;
  const needsInput = run.line_items.filter((i) => i.status === 'needs_input').length;
  const totalQuotes = run.line_items.reduce((s, i) => s + i.quotes.length, 0);
  return (
    <div className="rounded-lg border border-positive-line bg-positive-soft px-3 py-2.5 flex items-start gap-2.5">
      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-positive" />
      <div>
        <p className="text-[13px] font-medium text-ink">Research complete</p>
        <p className="num text-[12px] text-ink-2 mt-0.5">
          {sourced} item{sourced !== 1 ? 's' : ''} sourced
          {needsInput > 0 ? `, ${needsInput} need manual input` : ''}
          {' · '}{totalQuotes} supplier quote{totalQuotes !== 1 ? 's' : ''} captured
          {avgPrice !== null ? ` · avg $${avgPrice.toFixed(2)}/unit` : ''}
        </p>
      </div>
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

export function BomLivePanel({ runId, initialRun, onClose }: Props) {
  const apiFetch = useApiClient();
  const [activeSection, setActiveSection] = useState<'feed' | 'items'>('feed');
  const [collapsed, setCollapsed] = useState(false);
  const logEndRef = useRef<HTMLDivElement>(null);
  // Track the ts of the last received entry so we only fetch new ones
  const sinceRef = useRef<string>('');
  const logEntriesRef = useRef<BomLogEntry[]>([]);

  // ── Log polling (incremental, 3 s) ──────────────────────────────────────────
  const { data: logData } = useQuery<BomLogResponse & { entries: BomLogEntry[] }>({
    queryKey: ['bom-log', runId],
    queryFn: async () => {
      const since = sinceRef.current ? `?since=${sinceRef.current}` : '';
      const res = await apiFetch(`/api/bom/runs/${runId}/log/${since}`);
      if (!res.ok) throw new Error(`${res.status}`);
      const payload = (await res.json()) as BomLogResponse;
      if (payload.entries.length > 0) {
        logEntriesRef.current = [...logEntriesRef.current, ...payload.entries];
        sinceRef.current = payload.entries[payload.entries.length - 1].ts;
      }
      return { ...payload, entries: logEntriesRef.current };
    },
    refetchInterval: (query) => {
      const status = (query.state.data as BomLogResponse | undefined)?.status ?? initialRun?.status;
      return isDone(status) ? false : 3000;
    },
  });

  // ── Run detail polling (line items + results, 3 s) ───────────────────────────
  const { data: run } = useQuery<BomResearchRun>({
    queryKey: ['bom-run', runId],
    queryFn: async () => {
      const res = await apiFetch(`/api/bom/runs/${runId}/`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    initialData: initialRun,
    refetchInterval: (query) => {
      const status = (query.state.data as BomResearchRun | undefined)?.status ?? logData?.status ?? initialRun?.status;
      return isDone(status) ? false : 3000;
    },
  });

  const items = run?.line_items ?? [];
  const resultsJson = (run?.results_json ?? {}) as Record<string, unknown>;
  const runStatus = run?.status ?? logData?.status ?? initialRun?.status;
  const logEntries = logData?.entries ?? [];

  // Auto-scroll feed when new entries arrive
  useEffect(() => {
    if (!collapsed) {
      logEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [logEntries.length, collapsed]);

  // ── Collapsed view ──────────────────────────────────────────────────────────
  if (collapsed) {
    return (
      <div className="fixed bottom-4 right-4 z-50">
        <div
          className="flex items-center gap-3 pl-3 pr-2 py-2.5 min-w-[280px] cursor-pointer rounded-lg border border-line bg-surface shadow-md hover:border-line-strong transition-colors"
          onClick={() => setCollapsed(false)}
        >
          <div className="size-7 rounded-md bg-ink flex items-center justify-center shrink-0">
            <Radio className="w-3.5 h-3.5 text-white" strokeWidth={1.75} />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-[13px] font-medium text-ink truncate">
              BOM research <span className="num text-ink-3">#{runId}</span>
            </p>
            {runStatus && (
              <div className="mt-1">
                <RunStatusStamp status={runStatus} />
              </div>
            )}
          </div>
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              onClick={(e) => { e.stopPropagation(); setCollapsed(false); }}
              className="size-7 flex items-center justify-center rounded-md text-ink-3 hover:bg-fill hover:text-ink transition-colors"
              title="Expand"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={(e) => { e.stopPropagation(); onClose(); }}
              className="size-7 flex items-center justify-center rounded-md text-ink-3 hover:bg-fill hover:text-ink transition-colors"
              title="Close"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── Expanded view ───────────────────────────────────────────────────────────
  const parts = items.length;
  const sourced = items.filter((i) => i.status === 'sourced').length;
  const quoteCount = items.reduce((s, i) => s + i.quotes.length, 0);

  return (
    <>
      <style>{`
        @keyframes fadeSlideIn { from { opacity:0; transform:translateY(3px); } to { opacity:1; transform:translateY(0); } }
        @keyframes blink { 50% { opacity:0; } }
      `}</style>

      <div className="fixed inset-0 z-40 flex items-stretch justify-end">
        <div className="flex-1 bg-ink/20" onClick={() => setCollapsed(true)} />

        <div className="w-full max-w-xl flex flex-col h-full bg-surface border-l border-line shadow-lg">
          {/* Header */}
          <div className="shrink-0 border-b border-line">
            <div className="px-5 pt-4 pb-3 flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="eyebrow mb-1.5">Live feed</p>
                <h2 className="text-[17px] font-semibold text-ink tracking-[-0.015em]">
                  BOM research <span className="num text-ink-3 font-normal">#{runId}</span>
                </h2>
                <div className="mt-2 flex items-center gap-2 flex-wrap">
                  {runStatus && <RunStatusStamp status={runStatus} />}
                  <span className="text-[11.5px] font-mono text-ink-4">claude-sonnet-4-6 · polling every 3 s</span>
                </div>
              </div>

              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  onClick={() => setCollapsed(true)}
                  className="size-8 flex items-center justify-center rounded-md text-ink-3 hover:bg-fill hover:text-ink transition-colors"
                  title="Minimize"
                >
                  <Minimize2 className="w-4 h-4" />
                </button>
                <button
                  onClick={onClose}
                  className="size-8 flex items-center justify-center rounded-md text-ink-3 hover:bg-fill hover:text-ink transition-colors"
                  title="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Stats */}
            <div className="grid grid-cols-4 divide-x divide-line border-t border-line">
              {([
                { label: 'Parts',   value: parts,             cls: 'text-ink' },
                { label: 'Sourced', value: sourced,           cls: 'text-positive' },
                { label: 'Quotes',  value: quoteCount,        cls: 'text-ink' },
                { label: 'Entries', value: logEntries.length, cls: 'text-ink' },
              ] as const).map(({ label, value, cls }) => (
                <div key={label} className="px-4 py-2.5">
                  <div className="eyebrow">{label}</div>
                  <div className={`num mt-1 text-[18px] leading-none font-semibold ${cls}`}>{value}</div>
                </div>
              ))}
            </div>

            {/* Tabs */}
            <div className="flex px-5 gap-5 border-t border-line">
              {(['feed', 'items'] as const).map((tab) => {
                const active = activeSection === tab;
                return (
                  <button
                    key={tab}
                    onClick={() => setActiveSection(tab)}
                    className={`relative h-9 text-[12.5px] font-medium transition-colors ${
                      active ? 'text-ink' : 'text-ink-3 hover:text-ink'
                    }`}
                  >
                    {tab === 'feed' ? 'Activity feed' : 'Line items'}{' '}
                    <span className="num text-ink-4">{tab === 'feed' ? logEntries.length : parts}</span>
                    {active && <span className="absolute left-0 right-0 -bottom-px h-[2px] bg-ink" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Feed tab */}
          {activeSection === 'feed' && (
            <div className="flex-1 overflow-y-auto bg-surface">
              <div className="py-3 min-h-full">
                {logEntries.length === 0 && (
                  <div className="flex flex-col items-center justify-center py-24 text-center">
                    <Loader2 className="w-4 h-4 mb-3 animate-spin text-ink-4" />
                    <p className="text-[13px] text-ink-3">Waiting for the agent's first entry…</p>
                  </div>
                )}
                {logEntries.map((entry, i) => (
                  <LogRow key={i} entry={entry} />
                ))}
                {runStatus && isActive(runStatus) && (
                  <div className="flex items-center gap-2 px-4 pt-1">
                    <span
                      className="inline-block w-[6px] h-[13px] bg-ink-3"
                      style={{ animation: 'blink 1s step-start infinite' }}
                    />
                  </div>
                )}
                <div ref={logEndRef} />
              </div>
            </div>
          )}

          {/* Items tab */}
          {activeSection === 'items' && (
            <div className="flex-1 overflow-y-auto bg-canvas px-4 py-4">
              <div className="space-y-2">
                {run?.status === 'completed' && <CompletionBanner run={run} />}
                {items.length === 0 && (
                  <div className="flex flex-col items-center justify-center py-20 text-center">
                    <div className="size-9 rounded-md bg-fill border border-line flex items-center justify-center text-ink-3 mb-3">
                      <Package className="w-4 h-4" strokeWidth={1.75} />
                    </div>
                    <p className="text-[13px] text-ink-3">No line items yet</p>
                  </div>
                )}
                {items.map((item) => (
                  <LineItemCard key={item.id} item={item} resultsJson={resultsJson} />
                ))}
              </div>
            </div>
          )}

          {/* Footer */}
          <div className="shrink-0 px-5 h-10 flex items-center justify-between border-t border-line bg-canvas">
            <p className="flex items-center gap-1.5 text-[12px] text-ink-3">
              {runStatus && isActive(runStatus) ? (
                <>
                  <span className="size-1.5 rounded-full bg-positive animate-pulse" />
                  Live · updating every 3 s
                </>
              ) : (
                <>
                  <span className="size-1.5 rounded-full bg-line-strong" />
                  Not running
                </>
              )}
            </p>
            <button
              onClick={() => setActiveSection(activeSection === 'feed' ? 'items' : 'feed')}
              className="text-[12px] font-medium text-brand hover:underline underline-offset-2"
            >
              Show {activeSection === 'feed' ? 'line items' : 'activity feed'}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
