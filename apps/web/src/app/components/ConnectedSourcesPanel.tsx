import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FolderOpen, HardDrive, Loader2, RefreshCw, Trash, Plus, AlertCircle } from 'lucide-react';
import { toast } from 'sonner';
import { useApiClient } from '../../api/client';
import type { ConnectedSource, ConnectorKind, ConnectorStatus } from '../../api/types';

const KIND_LABEL: Record<ConnectorKind, string> = {
  local_folder: 'Local folder',
  google_drive: 'Google Drive',
};

/** Connected sources: repositories Orbit indexes in place (SCRUM-50/78). */
export function ConnectedSourcesPanel({ projectId }: { projectId: string }) {
  const apiFetch = useApiClient();
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<ConnectorKind>('local_folder');
  const [location, setLocation] = useState('');
  const [adding, setAdding] = useState(false);
  const [indexingId, setIndexingId] = useState<number | null>(null);

  const { data: status } = useQuery<ConnectorStatus>({
    queryKey: ['connector-status'],
    queryFn: async () => {
      const res = await apiFetch('/api/files/connectors/');
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
  });

  const { data: sources = [] } = useQuery<ConnectedSource[]>({
    queryKey: ['project-sources', projectId],
    queryFn: async () => {
      const res = await apiFetch(`/api/files/project/${projectId}/sources/`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
  });

  const kindStatus = status?.[kind];
  const notConfigured = kindStatus && !kindStatus.configured;

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['project-sources', projectId] });
    await queryClient.invalidateQueries({ queryKey: ['project-files', projectId] });
  };

  const indexNow = async (id: number) => {
    setIndexingId(id);
    try {
      const res = await apiFetch(`/api/files/sources/${id}/index/`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error ?? `Indexing failed (${res.status})`);
      toast.success(`Indexed ${data.indexed} file(s)` + (data.failed ? `, ${data.failed} failed` : ''));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Indexing failed');
    } finally {
      setIndexingId(null);
      await refresh();
    }
  };

  const addSource = async () => {
    if (!location.trim()) return;
    setAdding(true);
    try {
      const config = kind === 'local_folder' ? { path: location.trim() } : { folder_id: location.trim() };
      const res = await apiFetch(`/api/files/project/${projectId}/sources/`, {
        method: 'POST',
        body: JSON.stringify({ kind, config }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error ?? `Request failed (${res.status})`);
      setLocation('');
      await refresh();
      await indexNow(data.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't add source");
    } finally {
      setAdding(false);
    }
  };

  const removeSource = async (s: ConnectedSource) => {
    if (!window.confirm(`Disconnect "${s.name}"? Indexed entries are removed from Orbit; the original files are not touched.`)) return;
    const res = await apiFetch(`/api/files/sources/${s.id}/`, { method: 'DELETE' });
    if (!res.ok && res.status !== 204) toast.error(`Request failed (${res.status})`);
    await refresh();
  };

  const control =
    'h-8 bg-surface border border-line rounded-md text-[13px] text-ink hover:border-line-strong focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15 transition-colors';

  return (
    <section className="bg-surface border border-line rounded-lg shadow-xs mb-4">
      <div className="flex items-baseline gap-2.5 px-4 h-11 border-b border-line">
        <span className="eyebrow">Sources</span>
        <h3 className="text-[13px] font-semibold text-ink">Connected sources</h3>
        <p className="text-[12px] text-ink-4 truncate">Indexed in place. Nothing is copied; results link back to the original.</p>
      </div>

      {sources.length > 0 && (
        <div className="divide-y divide-line border-b border-line">
          {sources.map((s) => (
            <div key={s.id} className="flex items-center gap-3 px-4 py-2.5">
              <div className="size-7 rounded-md bg-fill border border-line flex items-center justify-center shrink-0">
                {s.kind === 'google_drive'
                  ? <HardDrive className="size-3.5 text-ink-3" strokeWidth={1.75} />
                  : <FolderOpen className="size-3.5 text-ink-3" strokeWidth={1.75} />}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-medium text-ink truncate">
                  {s.name} <span className="font-normal text-[12px] text-ink-4">· {KIND_LABEL[s.kind]}</span>
                </p>
                <p className="text-[11.5px] text-ink-3 truncate" title={s.config.path ?? s.config.folder_id}>
                  <span className="font-mono text-[11px]">{s.config.path ?? s.config.folder_id}</span> ·{' '}
                  {s.last_indexed_at ? (
                    <span className="num">{s.file_count} file(s), indexed {new Date(s.last_indexed_at).toLocaleString()}</span>
                  ) : (
                    'Not indexed yet'
                  )}
                </p>
                {s.last_error && <p className="text-[11.5px] text-negative truncate">{s.last_error}</p>}
              </div>
              <button
                onClick={() => indexNow(s.id)}
                disabled={indexingId === s.id}
                className="inline-flex items-center gap-1.5 h-7 px-2.5 text-[12px] font-medium text-ink bg-surface border border-line rounded-md shadow-xs hover:bg-canvas hover:border-line-strong disabled:opacity-40 transition-colors"
              >
                {indexingId === s.id ? <Loader2 className="size-3 animate-spin" /> : <RefreshCw className="size-3" />} Index now
              </button>
              <button
                onClick={() => removeSource(s)}
                className="size-7 flex items-center justify-center rounded-md text-ink-4 hover:text-negative hover:bg-negative-soft transition-colors"
                aria-label="Disconnect source"
              >
                <Trash className="size-3.5" strokeWidth={1.75} />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="p-3">
        <div className="flex items-center gap-2">
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as ConnectorKind)}
            className={`${control} px-2`}
          >
            <option value="local_folder">Local folder</option>
            <option value="google_drive">Google Drive folder</option>
          </select>
          <input
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            disabled={!!notConfigured}
            placeholder={kind === 'local_folder' ? '/path/to/step-and-pdf-exports' : 'Drive folder URL or ID'}
            className={`${control} flex-1 min-w-0 px-2.5 placeholder:text-ink-4 disabled:bg-canvas disabled:text-ink-4`}
          />
          <button
            onClick={addSource}
            disabled={adding || !location.trim() || !!notConfigured}
            className="inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-md text-[13px] font-medium bg-ink text-white border border-ink hover:bg-ink-hover disabled:opacity-40 disabled:pointer-events-none transition-colors"
          >
            {adding ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />} Connect
          </button>
        </div>
        {notConfigured && (
          <p className="mt-2 text-[12px] text-warn bg-warn-soft border border-warn-line rounded-md px-2.5 py-1.5 flex items-center gap-1.5">
            <AlertCircle className="size-3.5 shrink-0" /> Not configured: {kindStatus.detail}
          </p>
        )}
      </div>
    </section>
  );
}
