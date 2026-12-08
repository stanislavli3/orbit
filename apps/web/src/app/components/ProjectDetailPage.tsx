import { useState, useRef, useEffect, useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import { ArrowLeft, Upload, FileText, Download, Folder, MoreVertical, File, CheckCircle2, Loader2, ChevronDown, ChevronUp, Pencil, Check, X, Trash, Link as LinkIcon, ListChecks, BookOpen, BarChart3, DollarSign, Shield, AlertTriangle, ArrowRight } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useApiClient } from '../../api/client';
import type { Project, UploadedFile, ExtractionResult, BomResearchRun } from '../../api/types';
import { toast } from 'sonner';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { BomQuestionsPanel } from './BomQuestionsPanel';
import { BomLivePanel } from './BomLivePanel';
import { BomResultsPanel } from './BomResultsPanel';
import { BomEmailPanel } from './BomEmailPanel';
import { EngineeringProfileCard } from './EngineeringProfileCard';
import { SourcingContextCard } from './SourcingContextCard';
import { ProjectPartsLists } from './ProjectPartsLists';
import { ConnectedSourcesPanel } from './ConnectedSourcesPanel';
import { computeAnalyticsSummary, formatCurrency } from './BomAnalyticsDeck';
import { Btn, Empty, PageHeader, Pill, type Tone } from './shell/kit';

function InlineStat({ icon: Icon, label, value, tone = 'neutral' }: {
  icon: React.ComponentType<React.SVGProps<SVGSVGElement>>;
  label: string; value: React.ReactNode;
  tone?: 'neutral' | 'positive' | 'caution' | 'risk';
}) {
  const color = tone === 'positive' ? 'text-positive' : tone === 'caution' ? 'text-warn' : tone === 'risk' ? 'text-negative' : 'text-ink';
  return (
    <div className="px-4 first:pl-0 min-w-0">
      <p className="eyebrow flex items-center gap-1.5">
        <Icon className="size-3" strokeWidth={1.75} />
        {label}
      </p>
      <p className={`mt-1 text-[15px] leading-none font-semibold num ${color}`}>{value}</p>
    </div>
  );
}
import type { BomEmailComposerTrigger } from './BomEmailPanel';
import type { BomQuestion, LibraryDocType } from '../../api/types';

const LIBRARY_DOC_TYPES: { value: LibraryDocType; label: string }[] = [
  { value: 'avl', label: 'Approved Vendor List' },
  { value: 'material-spec', label: 'Material Specification' },
  { value: 'compliance', label: 'Compliance Document' },
  { value: 'previous-bom', label: 'Previous BOM' },
  { value: 'scorecard', label: 'Supplier Scorecard' },
  { value: 'standard', label: 'Design Standard' },
  { value: 'preferred-materials', label: 'Preferred Materials' },
];

type FileLike = UploadedFile & { optimistic?: boolean };

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function FileStatusBadge({ status, optimistic }: { status: UploadedFile['status']; optimistic?: boolean }) {
  if (optimistic) return <Pill tone="brand" dot>Uploading…</Pill>;
  if (status === 'processed') return <Pill tone="positive" dot>Extracted</Pill>;
  if (status === 'failed') return <Pill tone="negative" dot>Failed</Pill>;
  if (status === 'processing') return <Pill tone="brand" dot>Processing</Pill>;
  return <Pill tone="neutral" dot>Uploaded</Pill>;
}

/* Shared 12-col table grid for the vault + library file tables. */
const FILE_GRID = 'grid grid-cols-12 gap-4 px-4 items-center';

function TableHead({ cols }: { cols: [string, string][] }) {
  return (
    <div className={`${FILE_GRID} h-8 bg-canvas border-b border-line`}>
      {cols.map(([label, cls], i) => (
        <div key={i} className={cls}><span className="eyebrow">{label}</span></div>
      ))}
    </div>
  );
}

function SkeletonRow() {
  return (
    <div className={`${FILE_GRID} h-12 border-b border-line animate-pulse`}>
      <div className="col-span-5 flex items-center gap-3">
        <div className="size-7 bg-fill rounded-md shrink-0" />
        <div className="flex-1">
          <div className="h-3 bg-fill rounded w-2/3 mb-1.5" />
          <div className="h-2.5 bg-fill rounded w-1/3" />
        </div>
      </div>
      <div className="col-span-2"><div className="h-3 bg-fill rounded w-10" /></div>
      <div className="col-span-2 flex justify-end"><div className="h-3 bg-fill rounded w-14" /></div>
      <div className="col-span-2"><div className="h-5 bg-fill rounded w-20" /></div>
      <div className="col-span-1" />
    </div>
  );
}

