/**
 * ProjectAnalyticsPage — BOM analytics scoped to a project.
 *
 * Route:  /project/:id/analytics
 *
 * Lists all BOM runs for the project, defaults to the most recent completed
 * one, and lets the user switch between them. Reuses <BomAnalyticsDeck>.
 */

import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Loader2, AlertTriangle, Package, ChevronDown } from 'lucide-react';
import { useApiClient } from '../../api/client';
import type { BomResearchRun, Project } from '../../api/types';
import { BomAnalyticsDeck, computeAnalyticsSummary, formatCurrency } from './BomAnalyticsDeck';
import { Btn, Empty, PageHeader, Pill, type Tone } from './shell/kit';

function runLabel(run: BomResearchRun): string {
  const d = new Date(run.created_at);
  const when = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  return `Run #${run.id} · ${when}`;
}

function runTone(status: BomResearchRun['status']): Tone {
  if (status === 'completed') return 'positive';
  if (status === 'failed') return 'negative';
  if (status === 'awaiting_team_input') return 'warn';
  return 'brand';
}

export function ProjectAnalyticsPage() {
  const { id } = useParams<{ id: string }>();
  const projectId = id ? Number(id) : null;
  const apiFetch = useApiClient();
  const navigate = useNavigate();
  const [selectedRunId, setSelectedRunId] = useState<number | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  const { data: project } = useQuery<Project>({
    queryKey: ['project', projectId],
    queryFn: async () => {
      const res = await apiFetch(`/api/projects/${projectId}/`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    enabled: projectId !== null,
  });

  // List of runs (metadata only; line_items come via run detail)
  const { data: runs = [], isLoading: runsLoading } = useQuery<BomResearchRun[]>({
    queryKey: ['bom-runs', 'project', projectId],
    queryFn: async () => {
      const res = await apiFetch(`/api/bom/runs/?project_id=${projectId}`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    enabled: projectId !== null,
  });

  // Default selection: latest completed run, else latest of any status.
  const defaultRunId = useMemo(() => {
    if (!runs.length) return null;
    const sorted = [...runs].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    const completed = sorted.find((r) => r.status === 'completed');
    return (completed ?? sorted[0]).id;
  }, [runs]);

  const effectiveRunId = selectedRunId ?? defaultRunId;

  // Full detail (line_items + quotes) for the selected run
  const { data: selectedRun, isLoading: runLoading, error: runError } = useQuery<BomResearchRun>({
    queryKey: ['bom-run', effectiveRunId],
    queryFn: async () => {
      const res = await apiFetch(`/api/bom/runs/${effectiveRunId}/`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    enabled: effectiveRunId !== null,
  });

  const currentLabel = runs.find((r) => r.id === effectiveRunId)
    ? runLabel(runs.find((r) => r.id === effectiveRunId)!)
    : 'Select a run';

  if (projectId === null || Number.isNaN(projectId)) {
    return (
      <div className="flex-1 flex items-center justify-center bg-canvas">
        <div className="text-[13px] text-ink-3">Invalid project id.</div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-auto bg-canvas">
      <PageHeader
        eyebrow={
          <button
            onClick={() => navigate(`/project/${projectId}`)}
            className="eyebrow inline-flex items-center gap-1 hover:text-ink transition-colors"
            title="Back to project"
          >
            <ArrowLeft className="size-3" strokeWidth={2} />
            BOM analytics
          </button>
        }
        title={project?.name ?? 'Project'}
        subtitle={
          runs.length > 0
            ? `${runs.length} BOM run${runs.length !== 1 ? 's' : ''} on record · prepared ${new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}`
            : 'No BOM runs yet for this project'
        }
        actions={
          runs.length > 0 && (
            <div className="relative">
              <Btn onClick={() => setPickerOpen((v) => !v)}>
                <Package className="size-3.5 text-ink-3" strokeWidth={1.75} />
                <span className="num">{currentLabel}</span>
                <ChevronDown className="size-3.5 text-ink-4" />
              </Btn>
              {pickerOpen && (
                <div className="absolute right-0 mt-1 w-64 rounded-lg z-50 overflow-hidden bg-surface border border-line shadow-md py-1">
                  {[...runs].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()).map((r) => {
                    const active = r.id === effectiveRunId;
                    return (
                      <button
                        key={r.id}
                        onClick={() => { setSelectedRunId(r.id); setPickerOpen(false); }}
                        className={`w-full text-left px-3 h-11 flex items-center justify-between gap-2 transition-colors ${
                          active ? 'bg-brand-soft' : 'hover:bg-canvas'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className={`text-[12.5px] font-medium num ${active ? 'text-brand-strong' : 'text-ink'}`}>Run #{r.id}</p>
                          <p className="text-[11.5px] text-ink-3 num">
                            {new Date(r.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                          </p>
                        </div>
                        <Pill tone={runTone(r.status)} dot>{r.status.replace(/_/g, ' ')}</Pill>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )
        }
      />

      <div className="max-w-[1400px] mx-auto px-8 py-6">
        {runsLoading && (
          <div className="flex items-center justify-center py-24 gap-2 text-ink-3">
            <Loader2 className="size-4 animate-spin" />
            <span className="text-[13px]">Loading runs…</span>
          </div>
        )}

        {!runsLoading && runs.length === 0 && (
          <div className="rounded-lg border border-line bg-surface shadow-xs">
            <Empty
              icon={<Package className="size-4" strokeWidth={1.75} />}
              title="No BOM runs yet for this project"
              body={'Analytics appear once you generate your first BOM. Head back to the project and click "Generate BOM".'}
              action={
                <Btn variant="primary" onClick={() => navigate(`/project/${projectId}`)}>
                  Back to project
                </Btn>
              }
            />
          </div>
        )}

        {runs.length > 0 && runLoading && !selectedRun && (
          <div className="flex items-center justify-center py-24 gap-2 text-ink-3">
            <Loader2 className="size-4 animate-spin" />
            <span className="text-[13px]">Loading run details…</span>
          </div>
        )}

        {runError && (
          <div className="rounded-lg border border-negative-line bg-negative-soft p-4 flex items-start gap-3">
            <AlertTriangle className="size-4 shrink-0 mt-0.5 text-negative" />
            <p className="text-[13px] text-ink">Could not load the selected run.</p>
          </div>
        )}

        {selectedRun && <BomAnalyticsDeck run={selectedRun} />}
      </div>
    </div>
  );
}

// Re-export for use in CTA cards
export { computeAnalyticsSummary, formatCurrency };
