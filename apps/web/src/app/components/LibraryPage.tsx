import { useState, useRef, useCallback, useEffect } from 'react';
import { Upload, Trash2, Download, BookOpen, X, Loader2, FileText, Filter } from 'lucide-react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useApiClient } from '../../api/client';
import type { LibraryDocument, LibraryDocType } from '../../api/types';
import { toast } from 'sonner';
import { Btn, Empty, PageHeader, Pill, type Tone } from './shell/kit';
import { useSearchParams } from 'react-router';

// ── Constants ─────────────────────────────────────────────────────────────────

const DOC_TYPES: { value: LibraryDocType; label: string; description: string }[] = [
  { value: 'avl', label: 'Approved Vendor List', description: 'Filter supplier search to approved vendors only' },
  { value: 'material-spec', label: 'Material Specification', description: 'Cross-reference material grades & properties' },
  { value: 'compliance', label: 'Compliance Document', description: 'Verify RoHS / REACH / ITAR per supplier' },
  { value: 'previous-bom', label: 'Previous BOM', description: 'Baseline pricing & delta analysis' },
  { value: 'scorecard', label: 'Supplier Scorecard', description: 'Rank suppliers by historical performance' },
  { value: 'standard', label: 'Design Standard', description: 'Check parts against internal design standards' },
  { value: 'preferred-materials', label: 'Preferred Materials', description: 'Auto-suggest materials before falling back to web' },
];

const TYPE_TONE: Record<LibraryDocType, Tone> = {
  'avl': 'brand',
  'material-spec': 'buy',
  'compliance': 'warn',
  'previous-bom': 'positive',
  'scorecard': 'neutral',
  'standard': 'neutral',
  'preferred-materials': 'neutral',
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function TypeTag({ docType }: { docType: LibraryDocType | '' }) {
  if (!docType) {
    return (
      <span className="inline-flex items-center h-5 px-1.5 text-[11px] rounded border border-dashed border-line-strong text-ink-4">
        Untagged
      </span>
    );
  }
  const label = DOC_TYPES.find((t) => t.value === docType)?.label ?? docType;
  return <Pill tone={TYPE_TONE[docType] ?? 'neutral'}>{label}</Pill>;
}

// ── Type-tag picker modal ─────────────────────────────────────────────────────

function TagPickerModal({
  title,
  current,
  onSelect,
  onClose,
  uploading,
}: {
  title: string;
  current?: LibraryDocType | '';
  onSelect: (t: LibraryDocType) => void;
  onClose: () => void;
  uploading?: boolean;
}) {
  const [selected, setSelected] = useState<LibraryDocType | ''>(current ?? '');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/30">
      <div className="bg-surface border border-line rounded-xl shadow-lg w-full max-w-md mx-4">
        <div className="flex items-center justify-between px-5 h-12 border-b border-line">
          <h3 className="text-[14px] font-semibold text-ink truncate">{title}</h3>
          <button onClick={onClose} className="size-7 -mr-1.5 flex items-center justify-center rounded-md text-ink-4 hover:text-ink hover:bg-fill transition-colors">
            <X className="size-4" />
          </button>
        </div>
        <div className="p-2 max-h-96 overflow-y-auto">
          {DOC_TYPES.map((t) => (
            <button
              key={t.value}
              onClick={() => setSelected(t.value)}
              className={`w-full text-left px-3 py-2.5 rounded-md border transition-colors ${
                selected === t.value
                  ? 'border-brand-line bg-brand-soft'
                  : 'border-transparent hover:bg-canvas'
              }`}
            >
              <div className="flex items-start gap-2.5">
                <span className={`mt-0.5 size-3.5 rounded-full border flex-shrink-0 flex items-center justify-center ${selected === t.value ? 'border-brand bg-brand' : 'border-line-strong bg-surface'}`}>
                  {selected === t.value && <span className="size-1.5 rounded-full bg-white" />}
                </span>
                <div>
                  <p className="text-[13px] font-medium text-ink">{t.label}</p>
                  <p className="text-[12px] text-ink-3 mt-0.5">{t.description}</p>
                </div>
              </div>
            </button>
          ))}
        </div>
        <div className="flex justify-end gap-2 px-5 py-3 border-t border-line bg-canvas rounded-b-xl">
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn
            variant="primary"
            onClick={() => selected && onSelect(selected as LibraryDocType)}
            disabled={!selected || uploading}
          >
            {uploading && <Loader2 className="size-3.5 animate-spin" />}
            Confirm
          </Btn>
        </div>
      </div>
    </div>
  );
}

