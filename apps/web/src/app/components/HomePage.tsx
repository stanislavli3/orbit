import { useMemo } from 'react';
import { useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { useUser } from '@clerk/clerk-react';
import { ArrowRight, Calculator, FileUp, FolderOpen, Inbox } from 'lucide-react';
import { useApiClient } from '../../api/client';
import type { Bom, HandoffSummary, Project, RfqDraft } from '../../api/types';
import { useLens, LENS_LABEL, type Lens } from '../lib/lens';
import { Btn, Empty, PageHeader, Panel, Pill, Stat, ago, type Tone } from './shell/kit';

/* ── Pipeline model ────────────────────────────────────────────────────────
 * Every BOM sits in exactly one stage between "drawing dropped in" and
 * "quote accepted". Each stage has an owner, so both teams can see whose
 * court a part is in — the point of a shared workspace.                    */

type StageKey = 'extracting' | 'eng_review' | 'ready' | 'rfq_out' | 'quotes_in' | 'awarded' | 'failed';
type Owner = 'orbit' | 'engineering' | 'purchasing';

const STAGES: { key: Exclude<StageKey, 'failed'>; label: string; owner: Owner; tone: Tone }[] = [
  { key: 'extracting', label: 'Reading drawing', owner: 'orbit', tone: 'neutral' },
  { key: 'eng_review', label: 'Engineering check', owner: 'engineering', tone: 'warn' },
  { key: 'ready', label: 'Ready to source', owner: 'purchasing', tone: 'brand' },
  { key: 'rfq_out', label: 'Quotes requested', owner: 'purchasing', tone: 'buy' },
  { key: 'quotes_in', label: 'Quotes in', owner: 'purchasing', tone: 'warn' },
  { key: 'awarded', label: 'Quote accepted', owner: 'purchasing', tone: 'positive' },
];

const OWNER_LABEL: Record<Owner, string> = { orbit: 'Orbit', engineering: 'Engineering', purchasing: 'Purchasing' };

function stageOf(bom: Bom, rfqs: RfqDraft[]): StageKey {
  if (bom.status === 'failed') return 'failed';
  if (bom.status === 'extracting') return 'extracting';
  if (bom.status === 'needs_review') return 'eng_review';
  const mine = rfqs.filter((r) => r.bom_id === bom.id);
  if (mine.length === 0) return 'ready';
  const pricedRows = new Set(mine.filter((r) => r.quote != null).map((r) => r.bom_row));
  if (bom.rows.length > 0 && pricedRows.size >= bom.rows.length) return 'awarded';
  if (mine.some((r) => r.status === 'quoted' || r.status === 'needs_review' || r.quote != null)) return 'quotes_in';
  return 'rfq_out';
}

type QueueItem = {
  key: string;
  owner: Owner;
  title: string;
  detail: string;
  when: string | null;
  href: string;
  tone: Tone;
};

function buildQueue(boms: Bom[], rfqs: RfqDraft[], projectName: (id: number) => string): QueueItem[] {
  const items: QueueItem[] = [];
  for (const b of boms) {
    const stage = stageOf(b, rfqs);
    if (stage === 'eng_review') {
      const flagged = b.rows.filter((r) => r.needs_review).length || b.review_count;
      items.push({
        key: `rev-${b.id}`,
        owner: 'engineering',
        title: `Check ${flagged} flagged line${flagged === 1 ? '' : 's'} in ${b.reference || b.source_name}`,
        detail: `${projectName(b.project)} · Orbit wasn't sure about material, size or quantity`,
        when: b.created_at,
        href: `/boms/${b.id}`,
        tone: 'warn',
      });
    } else if (stage === 'ready') {
      items.push({
        key: `src-${b.id}`,
        owner: 'purchasing',
        title: `Source ${b.rows.length} approved part${b.rows.length === 1 ? '' : 's'} from ${b.reference || b.source_name}`,
        detail: `${projectName(b.project)} · target costs and supplier shortlist ready`,
        when: b.approved_at ?? b.created_at,
        href: `/handoff/${b.id}`,
        tone: 'brand',
      });
    }
  }
  for (const r of rfqs) {
    if (r.status === 'info_requested') {
      items.push({
        key: `info-${r.id}`,
        owner: 'engineering',
        title: `${r.supplier_name} has a question about ${r.part_number || 'a part'}`,
        detail: r.attention_reason || 'Supplier needs a spec clarified before quoting',
        when: r.replied_at,
        href: `/boms/${r.bom_id}`,
        tone: 'warn',
      });
    } else if (r.status === 'needs_review' || (r.status === 'quoted' && r.quote == null)) {
      items.push({
        key: `quote-${r.id}`,
        owner: 'purchasing',
        title: `Review quote from ${r.supplier_name} for ${r.part_number || 'a part'}`,
        detail: r.parsed_reply?.unit_price
          ? `$${r.parsed_reply.unit_price} / unit${r.parsed_reply.lead_time_days ? ` · ${r.parsed_reply.lead_time_days}d lead` : ''}`
          : 'Reply parsed, needs a decision',
        when: r.replied_at,
        href: `/boms/${r.bom_id}`,
        tone: 'positive',
      });
    } else if (r.status === 'send_failed' || r.needs_attention) {
      items.push({
        key: `att-${r.id}`,
        owner: 'purchasing',
        title: `${r.supplier_name}: ${r.status === 'send_failed' ? 'request did not send' : 'needs follow-up'}`,
        detail: r.send_error || r.attention_reason || r.part_number,
        when: r.last_checked_at ?? r.sent_at,
        href: `/boms/${r.bom_id}`,
        tone: 'negative',
      });
    }
  }
  return items.sort((a, b) => new Date(b.when ?? 0).getTime() - new Date(a.when ?? 0).getTime());
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

function formatDuration(hours: number | null | undefined) {
  if (hours == null) return '—';
  if (hours < 48) return `${hours.toFixed(0)}h`;
  return `${(hours / 24).toFixed(1)}d`;
}

function OwnerTag({ owner }: { owner: Owner }) {
  const cls =
    owner === 'engineering' ? 'text-eng' : owner === 'purchasing' ? 'text-buy' : 'text-ink-4';
  return <span className={`font-mono text-[10px] uppercase tracking-[0.06em] ${cls}`}>{OWNER_LABEL[owner]}</span>;
}

function useJson<T>(key: unknown[], path: string) {
  const apiFetch = useApiClient();
  return useQuery<T>({
    queryKey: key,
    queryFn: async () => {
      const res = await apiFetch(path);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
  });
}

export function HomePage() {
  const navigate = useNavigate();
  const { user } = useUser();
  const { lens } = useLens();

  const projects = useJson<Project[]>(['projects'], '/api/projects/');
  const boms = useJson<Bom[]>(['structured-boms', 'all'], '/api/bom/structured/');
  const rfqs = useJson<RfqDraft[]>(['rfqs', 'all'], '/api/bom/rfqs/');
  const handoff = useJson<HandoffSummary>(['handoff-summary'], '/api/parts/handoff/summary/');

  const projectName = useMemo(() => {
    const m = new Map((projects.data ?? []).map((p) => [p.id, p.name]));
    return (id: number) => m.get(id) ?? `Project ${id}`;
  }, [projects.data]);

  const allBoms = useMemo(() => boms.data ?? [], [boms.data]);
  const allRfqs = useMemo(() => rfqs.data ?? [], [rfqs.data]);

  const staged = useMemo(
    () =>
      allBoms
        .map((b) => ({ bom: b, stage: stageOf(b, allRfqs) }))
        .sort((a, b) => new Date(b.bom.created_at).getTime() - new Date(a.bom.created_at).getTime()),
    [allBoms, allRfqs],
  );
  const queue = useMemo(() => buildQueue(allBoms, allRfqs, projectName), [allBoms, allRfqs, projectName]);
  const mineFirst = useMemo(() => {
    const ownerFor: Owner = lens;
    return [...queue.filter((q) => q.owner === ownerFor), ...queue.filter((q) => q.owner !== ownerFor)];
  }, [queue, lens]);

  const partsInWork = allBoms.reduce((n, b) => n + b.rows.length, 0);
  const engWaiting = queue.filter((q) => q.owner === 'engineering').length;
  const buyWaiting = queue.filter((q) => q.owner === 'purchasing').length;
  const stageCounts = STAGES.map((s) => ({ ...s, count: staged.filter((x) => x.stage === s.key).length }));
  const maxCount = Math.max(1, ...stageCounts.map((s) => s.count));

  const loading = boms.isLoading || rfqs.isLoading;
  const firstName = user?.firstName ?? '';
  const today = new Date().toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

  const subtitle: Record<Lens, string> = {
    engineering:
      'Lines Orbit needs you to confirm, supplier questions about your drawings, and where every part sits on its way to an accepted quote.',
    purchasing:
      'Parts ready to source with a target cost, quotes waiting on a decision, and where every part sits on its way to an accepted quote.',
  };

  return (
    <div className="flex-1 h-full overflow-y-auto">
      <PageHeader
        eyebrow={
          <span className="flex items-center gap-2">
            {today}
            <span className="text-line-strong">/</span>
            <span className={lens === 'engineering' ? 'text-eng' : 'text-buy'}>{LENS_LABEL[lens]} lens</span>
          </span>
        }
        title={`${greeting()}${firstName ? `, ${firstName}` : ''}`}
        subtitle={subtitle[lens]}
        actions={
          <>
            <Btn variant="secondary" onClick={() => navigate('/estimate')}>
              <Calculator size={14} /> Import past quotes
            </Btn>
            <Btn variant="primary" onClick={() => navigate('/vault?new=1')}>
              <FileUp size={14} /> Drop in a drawing
            </Btn>
          </>
        }
      />

      <div className="px-8 py-6 space-y-5 max-w-[1440px]">
        {/* KPI strip */}
        <section className="bg-surface border border-line rounded-lg shadow-xs grid grid-cols-2 lg:grid-cols-4 divide-x divide-line">
          <Stat label="Parts in work" value={loading ? '…' : partsInWork} sub={`across ${allBoms.length} parts list${allBoms.length === 1 ? '' : 's'}`} />
          <Stat
            label="Waiting on engineering"
            value={loading ? '…' : engWaiting}
            tone={engWaiting > 0 ? 'warn' : 'default'}
            sub={engWaiting ? 'flagged lines and supplier questions' : 'nothing blocked on a check'}
          />
          <Stat
            label="Waiting on purchasing"
            value={loading ? '…' : buyWaiting}
            tone={buyWaiting > 0 ? 'brand' : 'default'}
            sub={buyWaiting ? 'parts to source and quotes to decide' : 'no quotes waiting'}
          />
          <Stat
            label="Drawing → quote"
            value={formatDuration(handoff.data?.median_total_hours)}
            sub={
              handoff.data?.parts_timed
                ? `median over ${handoff.data.parts_timed} part${handoff.data.parts_timed === 1 ? '' : 's'}`
                : 'starts timing at the first quote'
            }
          />
        </section>

        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_380px] gap-5 items-start">
          {/* Pipeline */}
          <Panel
            eyebrow="Pipeline"
            title="Drawing to accepted quote"
            actions={
              <Btn size="sm" variant="ghost" onClick={() => navigate('/bom')}>
                All parts lists <ArrowRight size={12} />
              </Btn>
            }
          >
            <div className="grid grid-cols-6 border-b border-line">
              {stageCounts.map((s, i) => (
                <div key={s.key} className={`px-3.5 py-3 ${i > 0 ? 'border-l border-line' : ''}`}>
                  <OwnerTag owner={s.owner} />
                  <div className="text-[12px] text-ink-2 mt-1 leading-tight truncate">{s.label}</div>
                  <div className="mt-2.5 flex items-end gap-2">
                    <span className="text-[20px] leading-none font-semibold num text-ink">{s.count}</span>
                  </div>
                  <div className="mt-2 h-1 rounded-full bg-fill overflow-hidden">
                    <div
                      className={`h-full rounded-full ${s.owner === 'engineering' ? 'bg-eng' : s.owner === 'purchasing' ? 'bg-buy' : 'bg-ink-4'}`}
                      style={{ width: `${(s.count / maxCount) * 100}%`, opacity: s.count ? 1 : 0 }}
                    />
                  </div>
                </div>
              ))}
            </div>

            {loading ? (
              <div className="p-4 space-y-2">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="h-9 rounded-md bg-fill animate-pulse" />
                ))}
              </div>
            ) : staged.length === 0 ? (
              <Empty
                icon={<FileUp size={16} />}
                title="No parts lists yet"
                body="Drop a STEP file or PDF drawing into a project. Orbit reads it into a parts list with material and size, and flags what needs a check."
                action={
                  <Btn variant="primary" onClick={() => navigate('/vault?new=1')}>
                    Create a project
                  </Btn>
                }
              />
            ) : (
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="bg-canvas">
                    <th className="eyebrow text-left font-medium px-4 h-8">Parts list</th>
                    <th className="eyebrow text-left font-medium px-3 h-8">Project</th>
                    <th className="eyebrow text-left font-medium px-3 h-8">Stage</th>
                    <th className="eyebrow text-left font-medium px-3 h-8">With</th>
                    <th className="eyebrow text-right font-medium px-3 h-8">Parts</th>
                    <th className="eyebrow text-right font-medium px-4 h-8">Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {staged.slice(0, 12).map(({ bom, stage }) => {
                    const meta = STAGES.find((s) => s.key === stage);
                    return (
                      <tr
                        key={bom.id}
                        onClick={() => navigate(`/boms/${bom.id}`)}
                        className="border-t border-line hover:bg-canvas cursor-pointer"
                      >
                        <td className="px-4 h-10">
                          <div className="text-ink font-medium truncate max-w-[260px]">{bom.reference || bom.source_name}</div>
                        </td>
                        <td className="px-3 text-ink-3 truncate max-w-[180px]">{projectName(bom.project)}</td>
                        <td className="px-3">
                          {stage === 'failed' ? (
                            <Pill tone="negative" dot>Couldn't read</Pill>
                          ) : (
                            <Pill tone={meta!.tone} dot>{meta!.label}</Pill>
                          )}
                        </td>
                        <td className="px-3">{meta ? <OwnerTag owner={meta.owner} /> : <span className="text-ink-4">—</span>}</td>
                        <td className="px-3 text-right num text-ink-2">{bom.rows.length}</td>
                        <td className="px-4 text-right text-ink-4 text-[12px] num">{ago(bom.approved_at ?? bom.created_at)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </Panel>

          <div className="space-y-5">
            {/* Queue */}
            <Panel
              eyebrow="Queue"
              title={lens === 'engineering' ? 'For engineering first' : 'For purchasing first'}
              actions={<span className="text-[11px] text-ink-4 num">{queue.length} open</span>}
            >
              {loading ? (
                <div className="p-4 space-y-2">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="h-12 rounded-md bg-fill animate-pulse" />
                  ))}
                </div>
              ) : mineFirst.length === 0 ? (
                <Empty icon={<Inbox size={16} />} title="Nothing waiting" body="When a line needs a check or a supplier replies, it shows up here for the right team." />
              ) : (
                <ul className="divide-y divide-line max-h-[460px] overflow-y-auto">
                  {mineFirst.slice(0, 14).map((q) => (
                    <li key={q.key}>
                      <button
                        type="button"
                        onClick={() => navigate(q.href)}
                        className={`w-full text-left px-4 py-3 hover:bg-canvas flex gap-3 ${q.owner !== lens ? 'opacity-70' : ''}`}
                      >
                        <span
                          className={`mt-1.5 size-1.5 rounded-full shrink-0 ${
                            q.tone === 'warn' ? 'bg-warn' : q.tone === 'negative' ? 'bg-negative' : q.tone === 'positive' ? 'bg-positive' : 'bg-brand'
                          }`}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[13px] text-ink leading-snug">{q.title}</span>
                          <span className="block text-[12px] text-ink-3 truncate mt-0.5">{q.detail}</span>
                          <span className="flex items-center gap-2 mt-1.5">
                            <OwnerTag owner={q.owner} />
                            <span className="text-[11px] text-ink-4 num">{ago(q.when)}</span>
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            {/* Projects */}
            <Panel
              eyebrow="Projects"
              title="Recent"
              actions={
                <Btn size="sm" variant="ghost" onClick={() => navigate('/vault')}>
                  All <ArrowRight size={12} />
                </Btn>
              }
            >
              {(projects.data ?? []).length === 0 ? (
                <Empty icon={<FolderOpen size={16} />} title="No projects yet" />
              ) : (
                <ul className="divide-y divide-line">
                  {(projects.data ?? [])
                    .slice()
                    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
                    .slice(0, 5)
                    .map((p) => (
                      <li key={p.id}>
                        <button
                          type="button"
                          onClick={() => navigate(`/project/${p.id}`)}
                          className="w-full text-left px-4 h-11 hover:bg-canvas flex items-center gap-3"
                        >
                          <FolderOpen size={14} className="text-ink-4 shrink-0" />
                          <span className="text-[13px] text-ink truncate">{p.name}</span>
                          <span className="ml-auto text-[11.5px] text-ink-4 num shrink-0">
                            {p.file_count} file{p.file_count === 1 ? '' : 's'}
                          </span>
                        </button>
                      </li>
                    ))}
                </ul>
              )}
            </Panel>

            {handoff.data && handoff.data.median_step_hours.length > 0 && (
              <Panel eyebrow="Speed" title="Where time goes">
                <ul className="px-4 py-3 space-y-2.5">
                  {(() => {
                    const max = Math.max(...handoff.data.median_step_hours.map((s) => s.median_hours), 1);
                    return handoff.data.median_step_hours.map((s) => (
                      <li key={s.label}>
                        <div className="flex justify-between text-[12px]">
                          <span className="text-ink-2">{s.label}</span>
                          <span className="text-ink num">{formatDuration(s.median_hours)}</span>
                        </div>
                        <div className="mt-1 h-1 rounded-full bg-fill">
                          <div className="h-full rounded-full bg-ink" style={{ width: `${(s.median_hours / max) * 100}%` }} />
                        </div>
                      </li>
                    ));
                  })()}
                </ul>
              </Panel>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