function ExtractionResultPanel({ fileId, fileName, apiFetch, description }: { fileId: number; fileName: string; apiFetch: ReturnType<typeof useApiClient>; description?: string }) {
  const { data, isLoading } = useQuery<ExtractionResult>({
    queryKey: ['file-result', fileId],
    queryFn: async () => {
      const res = await apiFetch(`/api/files/${fileId}/result/`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
  });

  if (isLoading) {
    return (
      <div className="px-4 py-4 bg-canvas">
        <div className="animate-pulse space-y-2">
          <div className="h-3 bg-line rounded w-1/3" />
          <div className="h-3 bg-line rounded w-1/2" />
        </div>
      </div>
    );
  }

  if (!data) return null;

  const unit = data.units?.length_unit ?? data.units_hint;
  const bb = data.spatial?.bounding_box_estimate;

  // Parse ## sections from AI description for rich section rendering
  const hasHeaders = (description ?? '').includes('## ');
  let overviewText = '';
  let bodyMd = description ?? '';
  if (hasHeaders && description) {
    const lines = description.split('\n');
    let inOverview = false;
    let pastOverview = false;
    const bodyLines: string[] = [];
    for (const line of lines) {
      const isH2 = line.startsWith('## ');
      if (isH2 && line.toLowerCase().includes('overview')) { inOverview = true; continue; }
      if (isH2 && inOverview) { inOverview = false; pastOverview = true; bodyLines.push(line); continue; }
      if (isH2 && pastOverview) { bodyLines.push(line); continue; }
      if (inOverview && line.trim()) overviewText += (overviewText ? ' ' : '') + line.trim();
      else if (pastOverview) bodyLines.push(line);
    }
    bodyMd = bodyLines.join('\n').trim();
  }

  async function handleProfileDownload() {
    const res = await apiFetch(`/api/files/${fileId}/profile/`);
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileName.replace(/\.[^.]+$/, '')}_profile.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const propCell = 'bg-surface px-3 py-2.5 min-w-0';

  return (
    <div className="bg-canvas px-4 py-4 space-y-4">

      {/* Engineering Profile card */}
      {data.profile && Object.keys(data.profile).length > 0 && (
        <EngineeringProfileCard
          profile={data.profile}
          fileName={fileName}
          onDownload={handleProfileDownload}
        />
      )}

      {/* AI description */}
      {description && (
        <section className="rounded-lg border border-line bg-surface shadow-xs overflow-hidden">
          <div className="flex items-center justify-between gap-3 px-4 h-11 border-b border-line">
            <div className="flex items-baseline gap-2.5 min-w-0">
              <span className="eyebrow">AI analysis</span>
              <span className="font-mono text-[11px] text-ink-4 truncate">claude-haiku-4-5</span>
            </div>
            <Pill tone="neutral" dot>Generated</Pill>
          </div>
          {(overviewText || !hasHeaders) && (
            <div className="px-4 pt-3.5">
              <p className="border-l-2 border-brand-line pl-3 text-[13px] text-ink-2 leading-relaxed m-0">
                {overviewText || description}
              </p>
            </div>
          )}
          {hasHeaders && bodyMd ? (
            <ReactMarkdown
              components={{
                h2: ({ children }) => {
                  const name = String(children || '').toLowerCase();
                  const cfg: { tone: Tone; text: string } =
                    name.includes('key') || name.includes('prop')
                      ? { tone: 'brand', text: 'Key Properties' }
                      : name.includes('geom')
                      ? { tone: 'positive', text: 'Geometry & Structure' }
                      : name.includes('prov')
                      ? { tone: 'warn', text: 'Provenance' }
                      : { tone: 'buy', text: String(children) };
                  return (
                    <div className="flex items-center gap-2 px-4 pt-4 pb-1.5">
                      <Pill tone={cfg.tone}>{cfg.text}</Pill>
                      <div className="flex-1 h-px bg-line" />
                    </div>
                  );
                },
                p: ({ children }) => (
                  <p className="px-4 py-1 text-[13px] text-ink-2 leading-relaxed m-0">{children}</p>
                ),
                ul: ({ children }) => (
                  <ul className="px-4 pb-2 pt-1 m-0 list-none space-y-1">{children}</ul>
                ),
                li: ({ children }) => (
                  <li className="flex items-start gap-2 text-[12.5px] text-ink-2">
                    <span className="mt-[7px] size-1 rounded-full bg-line-strong shrink-0" />
                    <span className="leading-relaxed">{children}</span>
                  </li>
                ),
                strong: ({ children }) => (
                  <strong className="font-semibold text-ink">{children}</strong>
                ),
              }}
            >{bodyMd}</ReactMarkdown>
          ) : null}
          <div className="h-3.5" />
        </section>
      )}

      {/* Key Properties grid */}
      {(data.schema || data.authoring_system || data.confidence != null || unit || data.products?.product_count != null || data.geometry?.faces != null) && (
        <div>
          <p className="eyebrow mb-2">Key properties</p>
          <div className="grid grid-cols-3 gap-px bg-line border border-line rounded-lg overflow-hidden">
            {data.schema && (
              <div className={propCell}>
                <p className="eyebrow mb-1">Format</p>
                <p className="text-[12.5px] font-medium text-ink leading-snug truncate">{data.schema}</p>
              </div>
            )}
            {data.authoring_system && (
              <div className={propCell}>
                <p className="eyebrow mb-1">Authoring tool</p>
                <p className="text-[12.5px] font-medium text-ink leading-snug truncate">{data.authoring_system}</p>
              </div>
            )}
            {data.confidence != null && (
              <div className={propCell}>
                <p className="eyebrow mb-1">Confidence</p>
                <div className="flex items-center gap-2">
                  <p className="text-[12.5px] font-medium text-ink num">{Math.round(data.confidence * 100)}%</p>
                  <div className="flex-1 h-1 bg-fill-2 rounded-full overflow-hidden">
                    <div className="h-full bg-brand rounded-full" style={{ width: `${Math.round(data.confidence * 100)}%` }} />
                  </div>
                </div>
              </div>
            )}
            {unit && (
              <div className={propCell}>
                <p className="eyebrow mb-1">Units</p>
                <p className="text-[12.5px] font-medium text-ink leading-snug">{unit}</p>
              </div>
            )}
            {data.products?.product_count != null && (
              <div className={propCell}>
                <p className="eyebrow mb-1">Products</p>
                <p className="text-[12.5px] font-medium text-ink leading-snug num">{data.products.product_count}</p>
              </div>
            )}
            {data.geometry?.faces != null && (
              <div className={propCell}>
                <p className="eyebrow mb-1">Faces</p>
                <p className="text-[12.5px] font-medium text-ink leading-snug num">{data.geometry.faces.toLocaleString()}</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Bounding box */}
      {bb && (
        <div>
          <p className="eyebrow mb-2">Bounding box{unit ? ` · ${unit}` : ''}</p>
          <div className="grid grid-cols-3 gap-px bg-line border border-line rounded-lg overflow-hidden">
            {([['X', bb.x], ['Y', bb.y], ['Z', bb.z]] as [string, string | number][]).map(([axis, val]) => (
              <div key={axis} className="bg-surface px-3 py-2 flex items-baseline justify-between gap-2">
                <span className="eyebrow">{axis}</span>
                <span className="text-[12.5px] font-medium text-ink num">{val}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Detail grid: provenance + geometry */}
      <div className="grid grid-cols-2 gap-4 text-[12.5px]">
        {/* Left col: provenance + products */}
        <div className="space-y-4">
          {(data.source_file || data.created_at || data.authors?.length) && (
            <div className="bg-surface border border-line rounded-lg px-4 py-3">
              <p className="eyebrow mb-2">Provenance</p>
              <dl className="space-y-1.5">
                {data.source_file && (
                  <div className="flex gap-2">
                    <dt className="text-ink-3 min-w-[72px]">Source</dt>
                    <dd className="text-ink truncate">{data.source_file}</dd>
                  </div>
                )}
                {data.created_at && (
                  <div className="flex gap-2">
                    <dt className="text-ink-3 min-w-[72px]">Created</dt>
                    <dd className="text-ink num">{new Date(data.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</dd>
                  </div>
                )}
                {data.authors?.length && (
                  <div className="flex gap-2">
                    <dt className="text-ink-3 min-w-[72px]">Tools</dt>
                    <dd className="text-ink">{data.authors.join(', ')}</dd>
                  </div>
                )}
              </dl>
            </div>
          )}
          {data.products?.product_names?.length && (
            <div className="bg-surface border border-line rounded-lg px-4 py-3">
              <p className="eyebrow mb-2">Products</p>
              <ul className="space-y-1">
                {data.products.product_names.slice(0, 6).map((name, i) => (
                  <li key={i} className="flex items-center gap-2 text-ink-2">
                    <span className="size-1 rounded-full bg-line-strong shrink-0" />
                    {name}
                  </li>
                ))}
                {data.products.product_names.length > 6 && (
                  <li className="text-ink-4 pl-3 num">+{data.products.product_names.length - 6} more</li>
                )}
              </ul>
              {data.products.assembly_relationships != null && (
                <p className="text-ink-3 mt-2 pt-2 border-t border-line num">
                  {data.products.assembly_relationships} assembly {data.products.assembly_relationships === 1 ? 'relationship' : 'relationships'}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Right col: geometry */}
        {data.geometry && Object.keys(data.geometry).length > 0 && (
          <div className="bg-surface border border-line rounded-lg px-4 py-3">
            <p className="eyebrow mb-2">Geometry</p>
            <dl className="space-y-1.5">
              {([
                ['solid_bodies', 'Solid bodies'],
                ['faces', 'Faces'],
                ['edges', 'Edges'],
                ['vertices', 'Vertices'],
                ['circles', 'Circles'],
                ['coordinate_axes', 'Coord. axes'],
              ] as [string, string][]).map(([key, label]) =>
                data.geometry![key] != null ? (
                  <div key={key} className="flex justify-between gap-2">
                    <dt className="text-ink-3">{label}</dt>
                    <dd className="text-ink font-medium num">{(data.geometry![key] as number).toLocaleString()}</dd>
                  </div>
                ) : null
              )}
            </dl>
            {data.geometry.surface_type_breakdown && (
              <div className="mt-3 pt-2.5 border-t border-line">
                <p className="eyebrow mb-1.5">Surface types</p>
                <div className="flex flex-wrap gap-1">
                  {Object.entries(data.geometry.surface_type_breakdown).map(([type, count]) => (
                    <Pill key={type}>
                      {type} <span className="font-semibold text-ink num">{count}</span>
                    </Pill>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Warnings */}
      {data.warnings?.length > 0 && (
        <div className="space-y-1">
          {data.warnings.map((w, i) => (
            <p key={i} className="flex items-start gap-2 text-[12px] text-warn bg-warn-soft border border-warn-line rounded-md px-2.5 py-1.5">
              <AlertTriangle className="size-3.5 shrink-0 mt-px" strokeWidth={2} />
              {w}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

/** Source + owner/last editor + link to the original (SCRUM-54/50). */
function FileProvenance({ file }: { file: FileLike }) {
  const connected = file.source && file.source !== 'upload';
  const editedOn = file.source_modified_at ?? file.created_at;
  return (
    <p className="text-ink-3 text-[12px] truncate">
      {connected ? (
        <>
          {file.source === 'google_drive' ? 'Google Drive' : 'Folder'}{file.source_name ? ` · ${file.source_name}` : ''}
          {file.owner && <> · Owner {file.owner}</>}
          {file.last_editor && <> · Last edited by {file.last_editor}</>}
          {' '}· {formatDate(editedOn)}
          {file.external_url && (
            <> · <a href={file.external_url} target="_blank" rel="noopener noreferrer" title={file.external_url} className="text-brand hover:underline">Open original</a></>
          )}
        </>
      ) : (
        <>Uploaded {formatDate(file.created_at)}{file.owner && <> by {file.owner}</>}</>
      )}
    </p>
  );
}

function FileRow({ file, apiFetch, projectId }: { file: FileLike; apiFetch: ReturnType<typeof useApiClient>; projectId: string }) {
  const [expanded, setExpanded] = useState(false);
  const [editingDesc, setEditingDesc] = useState(false);
  const [descDraft, setDescValue] = useState(file.description || '');
  // While not editing, always show the latest saved description.
  const descValue = editingDesc ? descDraft : file.description || '';
  const [savingDesc, setSavingDesc] = useState(false);
  const [promoteDocType, setPromoteDocType] = useState<LibraryDocType | ''>('');
  const [showPromoteModal, setShowPromoteModal] = useState(false);
  const [promoting, setPromoting] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const handleExtract = async () => {
    setExtracting(true);
    try {
      const res = await apiFetch(`/api/files/${file.id}/extract/`, { method: 'POST' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.error ?? `Request failed (${res.status})`);
      }
      await queryClient.invalidateQueries({ queryKey: ['project-files', projectId] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't start extraction");
    } finally {
      setExtracting(false);
    }
  };

  async function handlePromote() {
    if (!promoteDocType) return;
    setPromoting(true);
    try {
      const res = await apiFetch('/api/library/documents/promote/', {
        method: 'POST',
        body: JSON.stringify({ file_id: file.id, doc_type: promoteDocType }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.detail ?? "Couldn't add to library");
      }
      toast.success(`"${file.original_name}" added to Library.`);
      queryClient.invalidateQueries({ queryKey: ['library'] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't add to library");
    } finally {
      setPromoting(false);
      setShowPromoteModal(false);
      setPromoteDocType('');
    }
  }

  const handleDownload = async () => {
    try {
      const res = await apiFetch(`/api/files/${file.id}/download/`);
      if (!res.ok) throw new Error(`Download failed (${res.status})`);
      const data = await res.json();
      if (data?.url) {
        window.open(data.url, '_blank', 'noopener');
      } else {
        throw new Error('No download URL returned');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Download failed');
    }
  };

  const handleDelete = async () => {
    const confirmed = window.confirm(`Delete ${file.original_name}?`);
    if (!confirmed) return;
    try {
      const res = await apiFetch(`/api/files/${file.id}/`, { method: 'DELETE' });
      if (!res.ok && res.status !== 204) throw new Error(`Delete failed (${res.status})`);
      toast.success('File deleted');
      await queryClient.invalidateQueries({ queryKey: ['project-files', projectId] });
      await queryClient.invalidateQueries({ queryKey: ['project', projectId] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const saveDescription = async () => {
    setSavingDesc(true);
    try {
      await apiFetch(`/api/files/${file.id}/description/`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ description: descValue }),
      });
      await queryClient.invalidateQueries({ queryKey: ['project-files'] });
    } finally {
      setSavingDesc(false);
      setEditingDesc(false);
    }
  };

  const cancelEdit = () => {
    setDescValue(file.description || '');
    setEditingDesc(false);
  };

  const menuItem = 'h-8 px-2 rounded-md flex items-center gap-2 cursor-pointer outline-none data-[highlighted]:bg-fill';

  return (
    <>
      <div className="border-b border-line last:border-b-0 hover:bg-canvas transition-colors group">
        <div className={`${FILE_GRID} pt-2.5 pb-1`}>
          <div className="col-span-5 flex items-center gap-3 min-w-0">
            <div className="size-7 bg-fill border border-line rounded-md flex items-center justify-center shrink-0">
              <File className="size-3.5 text-ink-3" strokeWidth={1.75} />
            </div>
            <div className="min-w-0">
              <p className="text-ink text-[13px] font-medium truncate">{file.original_name}</p>
              <FileProvenance file={file} />
            </div>
          </div>
          <div className="col-span-2">
            <span className="font-mono text-[11px] text-ink-3 uppercase">{file.file_type || '—'}</span>
          </div>
          <div className="col-span-2 text-right">
            <span className="text-ink-2 text-[12.5px] num">{formatBytes(file.file_size)}</span>
          </div>
          <div className="col-span-2">
            {file.status === 'processed' ? (
              <button
                className="text-left hover:opacity-80 transition-opacity"
                onClick={() => navigate(`/project/${projectId}/file/${file.id}/result`)}
                title="View extraction result"
              >
                <FileStatusBadge status={file.status} />
              </button>
            ) : file.status === 'uploaded' && !file.optimistic ? (
              <button
                onClick={handleExtract}
                disabled={extracting}
                className="inline-flex items-center gap-1.5 h-6 px-2 rounded-md border border-brand-line bg-brand-soft text-brand-strong text-[11.5px] font-medium hover:border-brand transition-colors disabled:opacity-40"
              >
                {extracting
                  ? <><Loader2 className="size-3 animate-spin" strokeWidth={2} /> Starting…</>
                  : 'Run extraction'}
              </button>
            ) : (
              <FileStatusBadge status={file.status} optimistic={file.optimistic} />
            )}
          </div>
          <div className="col-span-1 flex items-center justify-end gap-0.5">
            <button
              onClick={() => setExpanded((v) => !v)}
              className="size-7 flex items-center justify-center hover:bg-fill-2 rounded-md transition-colors text-ink-3 hover:text-ink"
              title="Expand"
            >
              {expanded
                ? <ChevronUp className="size-4" />
                : <ChevronDown className="size-4" />}
            </button>
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button className="size-7 flex items-center justify-center hover:bg-fill-2 rounded-md transition-colors text-ink-3 hover:text-ink opacity-0 group-hover:opacity-100 data-[state=open]:opacity-100">
                  <MoreVertical className="size-4" />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Content
                className="min-w-[168px] bg-surface border border-line rounded-lg shadow-md p-1 text-[13px] text-ink z-50"
                align="end"
                sideOffset={4}
              >
                <DropdownMenu.Item
                  className={menuItem}
                  onSelect={(e) => { e.preventDefault(); handleDownload(); }}
                >
                  <LinkIcon className="size-3.5 text-ink-3" />
                  Download
                </DropdownMenu.Item>
                <DropdownMenu.Item
                  className={menuItem}
                  onSelect={(e) => { e.preventDefault(); setShowPromoteModal(true); }}
                >
                  <BookOpen className="size-3.5 text-ink-3" />
                  Add to Library
                </DropdownMenu.Item>
                <DropdownMenu.Separator className="h-px bg-line my-1" />
                <DropdownMenu.Item
                  className={`${menuItem} text-negative data-[highlighted]:bg-negative-soft`}
                  onSelect={(e) => { e.preventDefault(); handleDelete(); }}
                >
                  <Trash className="size-3.5" />
                  Delete
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Root>
          </div>
        </div>

        {/* Description row — always visible */}
        <div className="pl-[56px] pr-4 pb-2.5 flex items-start gap-2">
          {editingDesc ? (
            <div className="flex-1 flex items-start gap-2 pt-1">
              <textarea
                autoFocus
                value={descValue}
                onChange={(e) => setDescValue(e.target.value)}
                placeholder="Add a description: what is this file, its characteristics, any useful context…"
                className="flex-1 text-[13px] text-ink placeholder:text-ink-4 bg-surface border border-line rounded-md px-3 py-2 resize-none min-h-[72px] outline-none focus:border-brand focus:ring-2 focus:ring-brand/15 transition-colors"
              />
              <div className="flex flex-col gap-1">
                <button
                  onClick={saveDescription}
                  disabled={savingDesc}
                  className="size-7 flex items-center justify-center bg-ink text-white rounded-md hover:bg-ink-hover disabled:opacity-40 transition-colors"
                  title="Save"
                >
                  {savingDesc ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
                </button>
                <button
                  onClick={cancelEdit}
                  className="size-7 flex items-center justify-center text-ink-3 hover:text-ink hover:bg-fill rounded-md transition-colors"
                  title="Cancel"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            </div>
          ) : (file.status === 'processing' || file.optimistic) || (file.status === 'uploaded' && !file.description) ? (
            <span className="text-[12px] text-ink-4 flex items-center gap-1.5">
              <Loader2 className="size-3 animate-spin" strokeWidth={1.75} />
              Generating description…
            </span>
          ) : (
            <button
              onClick={() => {
                setDescValue(file.description || '');
                setEditingDesc(true);
              }}
              className="flex-1 text-left group/desc"
            >
              {descValue ? (
                <div className="text-[12.5px] leading-relaxed text-ink-3 group-hover/desc:text-ink-2 transition-colors prose prose-sm max-w-none [&>*:first-child]:mt-0 [&>*:last-child]:mb-0 [&_strong]:font-semibold [&_strong]:text-ink-2 [&_ul]:pl-4 [&_li]:text-[12.5px] [&_h2]:text-[12.5px] [&_h3]:text-[12.5px] [&_h2]:font-semibold [&_h3]:font-medium [&_h2]:text-ink-2 [&_h3]:text-ink-3">
                  <ReactMarkdown>{descValue}</ReactMarkdown>
                </div>
              ) : (
                <span className="text-[12px] text-ink-4 group-hover/desc:text-ink-3 transition-colors flex items-center gap-1.5">
                  <Pencil className="size-3" strokeWidth={1.75} />
                  Add description…
                </span>
              )}
            </button>
          )}
        </div>
      </div>

      {expanded && file.status === 'processed' && (
        <div className="border-b border-line">
          <ExtractionResultPanel fileId={file.id} fileName={file.original_name} apiFetch={apiFetch} description={file.description} />
        </div>
      )}

      {/* Add to Library promote modal */}
      {showPromoteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/30">
          <div className="bg-surface border border-line rounded-xl shadow-lg w-full max-w-sm mx-4 p-5">
            <h3 className="text-[15px] font-semibold text-ink mb-1">Add to Library</h3>
            <p className="text-[13px] text-ink-3 mb-4">Select a document type for <span className="font-medium text-ink">{file.original_name}</span></p>
            <select
              value={promoteDocType}
              onChange={(e) => setPromoteDocType(e.target.value as LibraryDocType)}
              className="w-full h-9 px-2.5 bg-surface border border-line rounded-md text-[13px] text-ink outline-none focus:border-brand focus:ring-2 focus:ring-brand/15 mb-4"
            >
              <option value="">Select type…</option>
              {LIBRARY_DOC_TYPES.map((t) => (
                <option key={t.value} value={t.value}>{t.label}</option>
              ))}
            </select>
            <div className="flex justify-end gap-2">
              <Btn onClick={() => { setShowPromoteModal(false); setPromoteDocType(''); }}>Cancel</Btn>
              <Btn variant="primary" onClick={handlePromote} disabled={!promoteDocType || promoting}>
                {promoting && <Loader2 className="size-3.5 animate-spin" />}
                Add to Library
              </Btn>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function ExtractionRunCard({ file, apiFetch, projectId }: { file: FileLike; apiFetch: ReturnType<typeof useApiClient>; projectId: string }) {
  const [expanded, setExpanded] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const queryClient = useQueryClient();

  const handleExtract = async () => {
    setExtracting(true);
    try {
      const res = await apiFetch(`/api/files/${file.id}/extract/`, { method: 'POST' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.error ?? `Request failed (${res.status})`);
      }
      await queryClient.invalidateQueries({ queryKey: ['project-files', projectId] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't start extraction");
    } finally {
      setExtracting(false);
    }
  };

  const statusConfig: Record<string, { label: string; tone: Tone }> = {
    processed: { label: 'Extracted', tone: 'positive' },
    processing: { label: 'Processing', tone: 'brand' },
    failed: { label: 'Failed', tone: 'negative' },
  };

  const cfg = statusConfig[file.status];

  return (
    <div className="bg-surface border border-line rounded-lg shadow-xs overflow-hidden">
      <div className="flex items-center gap-3 px-4 h-14">
        <div className="size-7 bg-fill border border-line rounded-md flex items-center justify-center shrink-0">
          <File className="size-3.5 text-ink-3" strokeWidth={1.75} />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-[13px] font-medium text-ink truncate">{file.original_name}</p>
          <p className="text-[12px] text-ink-3 num">
            {formatDate(file.created_at)} · {formatBytes(file.file_size)} ·{' '}
            <span className="font-mono text-[11px] uppercase">{file.file_type || '—'}</span>
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {file.status === 'uploaded' ? (
            <Btn size="sm" onClick={handleExtract} disabled={extracting}>
              {extracting
                ? <><Loader2 className="size-3 animate-spin" strokeWidth={2} /> Starting…</>
                : 'Run extraction'}
            </Btn>
          ) : cfg ? (
            <Pill tone={cfg.tone} dot>{cfg.label}</Pill>
          ) : null}
          {file.status === 'processed' && (
            <button
              onClick={() => setExpanded((v) => !v)}
              className="size-7 flex items-center justify-center hover:bg-fill rounded-md transition-colors text-ink-3 hover:text-ink"
              title={expanded ? 'Collapse' : 'View profile'}
            >
              {expanded
                ? <ChevronUp className="size-4" />
                : <ChevronDown className="size-4" />}
            </button>
          )}
          {file.status === 'failed' && (
            <button
              onClick={handleExtract}
              disabled={extracting}
              className="inline-flex items-center h-7 px-2.5 rounded-md text-[12px] font-medium text-negative hover:bg-negative-soft transition-colors disabled:opacity-40"
            >
              {extracting ? <Loader2 className="size-3 animate-spin" strokeWidth={2} /> : 'Retry'}
            </button>
          )}
        </div>
      </div>
      {expanded && file.status === 'processed' && (
        <div className="border-t border-line">
          <ExtractionResultPanel fileId={file.id} fileName={file.original_name} apiFetch={apiFetch} description={file.description} />
        </div>
      )}
    </div>
  );
}

export function ProjectDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<'vault' | 'library' | 'extraction'>('vault');
  const [extractionFilter, setExtractionFilter] = useState<'all' | 'uploaded' | 'processing' | 'processed' | 'failed'>('all');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [optimisticFiles, setOptimisticFiles] = useState<FileLike[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const libraryInputRef = useRef<HTMLInputElement>(null);
  const [libraryUploading, setLibraryUploading] = useState(false);
  const apiFetch = useApiClient();
  const queryClient = useQueryClient();
  const [bomRunId, setBomRunId] = useState<number | null>(null);
  const [bomPanelOpen, setBomPanelOpen] = useState(false);
  const [bomStarting, setBomStarting] = useState(false);
  const [activeBomRun, setActiveBomRun] = useState<BomResearchRun | null>(null);
  const [selectedBomRunIdState, setSelectedBomRunId] = useState<number | null>(null);
  const [emailComposerTrigger, setEmailComposerTrigger] = useState<BomEmailComposerTrigger | null>(null);
  const prevStatuses = useRef<Record<number, UploadedFile['status']>>({});

  const { data: project, isLoading: projectLoading, isError: projectError } = useQuery<Project>({
    queryKey: ['project', id],
    queryFn: async () => {
      const res = await apiFetch(`/api/projects/${id}/`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    enabled: !!id,
  });

  const {
    data: files,
    isLoading: filesLoading,
    isError: filesError,
  } = useQuery<UploadedFile[]>({
    queryKey: ['project-files', id],
    queryFn: async () => {
      const res = await apiFetch(`/api/files/project/${id}/?category=vault`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    enabled: !!id,
    refetchInterval: (query) => {
      const data = query.state.data as UploadedFile[] | undefined;
      return data?.some((f) => f.status === 'processing' || f.status === 'uploaded') ? 3000 : false;
    },
  });

  const { data: projectLibraryFiles = [], isLoading: libraryLoading } = useQuery<UploadedFile[]>({
    queryKey: ['project-library-files', id],
    queryFn: async () => {
      const res = await apiFetch(`/api/files/project/${id}/?category=library`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    enabled: !!id,
  });

  const { data: bomRuns = [] } = useQuery<BomResearchRun[]>({
    queryKey: ['bom-runs', id],
    queryFn: async () => {
      const res = await apiFetch(`/api/bom/runs/?project_id=${id}`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    enabled: !!id,
    refetchInterval: (query) => {
      const data = query.state.data as BomResearchRun[] | undefined;
      return data?.some((run) => run.status === 'researching' || run.status === 'generating_report') ? 3000 : false;
    },
  });

  // Fall back to the most recent run when nothing valid is selected (and no run is active).
  const selectedBomRunId =
    activeBomRun ||
    (selectedBomRunIdState && bomRuns.some((run) => run.id === selectedBomRunIdState))
      ? selectedBomRunIdState
      : (bomRuns[0]?.id ?? selectedBomRunIdState);

  const { data: selectedBomRun } = useQuery<BomResearchRun>({
    queryKey: ['bom-run', selectedBomRunId],
    queryFn: async () => {
      const res = await apiFetch(`/api/bom/runs/${selectedBomRunId}/`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    enabled: !!selectedBomRunId,
    initialData: () => bomRuns.find((run) => run.id === selectedBomRunId),
    refetchInterval: (query) => {
      const data = query.state.data as BomResearchRun | undefined;
      return data && (data.status === 'researching' || data.status === 'generating_report') ? 3000 : false;
    },
  });

  const combinedFiles = useMemo<FileLike[]>(
    () => [...optimisticFiles, ...(((files ?? []) as FileLike[]))],
    [optimisticFiles, files],
  );

  useEffect(() => {
    if (!files) return;
    const prev = prevStatuses.current;
    files.forEach((f) => {
      const prevStatus = prev[f.id];
      if (prevStatus && prevStatus !== 'processed' && f.status === 'processed') {
        toast.success('Extraction complete — view results');
      }
    });
    const next: Record<number, UploadedFile['status']> = {};
    files.forEach((f) => {
      next[f.id] = f.status;
    });
    prevStatuses.current = next;
  }, [files]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) uploadVaultFile(file);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    if (uploading) return;
    const file = e.dataTransfer.files?.[0];
    if (file) uploadVaultFile(file);
  };

  async function uploadVaultFile(file: File) {
    if (!id) return;
    setUploadError('');
    setUploading(true);
    const tempId = -Date.now();
    const optimistic: FileLike = {
      id: tempId,
      project: Number(id),
      project_name: project?.name ?? null,
      uploaded_by: 0,
      original_name: file.name,
      description: '',
      file_type: file.name.includes('.') ? file.name.split('.').pop() || '' : '',
      file_size: file.size,
      status: 'uploaded',
      category: 'vault',
      created_at: new Date().toISOString(),
      optimistic: true,
    };
    setOptimisticFiles((prev) => [...prev, optimistic]);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('project_id', id);
      const res = await apiFetch('/api/files/upload/', { method: 'POST', body: form });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.detail ?? err?.error ?? `Upload failed (${res.status})`);
      }
      toast.success('File uploaded — extracting geometry…');
      await queryClient.invalidateQueries({ queryKey: ['project-files', id] });
      await queryClient.invalidateQueries({ queryKey: ['project', id] });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload failed');
      toast.error(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
      setOptimisticFiles((prev) => prev.filter((f) => f.id !== tempId));
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function handleLibraryUpload(file: File) {
    if (!id) return;
    setLibraryUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('project_id', id);
      fd.append('category', 'library');
      const res = await apiFetch('/api/files/upload/', { method: 'POST', body: fd });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail ?? err.error ?? 'Upload failed');
      }
      toast.success(`"${file.name}" added to Library.`);
      await queryClient.invalidateQueries({ queryKey: ['project-library-files', id] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setLibraryUploading(false);
    }
  }

  if (projectError) {
    return (
      <div className="flex-1 flex items-center justify-center bg-canvas">
        <p className="text-[13px] text-ink-3">Project not found or access denied.</p>
      </div>
    );
  }

  const pendingExtractions = files ? files.filter(f => f.status === 'processing' || f.status === 'uploaded').length : 0;
  const TABS = [
    { value: 'vault' as const, label: 'Vault', icon: Folder },
    { value: 'library' as const, label: 'Library', icon: FileText },
    { value: 'extraction' as const, label: 'Extraction runs', icon: CheckCircle2 },
  ];

  return (
    <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden bg-canvas">
      {/* Hidden file input — vault (CAD files) */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".step,.stp,.pdf,.dwg,.dxf,.iges,.igs,.m,.mat,.stl"
        className="hidden"
        onChange={handleFileChange}
      />
      {/* Hidden file input — library documents */}
      <input
        ref={libraryInputRef}
        type="file"
        accept=".xlsx,.csv,.pdf,.docx,text/csv"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (libraryInputRef.current) libraryInputRef.current.value = '';
          if (f) handleLibraryUpload(f);
        }}
      />

      {/* Header */}
      <PageHeader
        eyebrow={
          <Link to="/vault" className="inline-flex items-center gap-1 hover:text-ink transition-colors">
            <ArrowLeft className="size-3" strokeWidth={2} />
            Projects
          </Link>
        }
        title={
          projectLoading ? (
            <span className="block h-6 w-56 bg-fill rounded animate-pulse" />
          ) : (
            project?.name ?? ''
          )
        }
        subtitle={
          projectLoading ? (
            <span className="block h-3.5 w-40 bg-fill rounded animate-pulse" />
          ) : project ? (
            <>
              {project.description && <span className="block text-ink-2 mb-0.5">{project.description}</span>}
              <span className="num">
                {project.file_count} {project.file_count === 1 ? 'file' : 'files'} · Created {formatDate(project.created_at)}
              </span>
            </>
          ) : undefined
        }
        actions={
          <>
            {uploadError && (
              <span className="text-[12px] text-negative max-w-xs truncate">{uploadError}</span>
            )}
            <Btn
              onClick={async () => {
                if (!id) return;
                setBomStarting(true);
                try {
                  const res = await apiFetch('/api/bom/runs/', {
                    method: 'POST',
                    body: JSON.stringify({ project_id: Number(id) }),
                  });
                  if (!res.ok) {
                    const err = await res.json();
                    throw new Error(err.detail ?? "Couldn't start BOM run");
                  }
                  const run: BomResearchRun = await res.json();
                  setBomRunId(run.id);
                  setSelectedBomRunId(run.id);
                  await queryClient.invalidateQueries({ queryKey: ['bom-runs', id] });
                  setBomPanelOpen(true);
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : "Couldn't start BOM run");
                } finally {
                  setBomStarting(false);
                }
              }}
              disabled={bomStarting}
            >
              {bomStarting
                ? <Loader2 className="size-3.5 animate-spin" strokeWidth={1.75} />
                : <ListChecks className="size-3.5" strokeWidth={1.75} />}
              {selectedBomRunId ? 'New BOM run' : 'Generate BOM'}
            </Btn>
            <Btn
              onClick={async () => {
                if (!id) return;
                try {
                  const res = await apiFetch(`/api/projects/${id}/export/`);
                  if (!res.ok) throw new Error(`Export failed (${res.status})`);
                  const data = await res.json();
                  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  const safeName = project?.name?.replace(/[^a-z0-9-_]/gi, '_') || 'project';
                  a.href = url;
                  a.download = `orbit-export-${safeName}.json`;
                  a.click();
                  URL.revokeObjectURL(url);
                  toast.success('Export downloaded');
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : 'Export failed');
                }
              }}
            >
              <Download className="size-3.5" strokeWidth={1.75} />
              Export
            </Btn>
            {activeTab === 'vault' || activeTab === 'extraction' ? (
              <Btn variant="primary" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
                {uploading
                  ? <><Loader2 className="size-3.5 animate-spin" strokeWidth={1.75} /> Uploading…</>
                  : <><Upload className="size-3.5" strokeWidth={1.75} /> Upload files</>}
              </Btn>
            ) : (
              <Btn variant="primary" onClick={() => libraryInputRef.current?.click()} disabled={libraryUploading}>
                {libraryUploading
                  ? <><Loader2 className="size-3.5 animate-spin" strokeWidth={1.75} /> Uploading…</>
                  : <><Upload className="size-3.5" strokeWidth={1.75} /> Add to Library</>}
              </Btn>
            )}
          </>
        }
      >
        {/* Tabs + secondary links */}
        <div className="px-8 flex items-center justify-between gap-6">
          <div className="flex items-center gap-5">
            {TABS.map(({ value, label, icon: Icon }) => {
              const active = activeTab === value;
              return (
                <button
                  key={value}
                  onClick={() => setActiveTab(value)}
                  className={`h-10 -mb-px border-b-2 inline-flex items-center gap-1.5 text-[13px] transition-colors ${
                    active ? 'border-ink text-ink font-medium' : 'border-transparent text-ink-3 hover:text-ink'
                  }`}
                >
                  <Icon className="size-3.5" strokeWidth={1.75} />
                  {label}
                  {value === 'extraction' && pendingExtractions > 0 && (
                    <Pill tone="warn"><span className="num">{pendingExtractions}</span></Pill>
                  )}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-4 text-[13px]">
            <Link
              to={`/project/${id}/compare`}
              className="inline-flex items-center gap-1.5 text-ink-2 hover:text-ink transition-colors"
            >
              <ListChecks className="size-3.5" strokeWidth={1.75} />
              Compare versions
            </Link>
            <Link
              to={`/project/${id}/review`}
              className="inline-flex items-center gap-1 font-medium text-brand hover:text-brand-strong transition-colors"
            >
              Design review: changes & approvals
              <ArrowRight className="size-3.5" strokeWidth={1.75} />
            </Link>
          </div>
        </div>
      </PageHeader>

      {/* BOM Questions Panel */}
      {bomPanelOpen && bomRunId !== null && (
        <BomQuestionsPanel
          runId={bomRunId}
          onClose={() => setBomPanelOpen(false)}
          onDraftEmail={(question: BomQuestion) => {
            setEmailComposerTrigger({
              type: 'question',
              question,
              nonce: Date.now(),
            });
          }}
          onComplete={(run) => {
            setActiveBomRun(run);
            setSelectedBomRunId(run.id);
            queryClient.invalidateQueries({ queryKey: ['bom-runs', id] });
            setBomPanelOpen(false);
          }}
        />
      )}

      {/* BOM Live Research Panel */}
      {!bomPanelOpen && activeBomRun !== null && (
        <BomLivePanel
          runId={activeBomRun.id}
          initialRun={activeBomRun}
          onClose={() => setActiveBomRun(null)}
        />
      )}

      {/* Content */}
      <div className="flex-1 overflow-auto">
        <div className="max-w-[1400px] mx-auto px-8 py-6">
          {id && <ProjectPartsLists projectId={id} />}
          {project && <SourcingContextCard project={project} />}

          {/* BOM Analytics CTA */}
          {(() => {
            const bannerRun = activeBomRun ?? selectedBomRun ?? bomRuns.find((r) => r.status === 'completed') ?? bomRuns[0] ?? null;
            const summary = bannerRun ? computeAnalyticsSummary(bannerRun) : null;
            const hasData = summary && summary.quoteCount > 0;
            return (
              <button
                onClick={() => navigate(`/project/${id}/analytics`)}
                className="group w-full mb-4 text-left flex items-center gap-4 px-4 py-3.5 bg-surface border border-line rounded-lg shadow-xs hover:border-line-strong transition-colors"
              >
                <div className="size-9 rounded-md bg-brand-soft border border-brand-line flex items-center justify-center shrink-0">
                  <BarChart3 className="size-4 text-brand" strokeWidth={1.75} />
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-baseline gap-2.5">
                    <span className="eyebrow">BOM analytics</span>
                    <span className="text-[13px] font-semibold text-ink">Full consulting-style deck</span>
                  </div>
                  <p className="text-[12px] text-ink-3 mt-0.5 truncate num">
                    {hasData
                      ? `${formatCurrency(summary!.totalSpend)} projected · ${summary!.avlCoverage.toFixed(0)}% AVL · ${summary!.riskCount} risk${summary!.riskCount !== 1 ? 's' : ''}`
                      : bomRuns.length > 0
                        ? 'Generate or complete a BOM run to unlock the full deck'
                        : 'Executive summary · 6 exhibits · automated findings'}
                  </p>
                </div>

                {hasData && summary && (
                  <div className="hidden lg:flex items-center divide-x divide-line">
                    <InlineStat icon={DollarSign} label="Spend" value={formatCurrency(summary.totalSpend)} />
                    <InlineStat icon={CheckCircle2} label="Parts" value={`${summary.itemCount}`} />
                    <InlineStat icon={Shield} label="AVL" value={`${summary.avlCoverage.toFixed(0)}%`} tone={summary.avlCoverage >= 80 ? 'positive' : summary.avlCoverage >= 50 ? 'caution' : 'risk'} />
                    <InlineStat icon={AlertTriangle} label="Risks" value={`${summary.riskCount}`} tone={summary.riskCount === 0 ? 'positive' : 'risk'} />
                  </div>
                )}

                <span className="shrink-0 inline-flex items-center gap-1.5 text-[13px] font-medium text-brand group-hover:text-brand-strong pl-2">
                  Open the deck
                  <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" strokeWidth={1.75} />
                </span>
              </button>
            );
          })()}

          <BomEmailPanel
            runId={activeBomRun?.id ?? selectedBomRunId}
            runStatus={(selectedBomRun ?? activeBomRun)?.status}
            composerTrigger={emailComposerTrigger}
            onComposerTriggerHandled={() => setEmailComposerTrigger(null)}
          />

          <BomResultsPanel
            runs={bomRuns}
            selectedRun={activeBomRun ?? selectedBomRun ?? null}
            selectedRunId={activeBomRun?.id ?? selectedBomRunId}
            onSelectRun={(runId) => setSelectedBomRunId(runId)}
          />

          {activeTab === 'extraction' && (() => {
            const FILTERS = [
              { value: 'all' as const, label: 'All' },
              { value: 'processing' as const, label: 'Processing' },
              { value: 'processed' as const, label: 'Extracted' },
              { value: 'failed' as const, label: 'Failed' },
            ];
            const filtered = combinedFiles.filter((f) => {
              if (extractionFilter === 'all') return true;
              return f.status === extractionFilter;
            });
            return (
              <div>
                {/* Filter chips */}
                <div className="flex items-center gap-1.5 mb-3">
                  {FILTERS.map((f) => {
                    const count = f.value === 'all'
                      ? combinedFiles.length
                      : combinedFiles.filter(x => x.status === f.value).length;
                    const active = extractionFilter === f.value;
                    return (
                      <button
                        key={f.value}
                        onClick={() => setExtractionFilter(f.value)}
                        className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md text-[12px] font-medium border transition-colors ${
                          active
                            ? 'bg-brand-soft text-brand-strong border-brand-line'
                            : 'bg-surface text-ink-2 border-line hover:border-line-strong'
                        }`}
                      >
                        {f.label}
                        <span className={`num text-[11px] ${active ? 'text-brand' : 'text-ink-4'}`}>{count}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Extraction run cards */}
                {filtered.length === 0 ? (
                  <div className="bg-surface border border-line rounded-lg shadow-xs">
                    <Empty
                      icon={<CheckCircle2 className="size-4" strokeWidth={1.75} />}
                      title="No extraction runs"
                      body="Upload CAD files to start an extraction run."
                    />
                  </div>
                ) : (
                  <div className="space-y-2">
                    {filtered.map((file) => (
                      <ExtractionRunCard key={file.id} file={file} apiFetch={apiFetch} projectId={id!} />
                    ))}
                  </div>
                )}
              </div>
            );
          })()}

          {activeTab === 'vault' && <ConnectedSourcesPanel projectId={id!} />}
          {activeTab === 'vault' && (
            <div
              role="button"
              tabIndex={0}
              aria-disabled={uploading}
              onClick={() => { if (!uploading) fileInputRef.current?.click(); }}
              onKeyDown={(e) => {
                if ((e.key === 'Enter' || e.key === ' ') && !uploading) {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              onDragOver={(e) => { e.preventDefault(); if (!dragOver) setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={handleDrop}
              className={`mb-4 flex items-center gap-3 px-4 h-16 rounded-lg border border-dashed transition-colors outline-none focus-visible:ring-2 focus-visible:ring-brand/15 focus-visible:border-brand ${
                uploading ? 'cursor-default' : 'cursor-pointer'
              } ${
                dragOver
                  ? 'border-brand bg-brand-soft'
                  : 'border-line-strong bg-surface hover:border-brand hover:bg-brand-soft/40'
              }`}
            >
              <div className={`size-8 rounded-md border flex items-center justify-center shrink-0 ${dragOver ? 'border-brand-line bg-surface text-brand' : 'border-line bg-fill text-ink-3'}`}>
                {uploading
                  ? <Loader2 className="size-4 animate-spin" strokeWidth={1.75} />
                  : <Upload className="size-4" strokeWidth={1.75} />}
              </div>
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-ink">
                  {uploading ? 'Uploading…' : <>Drop a drawing here, or <span className="text-brand">browse</span></>}
                </p>
                <p className="text-[12px] text-ink-3">STEP, IGES, PDF, DWG, DXF, MATLAB (.m, .mat). Geometry is extracted on upload.</p>
              </div>
            </div>
          )}
          {activeTab === 'vault' ? (
            <div className="bg-surface border border-line rounded-lg shadow-xs overflow-hidden">
              <TableHead
                cols={[
                  ['Name', 'col-span-5'],
                  ['Type', 'col-span-2'],
                  ['Size', 'col-span-2 text-right'],
                  ['Status', 'col-span-2'],
                  ['', 'col-span-1'],
                ]}
              />

              {filesLoading && Array.from({ length: 4 }).map((_, i) => <SkeletonRow key={i} />)}

              {filesError && (
                <div className="px-4 py-8 text-center">
                  <p className="text-[13px] text-negative">Couldn't load files.</p>
                </div>
              )}

              {!filesLoading && combinedFiles.length === 0 && (
                <Empty
                  icon={<File className="size-4" strokeWidth={1.75} />}
                  title="No files uploaded yet"
                  body="Drop a file above or use Upload files to add STEP, PDF, or CAD files."
                />
              )}

              {combinedFiles.map((file) => (
                <FileRow key={file.id} file={file} apiFetch={apiFetch} projectId={id!} />
              ))}
            </div>
          ) : activeTab === 'library' && (
            libraryLoading ? (
              <div className="flex items-center justify-center py-16">
                <Loader2 className="size-5 animate-spin text-ink-4" />
              </div>
            ) : projectLibraryFiles.length === 0 ? (
              <div className="bg-surface border border-line rounded-lg shadow-xs">
                <Empty
                  icon={<BookOpen className="size-4" strokeWidth={1.75} />}
                  title="Library is empty"
                  body='Use "Add to Library" to upload spreadsheets, PDFs, and other project reference docs.'
                />
              </div>
            ) : (
              <div className="bg-surface border border-line rounded-lg shadow-xs overflow-hidden">
                <TableHead
                  cols={[
                    ['Name', 'col-span-5'],
                    ['Type', 'col-span-2'],
                    ['Size', 'col-span-2 text-right'],
                    ['Uploaded', 'col-span-2'],
                    ['', 'col-span-1'],
                  ]}
                />
                {projectLibraryFiles.map((doc) => (
                  <div key={doc.id} className={`${FILE_GRID} h-10 border-b border-line last:border-0 group hover:bg-canvas transition-colors`}>
                    <div className="col-span-5 flex items-center gap-2 min-w-0">
                      <FileText className="size-3.5 text-ink-4 shrink-0" strokeWidth={1.75} />
                      <span className="text-[13px] text-ink truncate">{doc.original_name}</span>
                    </div>
                    <div className="col-span-2">
                      <span className="font-mono text-[11px] text-ink-3 uppercase">{doc.file_type || '—'}</span>
                    </div>
                    <div className="col-span-2 text-right">
                      <span className="text-[12.5px] text-ink-2 num">{formatBytes(doc.file_size)}</span>
                    </div>
                    <div className="col-span-2">
                      <span className="text-[12.5px] text-ink-3 num">{formatDate(doc.created_at)}</span>
                    </div>
                    <div className="col-span-1 flex items-center justify-end gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        onClick={async () => {
                          try {
                            const res = await apiFetch(`/api/files/${doc.id}/download/`);
                            if (!res.ok) throw new Error();
                            const data = await res.json();
                            if (data?.url) window.open(data.url, '_blank', 'noopener');
                          } catch {
                            toast.error('Download failed');
                          }
                        }}
                        className="size-7 flex items-center justify-center rounded-md hover:bg-fill-2 text-ink-3 hover:text-ink transition-colors"
                        title="Download"
                      >
                        <Download className="size-3.5" />
                      </button>
                      <button
                        onClick={async () => {
                          if (!window.confirm(`Delete ${doc.original_name}?`)) return;
                          try {
                            const res = await apiFetch(`/api/files/${doc.id}/`, { method: 'DELETE' });
                            if (!res.ok && res.status !== 204) throw new Error();
                            toast.success('File deleted');
                            queryClient.invalidateQueries({ queryKey: ['project-library-files', id] });
                          } catch {
                            toast.error('Delete failed');
                          }
                        }}
                        className="size-7 flex items-center justify-center rounded-md hover:bg-negative-soft text-ink-3 hover:text-negative transition-colors"
                        title="Delete"
                      >
                        <Trash className="size-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )
          )}
        </div>
      </div>

    </div>
  );
}