// ── Delete confirmation ───────────────────────────────────────────────────────

function DeleteConfirm({ name, onConfirm, onCancel }: { name: string; onConfirm: () => void; onCancel: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/30">
      <div className="bg-surface border border-line rounded-xl shadow-lg w-full max-w-sm mx-4 p-5">
        <h3 className="text-[14px] font-semibold text-ink mb-1">Remove document</h3>
        <p className="text-[13px] text-ink-3 leading-relaxed">Remove <span className="font-medium text-ink">{name}</span> from the Library? BOM runs that used it will not be affected.</p>
        <div className="flex justify-end gap-2 mt-5">
          <Btn onClick={onCancel}>Cancel</Btn>
          <button
            onClick={onConfirm}
            className="inline-flex items-center justify-center h-8 px-3 rounded-md text-[13px] font-medium bg-negative text-white border border-negative hover:opacity-90 transition-opacity"
          >
            Remove
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────

export function LibraryPage() {
  const apiFetch = useApiClient();
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();

  // Upload flow state
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [deleting, setDeleting] = useState<LibraryDocument | null>(null);

  // Retag flow (PATCH doc_type)
  const [retagDoc, setRetagDoc] = useState<LibraryDocument | null>(null);
  const [retagging, setRetagging] = useState(false);

  // Filter state
  const [filterType, setFilterType] = useState<LibraryDocType | 'all'>('all');
  const [showFilterPanel, setShowFilterPanel] = useState(false);
  // Reference time for the "recent" view, captured once on mount (keeps render pure).
  const [now] = useState(() => Date.now());

  const invalidate = useCallback(() => qc.invalidateQueries({ queryKey: ['library'] }), [qc]);

  const { data: docs = [], isLoading } = useQuery<LibraryDocument[]>({
    queryKey: ['library'],
    queryFn: async () => {
      const res = await apiFetch('/api/library/documents/');
      if (!res.ok) throw new Error('Failed to load library');
      return res.json();
    },
  });

  // Sidebar quick-action signals via URL params
  const uploadParam = searchParams.get('upload');
  const filterParam = searchParams.get('filter');
  const viewParam = searchParams.get('view');

  useEffect(() => {
    if (uploadParam === '1') {
      fileRef.current?.click();
      setSearchParams((p) => { p.delete('upload'); return p; }, { replace: true });
    }
  }, [uploadParam, setSearchParams]);

  // Open the filter panel during render when the sidebar signal arrives; the effect only clears the URL param.
  if (filterParam === '1' && !showFilterPanel) setShowFilterPanel(true);

  useEffect(() => {
    if (filterParam === '1') {
      setSearchParams((p) => { p.delete('filter'); return p; }, { replace: true });
    }
  }, [filterParam, setSearchParams]);

  const visibleDocs = docs.filter((doc) => {
    if (viewParam === 'recent') {
      const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
      if (new Date(doc.uploaded_at).getTime() < weekAgo) return false;
    }
    if (filterType !== 'all' && doc.doc_type !== filterType) return false;
    return true;
  });

  async function handleFileSelected(file: File) {
    setPendingFile(file);
  }

  async function handleConfirmUpload(docType: LibraryDocType) {
    if (!pendingFile) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', pendingFile);
      fd.append('doc_type', docType);
      const res = await apiFetch('/api/library/documents/', { method: 'POST', body: fd });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.detail ?? 'Upload failed');
      }
      toast.success(`"${pendingFile.name}" added to Library.`);
      invalidate();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Upload failed');
    } finally {
      setUploading(false);
      setPendingFile(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await apiFetch(`/api/library/documents/${id}/`, { method: 'DELETE' });
      if (!res.ok && res.status !== 204) throw new Error('Delete failed');
    },
    onSuccess: () => { toast.success('Document removed.'); invalidate(); setDeleting(null); },
    onError: () => toast.error('Failed to remove document.'),
  });

  async function handleRetag(docType: LibraryDocType) {
    if (!retagDoc) return;
    setRetagging(true);
    try {
      const res = await apiFetch(`/api/library/documents/${retagDoc.id}/`, {
        method: 'PATCH',
        body: JSON.stringify({ doc_type: docType }),
      });
      if (!res.ok) throw new Error('Failed to update tag');
      toast.success('Document type updated.');
      invalidate();
    } catch {
      toast.error('Failed to update document type.');
    } finally {
      setRetagging(false);
      setRetagDoc(null);
    }
  }

  async function handleDownload(doc: LibraryDocument) {
    try {
      const res = await apiFetch(`/api/library/documents/${doc.id}/download/`);
      if (!res.ok) throw new Error('Download failed');
      const data = await res.json();
      if (data?.url) window.open(data.url, '_blank', 'noopener');
    } catch {
      toast.error('Download failed');
    }
  }

  return (
    <div className="flex-1 flex flex-col h-full bg-canvas">
      <PageHeader
        eyebrow="Workspace"
        title="Knowledge Base"
        subtitle="Reference documents the BOM research agent checks before going to the web: AVLs, material specs, compliance, past BOMs."
        actions={
          <Btn variant="primary" onClick={() => fileRef.current?.click()}>
            <Upload className="size-3.5" />
            Upload document
          </Btn>
        }
      />

      <div className="flex-1 overflow-y-auto px-8 py-6">
        {/* Upload zone */}
        <div
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const f = e.dataTransfer.files[0];
            if (f) handleFileSelected(f);
          }}
          onClick={() => fileRef.current?.click()}
          className={`flex items-center gap-3 border border-dashed rounded-lg px-4 py-3.5 cursor-pointer transition-colors mb-5 ${
            dragging ? 'border-brand bg-brand-soft' : 'border-line-strong hover:border-ink-4 bg-surface'
          }`}
        >
          <div className="size-8 rounded-md bg-fill border border-line flex items-center justify-center shrink-0">
            <Upload className="size-4 text-ink-3" />
          </div>
          <div className="min-w-0">
            <p className="text-[13px] font-medium text-ink">Drop a reference document here, or click to browse</p>
            <p className="text-[12px] text-ink-4 mt-0.5">.xlsx · .csv · .pdf · .docx</p>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx,.csv,.pdf,.docx,text/csv"
            className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFileSelected(f); }}
          />
        </div>

        {/* Filter bar */}
        {(showFilterPanel || filterType !== 'all') && (
          <div className="flex items-center gap-1.5 mb-3 flex-wrap">
            <span className="eyebrow mr-1">Type</span>
            <button
              onClick={() => setFilterType('all')}
              className={`h-7 px-2.5 rounded-md text-[12px] font-medium border transition-colors ${filterType === 'all' ? 'bg-ink text-white border-ink' : 'bg-surface text-ink-3 border-line hover:border-line-strong hover:text-ink'}`}
            >
              All types
            </button>
            {DOC_TYPES.map((t) => (
              <button
                key={t.value}
                onClick={() => setFilterType(filterType === t.value ? 'all' : t.value)}
                className={`h-7 px-2.5 rounded-md text-[12px] font-medium border transition-colors ${filterType === t.value ? 'bg-ink text-white border-ink' : 'bg-surface text-ink-3 border-line hover:border-line-strong hover:text-ink'}`}
              >
                {t.label}
              </button>
            ))}
            <button
              onClick={() => { setFilterType('all'); setShowFilterPanel(false); }}
              className="ml-auto h-7 px-2 rounded-md flex items-center gap-1 text-[12px] text-ink-3 hover:text-ink hover:bg-fill transition-colors"
            >
              <X className="size-3.5" /> Clear
            </button>
          </div>
        )}

        {/* Document list */}
        {isLoading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-[12.5px] text-ink-3">
            <Loader2 className="size-3.5 animate-spin" />
            Loading documents
          </div>
        ) : docs.length === 0 ? (
          <div className="bg-surface border border-line rounded-lg">
            <Empty
              icon={<BookOpen className="size-4" />}
              title="Knowledge Base is empty"
              body="Add your AVL, material specs, compliance docs, and supplier scorecards. The BOM agent will reference them automatically before searching the web."
            />
          </div>
        ) : visibleDocs.length === 0 ? (
          <div className="bg-surface border border-line rounded-lg">
            <Empty icon={<Filter className="size-4" />} title="No documents match" body="Try adjusting your filters." />
          </div>
        ) : (
          <div className="bg-surface border border-line rounded-lg shadow-xs overflow-hidden">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="bg-canvas h-8 text-left">
                  <th className="px-4 eyebrow font-medium">Document</th>
                  <th className="px-3 eyebrow font-medium">Type</th>
                  <th className="px-3 eyebrow font-medium">Uploaded</th>
                  <th className="px-3 eyebrow font-medium text-right">Size</th>
                  <th className="px-3 eyebrow font-medium">BOM runs</th>
                  <th className="px-4" />
                </tr>
              </thead>
              <tbody>
                {visibleDocs.map((doc) => (
                  <tr key={doc.id} className="h-10 border-t border-line hover:bg-canvas transition-colors group">
                    <td className="px-4">
                      <div className="flex items-center gap-2 min-w-0">
                        <FileText className="size-3.5 text-ink-4 flex-shrink-0" strokeWidth={1.75} />
                        <span className="font-medium text-ink truncate max-w-xs">{doc.original_name}</span>
                        <span className="font-mono text-[10px] px-1 h-4 inline-flex items-center bg-fill border border-line text-ink-3 rounded-sm uppercase">
                          {doc.file_type}
                        </span>
                      </div>
                    </td>
                    <td className="px-3">
                      <button
                        onClick={() => setRetagDoc(doc)}
                        className="hover:opacity-70 transition-opacity"
                        title="Change document type"
                      >
                        <TypeTag docType={doc.doc_type} />
                      </button>
                    </td>
                    <td className="px-3 text-ink-3 text-[12.5px] num">{formatDate(doc.uploaded_at)}</td>
                    <td className="px-3 text-ink-3 text-[12.5px] num text-right">{formatBytes(doc.file_size)}</td>
                    <td className="px-3">
                      {doc.bom_run_count > 0 ? (
                        <Pill tone="positive" dot>
                          <span className="num">Used by {doc.bom_run_count} run{doc.bom_run_count !== 1 ? 's' : ''}</span>
                        </Pill>
                      ) : (
                        <span className="text-[12px] text-ink-4">Not yet used</span>
                      )}
                    </td>
                    <td className="px-4">
                      <div className="flex items-center gap-0.5 justify-end opacity-0 group-hover:opacity-100 transition-opacity">
                        <button
                          onClick={() => handleDownload(doc)}
                          className="size-7 flex items-center justify-center rounded-md hover:bg-fill text-ink-4 hover:text-ink transition-colors"
                          title="Download"
                        >
                          <Download className="size-3.5" />
                        </button>
                        <button
                          onClick={() => setDeleting(doc)}
                          className="size-7 flex items-center justify-center rounded-md hover:bg-negative-soft text-ink-4 hover:text-negative transition-colors"
                          title="Remove"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Type-tag modal for new uploads */}
      {pendingFile && (
        <TagPickerModal
          title={`Tag "${pendingFile.name}"`}
          onSelect={handleConfirmUpload}
          onClose={() => { setPendingFile(null); if (fileRef.current) fileRef.current.value = ''; }}
          uploading={uploading}
        />
      )}

      {/* Re-tag existing document */}
      {retagDoc && (
        <TagPickerModal
          title={`Change type for "${retagDoc.original_name}"`}
          current={retagDoc.doc_type}
          onSelect={handleRetag}
          onClose={() => setRetagDoc(null)}
          uploading={retagging}
        />
      )}

      {deleting && (
        <DeleteConfirm
          name={deleting.original_name}
          onConfirm={() => deleteMutation.mutate(deleting.id)}
          onCancel={() => setDeleting(null)}
        />
      )}
    </div>
  );
}
