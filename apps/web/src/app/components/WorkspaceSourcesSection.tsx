import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2, FolderOpen, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { useApiClient } from '../../api/client';
import type { SupplierSetting, WorkspaceSourceKind, WorkspaceSourcesOverview } from '../../api/types';
import { Pill } from './shell/kit';

function Toggle({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button type="button" aria-label={label} aria-pressed={on} onClick={onClick}
      className={`relative w-8 h-[18px] rounded-full transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/25 ${on ? 'bg-ink' : 'bg-line-strong'}`}>
      <span className={`absolute top-0.5 size-3.5 bg-white rounded-full shadow-xs transition-transform ${on ? 'translate-x-4' : 'translate-x-0.5'}`} />
    </button>
  );
}

const CONTROL =
  'h-8 bg-surface border border-line rounded-md text-[13px] text-ink placeholder:text-ink-4 hover:border-line-strong focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15 transition-colors';

/** Settings -> Workspace sources (SCRUM-52): folders, systems, cost imports and the AVL. */
export function WorkspaceSourcesSection() {
  const apiFetch = useApiClient();
  const qc = useQueryClient();
  const [kind, setKind] = useState<WorkspaceSourceKind>('local_folder');
  const [name, setName] = useState('');
  const [location, setLocation] = useState('');
  const [supplierFilter, setSupplierFilter] = useState('');

  const { data: overview } = useQuery<WorkspaceSourcesOverview>({
    queryKey: ['workspace-sources'],
    queryFn: async () => {
      const res = await apiFetch('/api/parts/sources/');
      if (!res.ok) throw new Error('Failed to load sources');
      return res.json();
    },
  });

  const { data: suppliers = [] } = useQuery<SupplierSetting[]>({
    queryKey: ['supplier-settings'],
    queryFn: async () => {
      const res = await apiFetch('/api/parts/suppliers/');
      if (!res.ok) throw new Error('Failed to load suppliers');
      return res.json();
    },
  });

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['workspace-sources'] });
    void qc.invalidateQueries({ queryKey: ['supplier-settings'] });
  };

  const addSource = useMutation({
    mutationFn: async () => {
      const res = await apiFetch('/api/parts/sources/', {
        method: 'POST',
        body: JSON.stringify({ kind, name: name.trim(), location: location.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail ?? data.name?.[0] ?? 'Could not add source');
    },
    onSuccess: () => { toast.success('Source added.'); setName(''); setLocation(''); refresh(); },
    onError: (e: Error) => toast.error(e.message),
  });

  const patchSource = useMutation({
    mutationFn: async ({ id, enabled }: { id: number; enabled: boolean }) => {
      const res = await apiFetch(`/api/parts/sources/${id}/`, { method: 'PATCH', body: JSON.stringify({ enabled }) });
      if (!res.ok) throw new Error('Could not update source');
    },
    onSuccess: refresh,
    onError: (e: Error) => toast.error(e.message),
  });

  const deleteSource = useMutation({
    mutationFn: async (id: number) => {
      const res = await apiFetch(`/api/parts/sources/${id}/`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Could not remove source');
    },
    onSuccess: refresh,
    onError: (e: Error) => toast.error(e.message),
  });

  const patchSupplier = useMutation({
    mutationFn: async ({ id, is_approved }: { id: number; is_approved: boolean }) => {
      const res = await apiFetch(`/api/parts/suppliers/${id}/`, { method: 'PATCH', body: JSON.stringify({ is_approved }) });
      if (!res.ok) throw new Error('Could not update supplier');
    },
    onSuccess: refresh,
    onError: (e: Error) => toast.error(e.message),
  });

  const kinds = overview?.kinds ?? [];
  const kindLabel = (k: string) => kinds.find((x) => x.value === k)?.label ?? k;
  const shownSuppliers = suppliers.filter((s) => s.name.toLowerCase().includes(supplierFilter.toLowerCase()));

  return (
    <section className="py-6 space-y-5">
      <div>
        <h2 className="text-[13px] font-semibold text-ink tracking-normal">Workspace sources</h2>
        <p className="text-[12.5px] text-ink-3 mt-0.5">Which folders, systems and supplier lists Orbit reads from. Disabled sources are ignored.</p>
      </div>

      <div className="bg-surface border border-line rounded-lg shadow-xs divide-y divide-line overflow-hidden">
        {(overview?.sources ?? []).length === 0 && (
          <p className="px-4 py-3.5 text-[12.5px] text-ink-4">No sources configured yet. Add a folder or system below.</p>
        )}
        {(overview?.sources ?? []).map((s) => (
          <div key={s.id} className="flex items-center gap-3 px-4 h-12">
            <div className="size-7 rounded-md bg-fill border border-line flex items-center justify-center shrink-0">
              <FolderOpen className="size-3.5 text-ink-3" strokeWidth={1.75} />
            </div>
            <div className="flex-1 min-w-0">
              <p className={`text-[13px] font-medium truncate ${s.enabled ? 'text-ink' : 'text-ink-4 line-through'}`}>{s.name}</p>
              <p className="text-[11.5px] text-ink-3 truncate">{kindLabel(s.kind)}{s.location ? ` · ${s.location}` : ''}</p>
            </div>
            <Toggle on={s.enabled} label={`${s.enabled ? 'Disable' : 'Enable'} ${s.name}`}
              onClick={() => patchSource.mutate({ id: s.id, enabled: !s.enabled })} />
            <button onClick={() => deleteSource.mutate(s.id)} aria-label={`Remove ${s.name}`}
              className="size-7 flex items-center justify-center rounded-md hover:bg-negative-soft text-ink-4 hover:text-negative transition-colors">
              <Trash2 className="size-3.5" />
            </button>
          </div>
        ))}
        <form className="flex flex-wrap items-center gap-2 px-3 py-2.5 bg-canvas"
          onSubmit={(e) => { e.preventDefault(); if (name.trim()) addSource.mutate(); }}>
          <select value={kind} onChange={(e) => setKind(e.target.value as WorkspaceSourceKind)}
            className={`${CONTROL} px-2`}>
            {kinds.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
          </select>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, e.g. Drawings share"
            className={`${CONTROL} flex-1 min-w-[160px] px-2.5`} />
          <input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Path, folder id or URL"
            className={`${CONTROL} flex-1 min-w-[160px] px-2.5`} />
          <button type="submit" disabled={!name.trim() || addSource.isPending}
            className="inline-flex items-center justify-center gap-1.5 h-8 px-3 text-[13px] font-medium bg-ink text-white border border-ink rounded-md hover:bg-ink-hover disabled:opacity-40 disabled:pointer-events-none transition-colors">
            <Plus className="size-3.5" /> Add
          </button>
        </form>
      </div>

      <div>
        <div className="eyebrow mb-2">Cost-history imports</div>
        {(overview?.cost_imports ?? []).length === 0 ? (
          <p className="text-[12.5px] text-ink-4">No cost spreadsheets imported yet (Estimate page → Import costs).</p>
        ) : (
          <div className="bg-surface border border-line rounded-lg shadow-xs overflow-hidden">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="bg-canvas h-8 text-left">
                  <th className="eyebrow font-medium px-4">File</th>
                  <th className="eyebrow font-medium px-3 text-right">Rows</th>
                  <th className="eyebrow font-medium px-4 text-right">Imported</th>
                </tr>
              </thead>
              <tbody>
                {overview!.cost_imports.map((b) => (
                  <tr key={b.id} className="h-9 border-t border-line">
                    <td className="px-4 text-ink truncate">{b.filename}</td>
                    <td className="px-3 text-right num text-ink-2">{b.imported_rows}</td>
                    <td className="px-4 text-right num text-ink-3 text-[12.5px]">{new Date(b.created_at).toLocaleDateString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div>
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-3.5 text-ink-3" />
            <span className="eyebrow">Approved vendor list</span>
            <span className="text-[12px] text-ink-3 num">
              {overview?.supplier_counts.approved ?? 0} of {overview?.supplier_counts.total ?? 0} approved
            </span>
          </div>
          <input value={supplierFilter} onChange={(e) => setSupplierFilter(e.target.value)} placeholder="Filter suppliers…"
            className={`${CONTROL} w-48 px-2.5`} />
        </div>
        {suppliers.length === 0 ? (
          <p className="text-[12.5px] text-ink-4">Suppliers appear here once quotes or cost imports mention them.</p>
        ) : (
          <div className="bg-surface border border-line rounded-lg shadow-xs divide-y divide-line max-h-80 overflow-y-auto">
            {shownSuppliers.map((s) => (
              <div key={s.id} className="flex items-center gap-3 px-4 min-h-10 py-2">
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] text-ink truncate">{s.name}</p>
                  {(s.certifications || s.approval_note) && (
                    <p className="text-[11.5px] text-ink-3 truncate">{[s.certifications, s.approval_note].filter(Boolean).join(' · ')}</p>
                  )}
                </div>
                <Pill tone={s.is_approved ? 'positive' : 'neutral'} dot>{s.is_approved ? 'Approved' : 'Not approved'}</Pill>
                <Toggle on={s.is_approved} label={`${s.is_approved ? 'Unapprove' : 'Approve'} ${s.name}`}
                  onClick={() => patchSupplier.mutate({ id: s.id, is_approved: !s.is_approved })} />
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
