import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, X } from 'lucide-react';
import { toast } from 'sonner';
import { useApiClient } from '../../api/client';
import type { DesignChange, MembersResponse } from '../../api/types';
import { Btn, Empty, PageHeader, Panel, Pill, type Tone } from './shell/kit';

const STATE_TONE: Record<DesignChange['state'], Tone> = {
  pending: 'warn',
  approved: 'positive',
  rejected: 'negative',
};

const input =
  'h-8 bg-surface border border-line rounded-md px-2.5 text-[13px] text-ink placeholder:text-ink-4 hover:border-line-strong focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15';

async function errorText(res: Response) {
  try {
    const body = await res.json();
    return body.detail ?? JSON.stringify(body);
  } catch {
    return `Request failed (${res.status})`;
  }
}

function ChangeCard({ change, base, canReview, onDone }: {
  change: DesignChange; base: string; canReview: boolean; onDone: () => void;
}) {
  const apiFetch = useApiClient();
  const [comment, setComment] = useState('');
  const [part, setPart] = useState(change.parts[0] ?? '');
  const [baseline, setBaseline] = useState('');
  const [busy, setBusy] = useState(false);
  const latest = change.interference_checks[change.interference_checks.length - 1];

  const post = async (path: string, body: object) => {
    setBusy(true);
    try {
      const res = await apiFetch(`${base}/changes/${change.id}/${path}`, { method: 'POST', body: JSON.stringify(body) });
      if (!res.ok) toast.error(await errorText(res));
      onDone();
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="bg-surface border border-line rounded-lg shadow-xs">
      <div className="flex items-start justify-between gap-4 px-4 py-3 border-b border-line">
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-ink">{change.title}</p>
          <p className="text-[12px] text-ink-3 mt-0.5">
            by {change.author} · <span className="num">{new Date(change.created_at).toLocaleString()}</span>
            {change.parts.length > 0 && ` · parts: ${change.parts.join(', ')}`}
            {change.files.length > 0 && ` · ${change.files.length} file(s)`}
          </p>
          {change.description && <p className="text-[13px] text-ink-2 mt-1.5">{change.description}</p>}
        </div>
        <Pill tone={STATE_TONE[change.state]} dot><span className="capitalize">{change.state}</span></Pill>
      </div>

      {canReview && change.state === 'pending' && (
        <div className="flex gap-2 px-4 py-3 border-b border-line">
          <input className={`${input} flex-1`} placeholder="Review comment" value={comment} onChange={(e) => setComment(e.target.value)} />
          <Btn variant="primary" disabled={busy} onClick={() => post('decision/', { decision: 'approved', comment })}>
            <Check className="size-3.5" /> Approve
          </Btn>
          <Btn disabled={busy} className="text-negative! hover:border-negative-line!" onClick={() => post('decision/', { decision: 'rejected', comment })}>
            <X className="size-3.5" /> Reject
          </Btn>
        </div>
      )}

      <div className="px-4 py-3 border-b border-line">
        <p className="eyebrow mb-2">Interference check · bounding-box approximation, prototype</p>
        <div className="flex gap-2 items-center">
          <input className={input} placeholder="Changed part" value={part} onChange={(e) => setPart(e.target.value)} />
          <input className={`${input} w-44 num`} type="number" placeholder="Manual baseline (min)" value={baseline} onChange={(e) => setBaseline(e.target.value)} />
          <Btn disabled={busy || !part} onClick={() => post('interference/', { changed_part: part, manual_baseline_minutes: baseline || null })}>
            Run interference check
          </Btn>
        </div>
        {latest && (
          <div className="mt-3 text-[12px]">
            <p className="text-ink-3">
              {latest.changed_part} vs <span className="num">{latest.results.length}</span> neighbours from {latest.source} · <span className="num">{latest.elapsed_ms.toFixed(2)} ms</span>
              {latest.manual_baseline_minutes != null && <span className="num"> (manual baseline {latest.manual_baseline_minutes} min)</span>}
            </p>
            <ul className="mt-2 divide-y divide-line border border-line rounded-md">
              {latest.results.map((r) => (
                <li key={r.part_b} className="flex items-center gap-3 px-3 h-8">
                  <span className="text-ink">{r.part_a} ↔ {r.part_b}</span>
                  <span className="flex-1" />
                  {r.interferes ? (
                    <Pill tone="negative" dot>Interferes · <span className="num">{r.overlap_volume} mm³</span></Pill>
                  ) : (
                    <Pill tone="positive" dot>Clear</Pill>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="px-4 py-3">
        <p className="eyebrow mb-2">History</p>
        <ol className="border-l border-line pl-3 space-y-1">
          {change.events.map((e) => (
            <li key={e.id} className="text-[12px] text-ink-2">
              <span className="num text-ink-4">{new Date(e.created_at).toLocaleString()}</span>{' '}
              <span className="font-medium text-ink">{e.actor}</span> {e.action.replace('_', ' ')}
              {e.comment && <span className="text-ink-3"> — {e.comment}</span>}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

export function DesignReviewPage() {
  const { id } = useParams();
  const apiFetch = useApiClient();
  const queryClient = useQueryClient();
  const base = `/api/review/${id}`;
  const [title, setTitle] = useState('');
  const [parts, setParts] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'designer' | 'reviewer'>('reviewer');

  const { data: members } = useQuery<MembersResponse>({
    queryKey: ['review-members', id],
    queryFn: async () => (await apiFetch(`${base}/members/`)).json(),
  });
  const { data: changes = [] } = useQuery<DesignChange[]>({
    queryKey: ['review-changes', id],
    queryFn: async () => (await apiFetch(`${base}/changes/`)).json(),
  });
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['review-changes', id] });
    queryClient.invalidateQueries({ queryKey: ['review-members', id] });
  };

  const canSubmit = members?.is_owner || members?.my_role === 'designer';
  const canReview = members?.my_role === 'reviewer';

  const submit = async () => {
    const res = await apiFetch(`${base}/changes/`, {
      method: 'POST',
      body: JSON.stringify({ title, parts: parts.split(',').map((p) => p.trim()).filter(Boolean) }),
    });
    if (!res.ok) return toast.error(await errorText(res));
    setTitle('');
    setParts('');
    refresh();
  };

  const addMember = async () => {
    const res = await apiFetch(`${base}/members/`, { method: 'POST', body: JSON.stringify({ email, role }) });
    if (!res.ok) return toast.error(await errorText(res));
    setEmail('');
    refresh();
  };

  return (
    <div className="flex-1 min-w-0 flex flex-col h-full bg-canvas">
      <PageHeader
        eyebrow={
          <Link to={`/project/${id}`} className="inline-flex items-center gap-1 hover:text-ink">
            <ArrowLeft className="size-3" /> Back to project
          </Link>
        }
        title="Design review"
        subtitle="Changes, approvals and interference checks for this project."
      />
      <div className="flex-1 overflow-y-auto px-8 py-6 space-y-4 max-w-5xl">
        <Panel
          title="Team roles"
          actions={members?.my_role && <Pill tone="brand"><span className="capitalize">You: {members.my_role}</span></Pill>}
        >
          <ul className="divide-y divide-line">
            {members?.members.map((m) => (
              <li key={m.id} className="flex items-center justify-between px-4 h-9 text-[13px]">
                <span className="text-ink">{m.username}</span>
                <span className="text-ink-3 capitalize">{m.role}</span>
              </li>
            ))}
            {members?.members.length === 0 && <li className="px-4 h-9 flex items-center text-[13px] text-ink-4">No members yet.</li>}
          </ul>
          {members?.is_owner && (
            <div className="flex gap-2 px-4 py-3 border-t border-line">
              <input className={`${input} flex-1`} placeholder="Teammate email" value={email} onChange={(e) => setEmail(e.target.value)} />
              <select className={input} value={role} onChange={(e) => setRole(e.target.value as 'designer' | 'reviewer')}>
                <option value="designer">Designer</option>
                <option value="reviewer">Reviewer</option>
              </select>
              <Btn variant="primary" disabled={!email} onClick={addMember}>Assign</Btn>
            </div>
          )}
        </Panel>

        {canSubmit && (
          <Panel title="Submit a change" bodyClassName="flex gap-2 p-4">
            <input className={`${input} flex-1`} placeholder="Change title" value={title} onChange={(e) => setTitle(e.target.value)} />
            <input className={`${input} flex-1`} placeholder="Parts (comma separated, e.g. ORB-1042)" value={parts} onChange={(e) => setParts(e.target.value)} />
            <Btn variant="brand" disabled={!title} onClick={submit}>Submit change</Btn>
          </Panel>
        )}

        {changes.length === 0 && (
          <div className="bg-surface border border-line rounded-lg">
            <Empty title="No changes submitted yet." />
          </div>
        )}
        {changes.map((c) => (
          <ChangeCard key={c.id} change={c} base={base} canReview={canReview} onDone={refresh} />
        ))}
      </div>
    </div>
  );
}
