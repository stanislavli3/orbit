import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Loader2, Package } from 'lucide-react';
import { useApiClient } from '../../api/client';
import type { BomResearchRun, Project } from '../../api/types';
import { Empty, PageHeader, Pill, type Tone } from './shell/kit';

type StatusKey = BomResearchRun['status'];

const STATUS_CFG: Record<StatusKey, { label: string; tone: Tone }> = {
  gathering_inputs:    { label: 'Gathering inputs',  tone: 'neutral' },
  researching:         { label: 'Researching',       tone: 'brand' },
  generating_report:   { label: 'Generating report', tone: 'brand' },
  awaiting_team_input: { label: 'Awaiting input',    tone: 'warn' },
  completed:           { label: 'Completed',         tone: 'positive' },
  failed:              { label: 'Failed',            tone: 'negative' },
};

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

const FILTERS = [
  { value: 'all',    label: 'All'       },
  { value: 'active', label: 'Active'    },
  { value: 'done',   label: 'Completed' },
  { value: 'failed', label: 'Failed'    },
] as const;

type FilterValue = typeof FILTERS[number]['value'];

function matchesFilter(run: BomResearchRun, f: FilterValue): boolean {
  if (f === 'all') return true;
  if (f === 'done') return run.status === 'completed';
  if (f === 'failed') return run.status === 'failed';
  return run.status !== 'completed' && run.status !== 'failed';
}

export function BomAgentPage() {
  const apiFetch = useApiClient();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<FilterValue>('all');

  const { data: runs = [], isLoading: runsLoading } = useQuery<BomResearchRun[]>({
    queryKey: ['bom-runs', 'all'],
    queryFn: async () => {
      const res = await apiFetch('/api/bom/runs/');
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    refetchInterval: (query) => {
      const data = query.state.data as BomResearchRun[] | undefined;
      return data?.some((r) => r.status === 'researching' || r.status === 'generating_report') ? 10_000 : false;
    },
  });

  const { data: projects = [] } = useQuery<Project[]>({
    queryKey: ['projects'],
    queryFn: async () => {
      const res = await apiFetch('/api/projects/');
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
  });

  const projectsById = useMemo(() => {
    const m = new Map<number, Project>();
    for (const p of projects) m.set(p.id, p);
    return m;
  }, [projects]);

  const visible = useMemo(() => {
    return runs
      .filter((r) => matchesFilter(r, filter))
      .slice()
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }, [runs, filter]);

  return (
    <div className="flex-1 overflow-auto bg-canvas">
      <PageHeader
        eyebrow="Sourcing"
        title="Supplier research"
        subtitle="Every BOM research run across your projects, with status and cost."
      />
      <div className="max-w-[1400px] mx-auto px-8 py-6">
        <div className="inline-flex items-center p-0.5 mb-4 rounded-md border border-line bg-fill">
          {FILTERS.map((f) => {
            const active = filter === f.value;
            const count = runs.filter((r) => matchesFilter(r, f.value)).length;
            return (
              <button
                key={f.value}
                onClick={() => setFilter(f.value)}
                className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[4px] text-[12px] font-medium transition-colors ${
                  active ? 'bg-surface text-ink shadow-xs' : 'text-ink-3 hover:text-ink'
                }`}
              >
                {f.label} <span className="num text-ink-4">{count}</span>
              </button>
            );
          })}
        </div>

        <div className="bg-surface rounded-lg border border-line shadow-xs overflow-hidden">
          {runsLoading ? (
            <div className="flex items-center justify-center py-16 text-ink-3 text-[13px] gap-2">
              <Loader2 className="w-4 h-4 animate-spin" /> Loading runs…
            </div>
          ) : visible.length === 0 ? (
            <Empty
              icon={<Package className="w-4 h-4" strokeWidth={1.75} />}
              title={filter === 'all' ? 'No BOM runs yet' : 'Nothing here'}
              body={
                filter === 'all'
                  ? 'Open a project and click "Generate BOM" to start.'
                  : `No ${FILTERS.find((f) => f.value === filter)?.label.toLowerCase()} runs.`
              }
            />
          ) : (
            <table className="w-full text-[13px]">
              <thead className="bg-canvas border-b border-line">
                <tr className="h-8">
                  <th className="eyebrow font-medium text-left px-4">Run</th>
                  <th className="eyebrow font-medium text-left px-4">Project</th>
                  <th className="eyebrow font-medium text-left px-4">Status</th>
                  <th className="eyebrow font-medium text-right px-4 w-24">Parts</th>
                  <th className="eyebrow font-medium text-right px-4 w-36">Created</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((run) => {
                  const project = projectsById.get(run.project);
                  const cfg = STATUS_CFG[run.status] ?? STATUS_CFG.gathering_inputs;
                  const spinning = run.status === 'researching' || run.status === 'generating_report';
                  return (
                    <tr
                      key={run.id}
                      onClick={() => navigate(`/bom/${run.id}`)}
                      className="h-10 border-t border-line first:border-t-0 hover:bg-canvas cursor-pointer transition-colors"
                    >
                      <td className="px-4 font-medium text-ink num">Run #{run.id}</td>
                      <td className="px-4 text-ink-2">{project?.name ?? `Project #${run.project}`}</td>
                      <td className="px-4">
                        <Pill tone={cfg.tone} dot={!spinning}>
                          {spinning && <Loader2 className="w-3 h-3 animate-spin" />}
                          {cfg.label}
                        </Pill>
                      </td>
                      <td className="px-4 text-right num text-ink-2">{run.line_items.length}</td>
                      <td className="px-4 text-right num text-ink-3">{formatDate(run.created_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
