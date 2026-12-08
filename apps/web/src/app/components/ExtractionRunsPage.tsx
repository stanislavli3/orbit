import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { useApiClient } from '../../api/client';
import type { UploadedFile, ExtractionResult } from '../../api/types';
import { AlertTriangle, CheckCircle2, Loader2, Plus, ChevronDown, ChevronUp, File } from 'lucide-react';
import { toast } from 'sonner';
import { Empty, PageHeader, Pill, type Tone } from './shell/kit';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

// ── Confidence pip ───────────────────────────────────────────────────────────
function ConfidencePip({ value }: { value: number }) {
  const tone =
    value >= 0.85
      ? 'bg-positive-soft text-positive border-positive-line'
      : value >= 0.6
      ? 'bg-warn-soft text-warn border-warn-line'
      : 'bg-negative-soft text-negative border-negative-line';
  return (
    <span className={`inline-flex items-center h-[18px] px-1 rounded-sm border font-mono text-[10.5px] font-medium num ${tone}`}>
      {value.toFixed(2)}
    </span>
  );
}

// ── Profile card ──────────────────────────────────────────────────────────────
function LightProfileCard({ profile, fileName }: {
  profile: ExtractionResult['profile'];
  fileName: string;
}) {
  if (!profile) return null;

  const partLabel = profile.part_number ?? fileName.replace(/\.[^.]+$/, '');
  const hasProvenance =
    profile.provenance.sources.length > 0 || profile.provenance.warnings.length > 0;

  return (
    <div className="px-4 py-4 bg-canvas">
      <div className="bg-surface border border-line rounded-lg overflow-hidden">
        {/* Part number + badge */}
        <div className="flex items-center justify-between h-10 px-4 border-b border-line">
          <span className="font-mono text-[12.5px] font-medium text-ink">{partLabel}</span>
          <span className="eyebrow">Engineering profile</span>
        </div>

        {/* Fields */}
        <dl className="divide-y divide-line">
          {[
            { label: 'Name', value: profile.name, confidence: null },
            { label: 'Material', value: profile.material?.value, confidence: profile.material?.confidence ?? null },
            { label: 'Category', value: profile.category, confidence: null, pill: true },
            { label: 'Dimensions', value: profile.dimensions, confidence: null },
            { label: 'Revision', value: profile.revision, confidence: null },
            { label: 'Volume', value: profile.volume?.value, confidence: profile.volume?.confidence ?? null },
          ].map(({ label, value, confidence, pill }) => (
            <div key={label} className="flex items-center gap-4 h-9 px-4">
              <dt className="eyebrow w-24 shrink-0">{label}</dt>
              <dd className="flex-1 min-w-0 text-[13px] text-ink truncate num">
                {value ? (pill ? <Pill>{value}</Pill> : value) : <span className="text-ink-4">—</span>}
              </dd>
              {confidence != null && (
                <span className="shrink-0" title="Extraction confidence">
                  <ConfidencePip value={confidence} />
                </span>
              )}
            </div>
          ))}
        </dl>

        {/* Provenance */}
        {hasProvenance && (
          <div className="border-t border-line px-4 py-3">
            <p className="eyebrow mb-1.5">Provenance</p>
            {profile.provenance.sources.length > 0 && (
              <p className="text-[12px] text-ink-3">
                <span className="text-ink-4">Sources: </span>
                {profile.provenance.sources.map((s, i) => (
                  <span key={i}>
                    {i > 0 && <span className="text-ink-4">, </span>}
                    <span className="text-brand">{s}</span>
                  </span>
                ))}
              </p>
            )}
            {profile.provenance.warnings.map((w, i) => (
              <div
                key={i}
                className="flex items-start gap-2 text-[12px] mt-2 px-2.5 py-1.5 rounded-md bg-warn-soft border border-warn-line text-warn"
              >
                <AlertTriangle className="size-3.5 flex-shrink-0 mt-0.5" strokeWidth={2} />
                {w}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Per-run row ───────────────────────────────────────────────────────────────
function ExtractionRunCard({ file, apiFetch, queryClient }: {
  file: UploadedFile;
  apiFetch: ReturnType<typeof useApiClient>;
  queryClient: ReturnType<typeof useQueryClient>;
}) {
  const [expanded, setExpanded] = useState(false);
  const [extracting, setExtracting] = useState(false);

  const { data: result, isLoading: resultLoading } = useQuery<ExtractionResult>({
    queryKey: ['file-result', file.id],
    queryFn: async () => {
      const res = await apiFetch(`/api/files/${file.id}/result/`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    enabled: expanded && file.status === 'processed',
  });

  const handleExtract = async () => {
    setExtracting(true);
    try {
      const res = await apiFetch(`/api/files/${file.id}/extract/`, { method: 'POST' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.error ?? `Request failed (${res.status})`);
      }
      await queryClient.invalidateQueries({ queryKey: ['all-files'] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't start extraction");
    } finally {
      setExtracting(false);
    }
  };

  const statusBadge: { label: string; tone: Tone } = {
    processed: { label: 'Extracted', tone: 'positive' as Tone },
    processing: { label: 'Processing', tone: 'brand' as Tone },
    uploaded: { label: 'Ready', tone: 'neutral' as Tone },
    failed: { label: 'Failed', tone: 'negative' as Tone },
  }[file.status] ?? { label: file.status, tone: 'neutral' };

  const isSpinning = file.status === 'processing';

  return (
    <div>
      <div className="flex items-center gap-3 px-4 py-2.5 min-h-12">
        <div className="size-7 rounded-md flex items-center justify-center flex-shrink-0 bg-fill border border-line">
          <File className="size-3.5 text-ink-3" strokeWidth={1.75} />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-[13px] font-medium truncate text-ink">{file.original_name}</p>
          <p className="text-[11.5px] mt-0.5 text-ink-4 truncate">
            {file.project_name && <span>{file.project_name} · </span>}
            <span className="num">{formatDate(file.created_at)} · {formatBytes(file.file_size)}</span> ·{' '}
            <span className="font-mono uppercase text-[10.5px]">{file.file_type || '—'}</span>
          </p>
        </div>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          {file.status === 'uploaded' ? (
            <button
              onClick={handleExtract}
              disabled={extracting}
              className="inline-flex items-center justify-center gap-1.5 h-7 px-2.5 rounded-md text-[12px] font-medium bg-ink text-white border border-ink hover:bg-ink-hover transition-colors disabled:opacity-40 disabled:pointer-events-none"
            >
              {extracting
                ? <><Loader2 className="size-3 animate-spin" strokeWidth={2.5} /> Starting…</>
                : 'Run extraction'}
            </button>
          ) : (
            <Pill tone={statusBadge.tone} dot={!isSpinning}>
              {isSpinning && <Loader2 className="size-2.5 animate-spin" strokeWidth={2.5} />}
              {statusBadge.label}
            </Pill>
          )}
          {file.status === 'processed' && (
            <button
              onClick={() => setExpanded((v) => !v)}
              className="size-7 flex items-center justify-center rounded-md transition-colors text-ink-3 hover:text-ink hover:bg-fill"
              title={expanded ? 'Collapse' : 'View profile'}
            >
              {expanded ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
            </button>
          )}
          {file.status === 'failed' && (
            <button
              onClick={handleExtract}
              disabled={extracting}
              className="inline-flex items-center justify-center gap-1.5 h-7 px-2.5 rounded-md text-[12px] font-medium bg-surface text-ink border border-line shadow-xs hover:border-line-strong hover:bg-canvas transition-colors disabled:opacity-40 disabled:pointer-events-none"
            >
              {extracting ? <Loader2 className="size-3 animate-spin" strokeWidth={2.5} /> : 'Retry'}
            </button>
          )}
        </div>
      </div>

      {/* Expanded: profile */}
      {expanded && file.status === 'processed' && (
        <div className="border-t border-line">
          {resultLoading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-[12.5px] text-ink-3">
              <Loader2 className="size-3.5 animate-spin" />
              Loading profile
            </div>
          ) : result?.profile && Object.keys(result.profile).length > 0 ? (
            <LightProfileCard profile={result.profile} fileName={file.original_name} />
          ) : (
            <p className="px-4 py-4 text-[12px] text-ink-4">
              No engineering profile available for this file.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

// ── Main page ──────────────────────────────────────────────────────────────────
export function ExtractionRunsPage() {
  const apiFetch = useApiClient();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();

  const statusParam = searchParams.get('status') ?? 'pending';

  const { data: allFiles = [], isLoading: filesLoading } = useQuery<UploadedFile[]>({
    queryKey: ['all-files'],
    queryFn: async () => {
      const res = await apiFetch('/api/files/');
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    refetchInterval: (query) => {
      const data = query.state.data as UploadedFile[] | undefined;
      return data?.some((f) => f.status === 'processing') ? 4000 : false;
    },
  });

  // "Pending" = files uploaded from the Vault that haven't had an extraction run yet (status: uploaded)
  const FILTERS = [
    {
      value: 'pending',
      label: 'Pending',
      count: allFiles.filter((f) => f.status === 'uploaded').length,
    },
    {
      value: 'active',
      label: 'Active',
      count: allFiles.filter((f) => f.status === 'processing').length,
    },
    {
      value: 'extracted',
      label: 'Extracted',
      count: allFiles.filter((f) => f.status === 'processed').length,
    },
    {
      value: 'failed',
      label: 'Failed',
      count: allFiles.filter((f) => f.status === 'failed').length,
    },
  ];

  const filtered = allFiles.filter((f) => {
    if (statusParam === 'pending') return f.status === 'uploaded';
    if (statusParam === 'active') return f.status === 'processing';
    if (statusParam === 'extracted') return f.status === 'processed';
    if (statusParam === 'failed') return f.status === 'failed';
    return true;
  });

  const emptyMessages: Record<string, { heading: string; sub: string }> = {
    pending: {
      heading: 'No vault files pending extraction',
      sub: 'Upload files in the Vault — they will appear here ready to run.',
    },
    active: {
      heading: 'No active runs',
      sub: 'Start an extraction run from the Pending tab.',
    },
    extracted: {
      heading: 'No extracted files yet',
      sub: 'Successfully extracted files will appear here.',
    },
    failed: {
      heading: 'No failed runs',
      sub: 'Any files that fail extraction will appear here.',
    },
  };

  const empty = emptyMessages[statusParam] ?? { heading: 'Nothing here', sub: '' };

  return (
    <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden bg-canvas">
      <PageHeader
        eyebrow="Files"
        title="Extraction runs"
        subtitle={
          <span className="num">
            {allFiles.length} file{allFiles.length !== 1 ? 's' : ''} across all projects
          </span>
        }
        actions={
          /* New Run navigates to the Pending tab where vault-uploaded files await extraction */
          <a
            href="/extraction-runs?status=pending"
            className="inline-flex items-center justify-center gap-2 h-8 px-3 rounded-md text-[13px] font-medium bg-ink text-white border border-ink hover:bg-ink-hover transition-colors no-underline"
          >
            <Plus className="size-3.5" strokeWidth={2} />
            New run
          </a>
        }
      >
        {/* Status tabs */}
        <nav className="px-8 flex items-center gap-5 -mb-px">
          {FILTERS.map((f) => {
            const active = statusParam === f.value;
            return (
              <a
                key={f.value}
                href={`/extraction-runs?status=${f.value}`}
                aria-current={active ? 'page' : undefined}
                className={`inline-flex items-center gap-1.5 h-9 border-b-2 text-[13px] font-medium transition-colors no-underline ${
                  active ? 'border-ink text-ink' : 'border-transparent text-ink-3 hover:text-ink'
                }`}
              >
                {f.label}
                <span
                  className={`inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-sm text-[11px] num ${
                    active ? 'bg-ink text-white' : 'bg-fill text-ink-3'
                  }`}
                >
                  {f.count}
                </span>
              </a>
            );
          })}
        </nav>
      </PageHeader>

      {/* Content */}
      <div className="flex-1 overflow-auto px-8 py-6">
        {filesLoading ? (
          <div className="max-w-3xl bg-surface border border-line rounded-lg divide-y divide-line overflow-hidden">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-12 px-4 flex items-center gap-3">
                <div className="size-7 rounded-md bg-fill animate-pulse" />
                <div className="h-3 w-1/3 rounded-sm bg-fill animate-pulse" />
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="max-w-3xl bg-surface border border-line rounded-lg">
            <Empty icon={<CheckCircle2 className="size-4" />} title={empty.heading} body={empty.sub} />
          </div>
        ) : (
          <div className="max-w-3xl bg-surface border border-line rounded-lg shadow-xs divide-y divide-line overflow-hidden">
            {filtered.map((file) => (
              <ExtractionRunCard key={file.id} file={file} apiFetch={apiFetch} queryClient={queryClient} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
