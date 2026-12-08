import { useState } from 'react';
import { Pencil, ShoppingCart } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useApiClient } from '../../api/client';
import type { Project } from '../../api/types';
import { Btn } from './shell/kit';

const PLACEHOLDER =
  'How should Orbit source this project? e.g. "Printing at home on a Prusa MK4 (FDM) with PLA. ' +
  'Prefer Amazon or the Prusa store, no AliExpress. Need 4 copies, budget $40."';

/** Free-text context that steers the sourcing agent and Ask Orbit for one project. */
export function SourcingContextCard({ project }: { project: Project }) {
  const apiFetch = useApiClient();
  const queryClient = useQueryClient();
  const saved = project.sourcing_context ?? '';
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(saved);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      const res = await apiFetch(`/api/projects/${project.id}/`, {
        method: 'PATCH',
        body: JSON.stringify({ sourcing_context: draft.trim() }),
      });
      if (!res.ok) throw new Error(`Save failed (${res.status})`);
      await queryClient.invalidateQueries({ queryKey: ['project', String(project.id)] });
      setEditing(false);
      toast.success('Sourcing context saved. New sourcing runs will use it.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const harsh = project.harsh_environment ?? false;
  const [savingHarsh, setSavingHarsh] = useState(false);
  const toggleHarsh = async (value: boolean) => {
    setSavingHarsh(true);
    try {
      const res = await apiFetch(`/api/projects/${project.id}/`, {
        method: 'PATCH',
        body: JSON.stringify({ harsh_environment: value }),
      });
      if (!res.ok) throw new Error(`Save failed (${res.status})`);
      await queryClient.invalidateQueries({ queryKey: ['project', String(project.id)] });
      await queryClient.invalidateQueries({ queryKey: ['bom-handoff'] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSavingHarsh(false);
    }
  };

  return (
    <div className="w-full mb-4 flex items-start gap-4 px-4 py-3.5 bg-surface border border-line rounded-lg shadow-xs">
      <div className="size-9 rounded-md bg-brand-soft border border-brand-line flex items-center justify-center shrink-0">
        <ShoppingCart className="size-4 text-brand" strokeWidth={1.75} />
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between gap-3">
          <span className="text-[13px] font-medium text-ink">Sourcing context</span>
          {!editing && (
            <Btn size="sm" variant="ghost" onClick={() => { setDraft(saved); setEditing(true); }}>
              <Pencil className="size-3.5" strokeWidth={1.75} />
              {saved ? 'Edit' : 'Add'}
            </Btn>
          )}
        </div>
        {editing ? (
          <div className="mt-2">
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={PLACEHOLDER}
              rows={3}
              maxLength={1500}
              autoFocus
              className="w-full text-[13px] text-ink bg-canvas border border-line rounded-md px-3 py-2 focus:outline-none focus:border-line-strong resize-y"
            />
            <div className="mt-2 flex items-center gap-2">
              <Btn size="sm" variant="brand" onClick={save} disabled={saving}>
                {saving ? 'Saving…' : 'Save'}
              </Btn>
              <Btn size="sm" variant="ghost" onClick={() => setEditing(false)} disabled={saving}>
                Cancel
              </Btn>
              <span className="ml-auto text-[11px] text-ink-3 num">{draft.length}/1500</span>
            </div>
          </div>
        ) : (
          <p className="mt-0.5 text-[13px] text-ink-2 whitespace-pre-wrap">
            {saved || 'Not set. Tell Orbit your process, material, preferred stores and budget; sourcing follows it.'}
          </p>
        )}
        <label
          className="mt-2.5 inline-flex items-center gap-1.5 text-[12.5px] text-ink-2 cursor-pointer select-none"
          title="Used wet, salty or outdoors: flag touching metals that corrode each other at a smaller gap (0.15 V instead of 0.25 V)"
        >
          <input
            type="checkbox"
            checked={harsh}
            disabled={savingHarsh}
            onChange={(e) => toggleHarsh(e.target.checked)}
            className="size-3.5 accent-brand"
          />
          Harsh environment
          <span className="text-ink-4">: wet, salty or outdoor use; stricter check for metals that corrode each other</span>
        </label>
      </div>
    </div>
  );
}
