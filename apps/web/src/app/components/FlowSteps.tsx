import { useQuery } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { useApiClient } from '../../api/client';
import type { Bom, RfqDraft } from '../../api/types';
import { STAGES, stageOf } from '../lib/pipeline';

/** The parts list's RFQs: shared by the step bar and the buyer workspace. */
export function useBomRfqs(bomId: number | undefined) {
  const apiFetch = useApiClient();
  return useQuery<RfqDraft[]>({
    queryKey: ['rfqs', 'bom', bomId],
    queryFn: async () => {
      const res = await apiFetch(`/api/bom/rfqs/?bom=${bomId}`);
      if (!res.ok) throw new Error('Could not load RFQs.');
      return res.json();
    },
    enabled: bomId != null,
  });
}

/**
 * Where this parts list is between "drawing uploaded" and "quote accepted",
 * and which team has it. Same stages as the Home pipeline.
 */
export function FlowSteps({ bom }: { bom: Bom }) {
  const { data: rfqs = [] } = useBomRfqs(bom.id);
  const stage = stageOf(bom, rfqs);
  const current = STAGES.findIndex((s) => s.key === stage);
  return (
    <ol className="flex items-stretch bg-surface border border-line rounded-lg shadow-xs overflow-hidden" aria-label="Progress">
      {STAGES.map((s, i) => {
        const done = stage !== 'failed' && i < current;
        const here = i === current;
        const ownerColor = s.owner === 'engineering' ? 'text-eng' : s.owner === 'purchasing' ? 'text-buy' : 'text-ink-4';
        return (
          <li
            key={s.key}
            aria-current={here ? 'step' : undefined}
            className={`flex-1 min-w-0 px-3 py-2 ${i > 0 ? 'border-l border-line' : ''} ${here ? 'bg-fill-2' : ''}`}
          >
            <div className={`font-mono text-[9.5px] uppercase tracking-[0.06em] ${ownerColor}`}>
              {s.owner === 'orbit' ? 'Orbit' : s.owner === 'engineering' ? 'Engineering' : 'Purchasing'}
            </div>
            <div
              className={`mt-0.5 flex items-center gap-1 text-[12px] leading-tight truncate ${
                here ? 'text-ink font-semibold' : done ? 'text-ink-2' : 'text-ink-4'
              }`}
            >
              {done && <Check className="size-3 text-positive shrink-0" />}
              {s.label}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
