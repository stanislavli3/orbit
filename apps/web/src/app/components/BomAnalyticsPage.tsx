/**
 * BomAnalyticsPage — run-scoped analytics deck.
 *
 * Route:  /bom/:id/analytics
 *
 * Thin wrapper around <BomAnalyticsDeck> that fetches a single run by id.
 */

import { useNavigate, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Loader2, AlertTriangle } from 'lucide-react';
import { useApiClient } from '../../api/client';
import type { BomResearchRun } from '../../api/types';
import { BomAnalyticsDeck } from './BomAnalyticsDeck';
import { PageHeader, Pill } from './shell/kit';

export function BomAnalyticsPage() {
  const { id } = useParams<{ id: string }>();
  const runId = id ? Number(id) : null;
  const apiFetch = useApiClient();
  const navigate = useNavigate();

  const { data: run, isLoading, error } = useQuery<BomResearchRun>({
    queryKey: ['bom-run', runId],
    queryFn: async () => {
      const res = await apiFetch(`/api/bom/runs/${runId}/`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    enabled: runId !== null,
  });

  if (runId === null || Number.isNaN(runId)) {
    return (
      <div className="flex-1 flex items-center justify-center bg-canvas">
        <div className="text-[13px] text-ink-3">Invalid run id.</div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-auto bg-canvas">
      <PageHeader
        eyebrow={
          <button
            onClick={() => navigate(`/bom/${runId}`)}
            className="inline-flex items-center gap-1.5 hover:text-ink transition-colors"
            title="Back to run"
          >
            <ArrowLeft className="w-3 h-3" strokeWidth={2} />
            <span className="num">BOM run #{runId}</span>
          </button>
        }
        title="BOM analytics"
        subtitle={`Spend, supply-base and risk review for run #${runId} · ${new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}`}
        actions={<Pill tone="neutral">Confidential · Draft</Pill>}
      />

      <div className="max-w-[1400px] mx-auto px-8 py-6">
        {isLoading && (
          <div className="flex items-center justify-center py-24 gap-2 text-[13px] text-ink-3">
            <Loader2 className="w-4 h-4 animate-spin" />
            Loading run data…
          </div>
        )}
        {error && (
          <div className="rounded-lg border border-negative-line bg-negative-soft px-4 py-3 flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 text-negative" />
            <p className="text-[13px] text-ink">Could not load this run.</p>
          </div>
        )}
        {run && <BomAnalyticsDeck run={run} />}
      </div>
    </div>
  );
}
