import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Loader2, Radio, AlertCircle, BarChart3 } from 'lucide-react';
import { useApiClient } from '../../api/client';
import type { BomResearchRun, Project, BomQuestion } from '../../api/types';
import { BomLivePanel } from './BomLivePanel';
import { BomQuestionsPanel } from './BomQuestionsPanel';
import { BomEmailPanel, type BomEmailComposerTrigger } from './BomEmailPanel';
import { BomResultsPanel } from './BomResultsPanel';
import { Btn, PageHeader, Pill, type Tone } from './shell/kit';

function statusChip(status: BomResearchRun['status']): { label: string; tone: Tone; spin: boolean } {
  switch (status) {
    case 'gathering_inputs':    return { label: 'Gathering inputs',  tone: 'neutral',  spin: false };
    case 'researching':         return { label: 'Researching',       tone: 'brand',    spin: true  };
    case 'generating_report':   return { label: 'Generating report', tone: 'brand',    spin: true  };
    case 'awaiting_team_input': return { label: 'Awaiting input',    tone: 'warn',     spin: false };
    case 'completed':           return { label: 'Completed',         tone: 'positive', spin: false };
    case 'failed':              return { label: 'Failed',            tone: 'negative', spin: false };
  }
}

export function BomRunPage() {
  const { id } = useParams<{ id: string }>();
  const runId = id ? Number(id) : null;
  const apiFetch = useApiClient();
  const navigate = useNavigate();

  const [questionsOpen, setQuestionsOpen] = useState(false);
  const [liveOpen, setLiveOpen] = useState(false);
  const [emailComposerTrigger, setEmailComposerTrigger] = useState<BomEmailComposerTrigger | null>(null);

  const { data: run, isLoading, error } = useQuery<BomResearchRun>({
    queryKey: ['bom-run', runId],
    queryFn: async () => {
      const res = await apiFetch(`/api/bom/runs/${runId}/`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    enabled: runId !== null,
    refetchInterval: (query) => {
      const data = query.state.data as BomResearchRun | undefined;
      return data && (data.status === 'researching' || data.status === 'generating_report') ? 3_000 : false;
    },
  });

  const { data: project } = useQuery<Project>({
    queryKey: ['project', run?.project],
    queryFn: async () => {
      const res = await apiFetch(`/api/projects/${run!.project}/`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    enabled: !!run?.project,
  });

  const runs = useMemo(() => (run ? [run] : []), [run]);
  const chip = run ? statusChip(run.status) : null;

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
            onClick={() => navigate('/bom')}
            className="inline-flex items-center gap-1.5 hover:text-ink transition-colors"
            title="Back to BOM runs"
          >
            <ArrowLeft className="w-3 h-3" strokeWidth={2} />
            Supplier research
          </button>
        }
        title={<span className="num">BOM run #{runId}</span>}
        subtitle={
          <span className="flex items-center gap-2.5 flex-wrap">
            {chip && (
              <Pill tone={chip.tone} dot={!chip.spin}>
                {chip.spin && <Loader2 className="w-3 h-3 animate-spin" />}
                {chip.label}
              </Pill>
            )}
            <span className="text-ink-3">
              {project
                ? <>Project: <button className="text-ink-2 hover:text-brand underline-offset-2 hover:underline" onClick={() => navigate(`/project/${project.id}`)}>{project.name}</button></>
                : run ? `Project #${run.project}` : '—'}
            </span>
          </span>
        }
        actions={
          <>
            <Btn onClick={() => setQuestionsOpen(true)} disabled={!run}>
              <AlertCircle className="w-3.5 h-3.5" strokeWidth={1.75} />
              Questions
            </Btn>
            <Btn onClick={() => setLiveOpen(true)} disabled={!run}>
              <Radio className="w-3.5 h-3.5" strokeWidth={1.75} />
              Live feed
            </Btn>
            <Btn variant="primary" onClick={() => navigate(`/bom/${runId}/analytics`)} disabled={!run}>
              <BarChart3 className="w-3.5 h-3.5" strokeWidth={1.75} />
              View analytics
            </Btn>
          </>
        }
      />

      <div className="max-w-[1400px] mx-auto px-8 py-6">
        {/* Main content */}
        {isLoading && !run ? (
          <div className="flex items-center justify-center py-24 text-[13px] text-ink-3 gap-2">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading run…
          </div>
        ) : error || !run ? (
          <div className="flex items-center justify-center py-24 text-[13px] text-ink-3">
            Could not load this run.
          </div>
        ) : (
          <>
            <BomEmailPanel
              runId={run.id}
              runStatus={run.status}
              composerTrigger={emailComposerTrigger}
              onComposerTriggerHandled={() => setEmailComposerTrigger(null)}
            />

            <BomResultsPanel
              runs={runs}
              selectedRun={run}
              selectedRunId={run.id}
              onSelectRun={() => { /* single-run view; selection is a no-op */ }}
            />
          </>
        )}
      </div>

      {/* Overlays */}
      {questionsOpen && run && (
        <BomQuestionsPanel
          runId={run.id}
          onClose={() => setQuestionsOpen(false)}
          onComplete={() => setQuestionsOpen(false)}
          onDraftEmail={(question: BomQuestion) => {
            setEmailComposerTrigger({ type: 'question', question, nonce: Date.now() });
          }}
        />
      )}

      {liveOpen && run && (
        <BomLivePanel
          runId={run.id}
          initialRun={run}
          onClose={() => setLiveOpen(false)}
        />
      )}
    </div>
  );
}
