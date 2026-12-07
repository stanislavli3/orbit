import { useState, useRef, useCallback, useEffect } from 'react';
import { useUser, useClerk } from '@clerk/clerk-react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { LogOut, Ban, Plus, Pencil, Trash2, Upload, X, Search, Mail, MessageSquare, Link2, ShieldCheck } from 'lucide-react';
import { PageHeader, Pill } from './shell/kit';
import { WorkspaceSourcesSection } from './WorkspaceSourcesSection';
import { useApiClient } from '../../api/client';
import type { TeamContact, GmailCredentialStatus, GmailOAuthStartResponse } from '../../api/types';
import { toast } from 'sonner';

interface HealthResponse {
  status: string;
  anthropic: boolean;
}

const INPUT =
  'h-8 px-2.5 bg-surface border border-line rounded-md text-[13px] text-ink placeholder:text-ink-4 hover:border-line-strong focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15 transition-colors';
const LABEL = 'block text-[12px] font-medium text-ink-2 mb-1';
const BTN_PRIMARY =
  'inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-md text-[13px] font-medium bg-ink text-white border border-ink hover:bg-ink-hover disabled:opacity-40 disabled:pointer-events-none transition-colors';
const BTN_SECONDARY =
  'inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-md text-[13px] font-medium bg-surface text-ink border border-line shadow-xs hover:border-line-strong hover:bg-canvas disabled:opacity-40 disabled:pointer-events-none transition-colors';
const ICON_BTN = 'size-7 flex items-center justify-center rounded-md text-ink-4 transition-colors';

function StatusBadge({ ok, label }: { ok: boolean; label: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-[13px] text-ink-2">{label}</span>
      <Pill tone={ok ? 'positive' : 'negative'} dot>
        {ok ? 'Configured' : 'Not configured'}
      </Pill>
    </div>
  );
}

function ReadOnlyInput({ value }: { value: string }) {
  return (
    <input
      value={value}
      readOnly
      className="w-72 h-8 px-2.5 border border-line rounded-md text-[13px] text-ink-3 bg-canvas cursor-default focus:outline-none"
    />
  );
}

function FieldRow({ label, description, children }: { label: string; description: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-8 py-3.5 border-b border-line last:border-0">
      <div className="flex-1 min-w-0">
        <p className="text-[13px] font-medium text-ink">{label}</p>
        <p className="text-[12px] text-ink-3 mt-0.5">{description}</p>
      </div>
      <div className="shrink-0 flex items-center">{children}</div>
    </div>
  );
}

function SectionHead({
  title,
  description,
  actions,
  danger,
}: {
  title: string;
  description: string;
  actions?: React.ReactNode;
  danger?: boolean;
}) {
  return (
    <div className="flex items-end justify-between gap-4 mb-3">
      <div className="min-w-0">
        <h2 className={`text-[13px] font-semibold tracking-normal ${danger ? 'text-negative' : 'text-ink'}`}>{title}</h2>
        <p className="text-[12.5px] text-ink-3 mt-0.5">{description}</p>
      </div>
      {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

function Toggle({ on, onClick, label }: { on: boolean; onClick: () => void; label?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={on}
      onClick={onClick}
      className={`relative w-8 h-[18px] rounded-full transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/25 ${on ? 'bg-ink' : 'bg-line-strong'}`}
    >
      <span className={`absolute top-0.5 size-3.5 bg-white rounded-full shadow-xs transition-transform ${on ? 'translate-x-4' : 'translate-x-0.5'}`} />
    </button>
  );
}

function ModalShell({ title, onClose, width, children }: { title: string; onClose: () => void; width: string; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/30">
      <div className={`bg-surface border border-line rounded-xl shadow-lg w-full ${width} mx-4 max-h-[90vh] flex flex-col`}>
        <div className="flex items-center justify-between px-5 h-12 border-b border-line shrink-0">
          <h3 className="text-[14px] font-semibold text-ink">{title}</h3>
          <button type="button" onClick={onClose} className={`${ICON_BTN} -mr-1.5 hover:text-ink hover:bg-fill`} aria-label="Close">
            <X className="size-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

// ── Tag chip input ────────────────────────────────────────────────────────────
function TagInput({ tags, onChange }: { tags: string[]; onChange: (tags: string[]) => void }) {
  const [input, setInput] = useState('');

  function add() {
    const v = input.trim();
    if (v && !tags.includes(v)) onChange([...tags, v]);
    setInput('');
  }

  return (
    <div className="flex flex-wrap gap-1 items-center w-full min-h-8 px-1.5 py-1 border border-line rounded-md bg-surface hover:border-line-strong focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/15 transition-colors">
      {tags.map((t) => (
        <span key={t} className="inline-flex items-center gap-1 h-5 pl-1.5 pr-1 rounded border border-line bg-fill text-[11.5px] text-ink-2">
          {t}
          <button type="button" onClick={() => onChange(tags.filter((x) => x !== t))} className="text-ink-4 hover:text-negative">
            <X className="size-3" />
          </button>
        </span>
      ))}
      <input
        value={input}
        onChange={(e) => setInput(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(); } }}
        onBlur={add}
        placeholder={tags.length === 0 ? 'Type and press Enter…' : ''}
        className="flex-1 min-w-[120px] h-6 px-1 text-[13px] text-ink placeholder:text-ink-4 focus:outline-none bg-transparent"
      />
    </div>
  );
}

// ── Contact modal (add / edit) ────────────────────────────────────────────────
interface ContactModalProps {
  contact?: TeamContact | null;
  onClose: () => void;
  onSave: (data: Partial<TeamContact>) => Promise<void>;
}

function ContactModal({ contact, onClose, onSave }: ContactModalProps) {
  const [form, setForm] = useState({
    full_name: contact?.full_name ?? '',
    email: contact?.email ?? '',
    role: contact?.role ?? '',
    department: contact?.department ?? '',
    expertise_tags: contact?.expertise_tags ?? [] as string[],
    slack_handle: contact?.slack_handle ?? '',
    preferred_channel: (contact?.preferred_channel ?? 'email') as 'email' | 'slack',
    notes: contact?.notes ?? '',
    allow_automated: contact?.allow_automated ?? true,
  });
  const [saving, setSaving] = useState(false);

  function set(key: string, value: unknown) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave(form);
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalShell title={contact ? 'Edit contact' : 'Add contact'} onClose={onClose} width="max-w-lg">
      <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto">
        <div className="px-5 py-4 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={LABEL}>Full name *</label>
              <input required value={form.full_name} onChange={(e) => set('full_name', e.target.value)}
                className={`${INPUT} w-full`} />
            </div>
            <div>
              <label className={LABEL}>Email *</label>
              <input required type="email" value={form.email} onChange={(e) => set('email', e.target.value)}
                className={`${INPUT} w-full`} />
            </div>
            <div>
              <label className={LABEL}>Role *</label>
              <input required value={form.role} onChange={(e) => set('role', e.target.value)}
                className={`${INPUT} w-full`} />
            </div>
            <div>
              <label className={LABEL}>Department</label>
              <input value={form.department} onChange={(e) => set('department', e.target.value)}
                className={`${INPUT} w-full`} />
            </div>
          </div>

          <div>
            <label className={LABEL}>Expertise tags</label>
            <TagInput tags={form.expertise_tags} onChange={(t) => set('expertise_tags', t)} />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={LABEL}>Slack handle</label>
              <input value={form.slack_handle} onChange={(e) => set('slack_handle', e.target.value)}
                placeholder="@handle"
                className={`${INPUT} w-full`} />
            </div>
            <div>
              <label className={LABEL}>Preferred channel</label>
              <div className="flex p-0.5 bg-fill border border-line rounded-md">
                {(['email', 'slack'] as const).map((ch) => (
                  <button key={ch} type="button"
                    onClick={() => set('preferred_channel', ch)}
                    className={`flex-1 flex items-center justify-center gap-1.5 h-7 rounded-[4px] text-[12.5px] transition-colors ${form.preferred_channel === ch ? 'bg-surface text-ink shadow-xs ring-1 ring-line' : 'text-ink-3 hover:text-ink'}`}>
                    {ch === 'email' ? <Mail className="size-3.5" /> : <MessageSquare className="size-3.5" />}
                    {ch.charAt(0).toUpperCase() + ch.slice(1)}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <label className={LABEL}>Notes</label>
            <textarea value={form.notes} onChange={(e) => set('notes', e.target.value)} rows={2}
              className={`${INPUT} w-full h-auto py-1.5 resize-none`} />
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-line">
            <div>
              <p className="text-[13px] font-medium text-ink">Allow automated emails</p>
              <p className="text-[12px] text-ink-3">BOM agent may contact this person automatically.</p>
            </div>
            <Toggle on={form.allow_automated} onClick={() => set('allow_automated', !form.allow_automated)} label="Allow automated emails" />
          </div>
        </div>

        <div className="flex justify-end gap-2 px-5 py-3 border-t border-line bg-canvas rounded-b-xl">
          <button type="button" onClick={onClose} className={BTN_SECONDARY}>
            Cancel
          </button>
          <button type="submit" disabled={saving} className={BTN_PRIMARY}>
            {saving ? 'Saving…' : contact ? 'Save changes' : 'Add contact'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

// ── CSV import modal ──────────────────────────────────────────────────────────
interface CsvRow { full_name: string; email: string; role: string; department: string; expertise_tags: string[] }
interface CsvError { row: number; errors: string[]; data: { name: string; email: string } }

function CsvImportModal({ onClose, onImported }: { onClose: () => void; onImported: () => void }) {
  const apiFetch = useApiClient();
  const [preview, setPreview] = useState<CsvRow[] | null>(null);
  const [csvErrors, setCsvErrors] = useState<CsvError[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function handleFile(f: File) {
    setFile(f);
    const fd = new FormData();
    fd.append('file', f);
    const res = await apiFetch('/api/team/contacts/import/?preview=true', { method: 'POST', body: fd });
    const data = await res.json();
    if (!res.ok) { toast.error(data.detail ?? 'Preview failed'); return; }
    setPreview(data.preview);
    setCsvErrors(data.errors ?? []);
  }

  async function handleConfirm() {
    if (!file) return;
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiFetch('/api/team/contacts/import/', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) { toast.error(data.detail ?? 'Import failed'); return; }
      toast.success(`Imported ${data.created_count} contact${data.created_count !== 1 ? 's' : ''}${data.skipped_count ? `, skipped ${data.skipped_count} duplicates` : ''}.`);
      onImported();
      onClose();
    } finally {
      setImporting(false);
    }
  }

  return (
    <ModalShell title="Import contacts from CSV" onClose={onClose} width="max-w-2xl">
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
        {!preview ? (
          <div
            onClick={() => fileRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) handleFile(f); }}
            className="border border-dashed border-line-strong rounded-lg px-6 py-10 text-center cursor-pointer hover:border-ink-4 hover:bg-canvas transition-colors">
            <div className="size-8 mx-auto mb-3 rounded-md bg-fill border border-line flex items-center justify-center">
              <Upload className="size-4 text-ink-3" />
            </div>
            <p className="text-[13px] text-ink font-medium">Drop a CSV file here, or click to browse</p>
            <p className="text-[12px] text-ink-4 mt-1">Required columns: Name, Email, Role. Optional: Department, Tags</p>
            <input ref={fileRef} type="file" accept=".csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); }} />
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between">
              <p className="text-[13px] text-ink num">
                <span className="font-medium">{preview.length}</span> rows ready to import
                {csvErrors.length > 0 && <span className="text-negative ml-2">· {csvErrors.length} with errors (will be skipped)</span>}
              </p>
              <button onClick={() => { setPreview(null); setCsvErrors([]); setFile(null); }} className="h-7 px-2 rounded-md text-[12px] text-ink-3 hover:text-ink hover:bg-fill transition-colors">Change file</button>
            </div>

            {csvErrors.length > 0 && (
              <div className="rounded-md bg-negative-soft border border-negative-line px-3 py-2 space-y-1">
                {csvErrors.map((e) => (
                  <p key={e.row} className="text-[12px] text-negative">Row <span className="num">{e.row}</span> ({e.data.email || e.data.name || '—'}): {e.errors.join(', ')}</p>
                ))}
              </div>
            )}

            <div className="rounded-lg border border-line overflow-hidden">
              <table className="w-full text-[12.5px]">
                <thead>
                  <tr className="bg-canvas h-8">
                    {['Name', 'Email', 'Role', 'Dept', 'Tags'].map((h) => (
                      <th key={h} className="px-3 text-left eyebrow font-medium">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {preview.map((r, i) => (
                    <tr key={i} className="h-9 border-t border-line">
                      <td className="px-3 text-ink">{r.full_name}</td>
                      <td className="px-3 text-ink-3">{r.email}</td>
                      <td className="px-3 text-ink-3">{r.role}</td>
                      <td className="px-3 text-ink-3">{r.department}</td>
                      <td className="px-3">
                        <div className="flex flex-wrap gap-1">
                          {r.expertise_tags.map((t) => (
                            <Pill key={t}>{t}</Pill>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {preview && (
        <div className="flex justify-end gap-2 px-5 py-3 border-t border-line bg-canvas rounded-b-xl shrink-0">
          <button onClick={onClose} className={BTN_SECONDARY}>Cancel</button>
          <button onClick={handleConfirm} disabled={importing || preview.length === 0} className={BTN_PRIMARY}>
            {importing ? 'Importing…' : `Import ${preview.length} contact${preview.length !== 1 ? 's' : ''}`}
          </button>
        </div>
      )}
    </ModalShell>
  );
}

// ── Delete confirm dialog ─────────────────────────────────────────────────────
function DeleteConfirmDialog({ name, onConfirm, onCancel }: { name: string; onConfirm: () => void; onCancel: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/30">
      <div className="bg-surface border border-line rounded-xl shadow-lg w-full max-w-sm mx-4 p-5">
        <h3 className="text-[14px] font-semibold text-ink mb-1">Remove contact</h3>
        <p className="text-[13px] text-ink-3 leading-relaxed">Remove <span className="font-medium text-ink">{name}</span> from your team directory? This cannot be undone.</p>
        <div className="flex justify-end gap-2 mt-5">
          <button onClick={onCancel} className={BTN_SECONDARY}>Cancel</button>
          <button onClick={onConfirm} className="inline-flex items-center justify-center h-8 px-3 rounded-md text-[13px] font-medium bg-negative text-white border border-negative hover:opacity-90 transition-opacity">Remove</button>
        </div>
      </div>
    </div>
  );
}

// ── Team contacts section ─────────────────────────────────────────────────────
function TeamContactsSection() {
  const apiFetch = useApiClient();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [editing, setEditing] = useState<TeamContact | null>(null);
  const [deleting, setDeleting] = useState<TeamContact | null>(null);
  const [showImport, setShowImport] = useState(false);

  const { data: contacts = [], isLoading } = useQuery<TeamContact[]>({
    queryKey: ['team-contacts', search],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (search) params.set('search', search);
      const res = await apiFetch(`/api/team/contacts/?${params}`);
      if (!res.ok) throw new Error('Failed to load contacts');
      return res.json();
    },
  });

  const invalidate = useCallback(() => qc.invalidateQueries({ queryKey: ['team-contacts'] }), [qc]);

  const createMutation = useMutation({
    mutationFn: async (data: Partial<TeamContact>) => {
      const res = await apiFetch('/api/team/contacts/', { method: 'POST', body: JSON.stringify(data) });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.email?.[0] ?? err.detail ?? 'Failed to add contact');
      }
    },
    onSuccess: () => { toast.success('Contact added.'); invalidate(); },
    onError: (e: Error) => toast.error(e.message),
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: number; data: Partial<TeamContact> }) => {
      const res = await apiFetch(`/api/team/contacts/${id}/`, { method: 'PATCH', body: JSON.stringify(data) });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.email?.[0] ?? err.detail ?? 'Failed to update contact');
      }
    },
    onSuccess: () => { toast.success('Contact updated.'); invalidate(); },
    onError: (e: Error) => toast.error(e.message),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await apiFetch(`/api/team/contacts/${id}/`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to delete contact');
    },
    onSuccess: () => { toast.success('Contact removed.'); invalidate(); setDeleting(null); },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <section className="py-6">
      <SectionHead
        title="Team"
        description="Colleagues the BOM agent can contact for missing specs."
        actions={
          <>
            <button onClick={() => setShowImport(true)} className={BTN_SECONDARY}>
              <Upload className="size-3.5" />
              Import CSV
            </button>
            <button onClick={() => setShowAdd(true)} className={BTN_PRIMARY}>
              <Plus className="size-3.5" />
              Add contact
            </button>
          </>
        }
      />

      {/* Search */}
      <div className="relative mb-3">
        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-ink-4" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by name, role, or tag…"
          className={`${INPUT} w-full pl-8`}
        />
      </div>

      {/* Table */}
      {isLoading ? (
        <p className="text-[12.5px] text-ink-4 py-4 text-center">Loading…</p>
      ) : contacts.length === 0 ? (
        <div className="text-center px-6 py-10 bg-surface border border-line rounded-lg">
          <p className="text-[13px] font-medium text-ink">
            {search ? 'No contacts match your search.' : 'Add your first team member to unlock automated BOM research emails'}
          </p>
          {!search && (
            <button onClick={() => setShowAdd(true)}
              className="mt-3 text-[13px] font-medium text-brand hover:underline underline-offset-2">
              Add a contact
            </button>
          )}
        </div>
      ) : (
        <div className="bg-surface rounded-lg border border-line shadow-xs overflow-hidden">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="bg-canvas h-8 text-left">
                <th className="px-4 eyebrow font-medium">Name</th>
                <th className="px-3 eyebrow font-medium">Role</th>
                <th className="px-3 eyebrow font-medium">Expertise</th>
                <th className="px-3 eyebrow font-medium">Channel</th>
                <th className="px-3 eyebrow font-medium">Auto</th>
                <th className="px-4" />
              </tr>
            </thead>
            <tbody>
              {contacts.map((c) => (
                <tr key={c.id} className="border-t border-line hover:bg-canvas transition-colors">
                  <td className="px-4 py-2">
                    <p className="font-medium text-ink">{c.full_name}</p>
                    <p className="text-[11.5px] text-ink-4">{c.email}</p>
                  </td>
                  <td className="px-3 py-2 text-ink-2">
                    <p>{c.role}</p>
                    {c.department && <p className="text-[11.5px] text-ink-4">{c.department}</p>}
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap gap-1">
                      {c.expertise_tags.map((t) => (
                        <Pill key={t}>{t}</Pill>
                      ))}
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    <span className="inline-flex items-center gap-1 text-[12px] text-ink-3">
                      {c.preferred_channel === 'slack'
                        ? <><MessageSquare className="size-3.5" /> Slack</>
                        : <><Mail className="size-3.5" /> Email</>}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    <span
                      className={`inline-block size-1.5 rounded-full ${c.allow_automated ? 'bg-positive' : 'bg-line-strong'}`}
                      title={c.allow_automated ? 'Automated emails allowed' : 'Automated emails off'}
                    />
                  </td>
                  <td className="px-4 py-2">
                    <div className="flex items-center gap-0.5 justify-end">
                      <button onClick={() => setEditing(c)} className={`${ICON_BTN} hover:bg-fill hover:text-ink`}>
                        <Pencil className="size-3.5" />
                      </button>
                      <button onClick={() => setDeleting(c)} className={`${ICON_BTN} hover:bg-negative-soft hover:text-negative`}>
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

      {/* Modals */}
      {showAdd && (
        <ContactModal
          onClose={() => setShowAdd(false)}
          onSave={(data) => createMutation.mutateAsync(data)}
        />
      )}
      {editing && (
        <ContactModal
          contact={editing}
          onClose={() => setEditing(null)}
          onSave={(data) => updateMutation.mutateAsync({ id: editing.id, data })}
        />
      )}
      {deleting && (
        <DeleteConfirmDialog
          name={deleting.full_name}
          onConfirm={() => deleteMutation.mutate(deleting.id)}
          onCancel={() => setDeleting(null)}
        />
      )}
      {showImport && (
        <CsvImportModal onClose={() => setShowImport(false)} onImported={invalidate} />
      )}
    </section>
  );
}

export function SettingsPage() {
  const { user } = useUser();
  const { signOut } = useClerk();
  const apiFetch = useApiClient();

  const meta = (user?.unsafeMetadata ?? {}) as Record<string, string>;

  // Profile state
  const [firstName, setFirstName] = useState(user?.firstName ?? '');
  const [lastName, setLastName] = useState(user?.lastName ?? '');
  const [role, setRole] = useState(meta.role ?? '');
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSuccess, setProfileSuccess] = useState(false);

  // Workspace state
  const [workspaceName, setWorkspaceName] = useState(meta.workspaceName ?? '');
  const [workspaceSlug, setWorkspaceSlug] = useState(meta.workspaceSlug ?? '');
  const [defaultPermissions, setDefaultPermissions] = useState(meta.defaultPermissions ?? 'private');
  const [workspaceSaving, setWorkspaceSaving] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [workspaceSuccess, setWorkspaceSuccess] = useState(false);
  const [gmailActionLoading, setGmailActionLoading] = useState(false);

  const { data: health } = useQuery<HealthResponse>({
    queryKey: ['health'],
    queryFn: async () => {
      const res = await apiFetch('/api/health/');
      if (!res.ok) throw new Error('Health check failed');
      return res.json();
    },
  });

  const queryClient = useQueryClient();
  const { data: gmailStatus } = useQuery<GmailCredentialStatus>({
    queryKey: ['gmail-credential'],
    queryFn: async () => {
      const res = await apiFetch('/api/team/gmail/credential/');
      if (!res.ok) throw new Error('Failed to load Gmail credential status');
      return res.json();
    },
  });

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const oauthStatus = params.get('gmail_oauth');
    if (!oauthStatus) return;

    const detail = params.get('detail');
    if (oauthStatus === 'connected') {
      toast.success('Gmail connected. BOM emails will now send from your account.');
      void queryClient.invalidateQueries({ queryKey: ['gmail-credential'] });
    } else {
      toast.error(detail ?? 'Gmail connection failed.');
    }

    params.delete('gmail_oauth');
    params.delete('detail');
    const next = params.toString();
    window.history.replaceState({}, '', `${window.location.pathname}${next ? `?${next}` : ''}`);
  }, [queryClient]);

  async function handleSaveProfile() {
    if (!user) return;
    setProfileSaving(true);
    setProfileError(null);
    setProfileSuccess(false);
    try {
      await user.update({
        firstName,
        lastName,
        unsafeMetadata: { ...meta, role },
      });
      setProfileSuccess(true);
      setTimeout(() => setProfileSuccess(false), 2000);
    } catch {
      setProfileError('Failed to save. Please try again.');
    } finally {
      setProfileSaving(false);
    }
  }

  async function handleSaveWorkspace() {
    if (!user) return;
    setWorkspaceSaving(true);
    setWorkspaceError(null);
    setWorkspaceSuccess(false);
    try {
      await user.update({
        unsafeMetadata: { ...meta, workspaceName, workspaceSlug, defaultPermissions },
      });
      setWorkspaceSuccess(true);
      setTimeout(() => setWorkspaceSuccess(false), 2000);
    } catch {
      setWorkspaceError('Failed to save. Please try again.');
    } finally {
      setWorkspaceSaving(false);
    }
  }

  async function handleConnectGmail() {
    setGmailActionLoading(true);
    try {
      const nextUrl = `${window.location.origin}/settings`;
      const res = await apiFetch('/api/team/gmail/oauth/start/', {
        method: 'POST',
        body: JSON.stringify({ next_url: nextUrl }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail ?? 'Failed to start Gmail connection.');
      }
      window.location.assign((data as GmailOAuthStartResponse).auth_url);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to start Gmail connection.');
      setGmailActionLoading(false);
    }
  }

  async function handleDisconnectGmail() {
    setGmailActionLoading(true);
    try {
      const res = await apiFetch('/api/team/gmail/credential/', { method: 'DELETE' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail ?? 'Failed to disconnect Gmail.');
      }
      await queryClient.invalidateQueries({ queryKey: ['gmail-credential'] });
      toast.success('Gmail disconnected.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to disconnect Gmail.');
    } finally {
      setGmailActionLoading(false);
    }
  }

  const email = user?.primaryEmailAddress?.emailAddress ?? '';

  return (
    <div className="flex-1 flex flex-col h-full bg-canvas">
      <PageHeader eyebrow="Account" title="Settings" subtitle="Your account, workspace, integrations, team and data sources." />

      <div className="flex-1 overflow-y-auto">
        <div className="max-w-[920px] mx-auto px-8 pb-10 divide-y divide-line">

          {/* ── Profile ─────────────────────────────────────────── */}
          <section className="py-6">
            <SectionHead
              title="Profile"
              description="Your personal information and account details."
              actions={
                <>
                  {profileError && <p className="text-[12px] text-negative">{profileError}</p>}
                  <button onClick={handleSaveProfile} disabled={profileSaving} className={BTN_PRIMARY}>
                    {profileSaving ? 'Saving…' : profileSuccess ? 'Saved' : 'Save'}
                  </button>
                </>
              }
            />
            <div className="bg-surface border border-line rounded-lg shadow-xs px-4">
              <FieldRow label="Full name" description="Your name as it appears across Orbit.">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    placeholder="First"
                    className={`${INPUT} w-36`}
                  />
                  <input
                    type="text"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    placeholder="Last"
                    className={`${INPUT} w-36`}
                  />
                </div>
              </FieldRow>

              <FieldRow label="Email address" description="Your primary contact email.">
                <ReadOnlyInput value={email} />
              </FieldRow>

              <FieldRow label="Role" description="Your role in the organization.">
                <input
                  type="text"
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  placeholder="e.g. Engineering Manager"
                  className={`${INPUT} w-72`}
                />
              </FieldRow>
            </div>
          </section>

          {/* ── Workspace ────────────────────────────────────────── */}
          <section className="py-6">
            <SectionHead
              title="Workspace"
              description="Workspace settings and default permissions."
              actions={
                <>
                  {workspaceError && <p className="text-[12px] text-negative">{workspaceError}</p>}
                  <button onClick={handleSaveWorkspace} disabled={workspaceSaving} className={BTN_PRIMARY}>
                    {workspaceSaving ? 'Saving…' : workspaceSuccess ? 'Saved' : 'Save'}
                  </button>
                </>
              }
            />
            <div className="bg-surface border border-line rounded-lg shadow-xs px-4">
              <FieldRow label="Workspace name" description="The name of your workspace.">
                <input
                  type="text"
                  value={workspaceName}
                  onChange={(e) => setWorkspaceName(e.target.value)}
                  placeholder="e.g. Orbit"
                  className={`${INPUT} w-72`}
                />
              </FieldRow>

              <FieldRow label="Workspace URL" description="Custom URL for your workspace.">
                <div className="flex items-center h-8 w-72 border border-line rounded-md overflow-hidden bg-surface hover:border-line-strong focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/15 transition-colors">
                  <span className="h-full flex items-center px-2.5 font-mono text-[12px] text-ink-4 bg-canvas border-r border-line select-none">
                    orbit.app/
                  </span>
                  <input
                    type="text"
                    value={workspaceSlug}
                    onChange={(e) => setWorkspaceSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                    placeholder="your-workspace"
                    className="flex-1 min-w-0 h-full px-2.5 text-[13px] text-ink placeholder:text-ink-4 focus:outline-none bg-transparent"
                  />
                </div>
              </FieldRow>

              <FieldRow label="Default file permissions" description="Who can access newly uploaded files.">
                <select
                  value={defaultPermissions}
                  onChange={(e) => setDefaultPermissions(e.target.value)}
                  className={`${INPUT} w-72 cursor-pointer`}
                >
                  <option value="private">Private — only you</option>
                  <option value="team">Team — all workspace members</option>
                  <option value="public">Public — anyone with the link</option>
                </select>
              </FieldRow>
            </div>
          </section>

          {/* ── API & Integrations ───────────────────────────────── */}
          <section className="py-6">
            <SectionHead title="API & Integrations" description="Status of external services connected to Orbit." />
            <div className="bg-surface border border-line rounded-lg shadow-xs px-4">
              <FieldRow label="Anthropic AI" description="Powers metadata extraction and the assistant.">
                {health ? (
                  <StatusBadge ok={health.anthropic} label="Anthropic AI" />
                ) : (
                  <span className="text-[12px] text-ink-4">Checking…</span>
                )}
              </FieldRow>

              <FieldRow label="Clerk Auth" description="Handles authentication and user sessions.">
                <StatusBadge ok={!!user} label="Clerk Auth" />
              </FieldRow>

              <FieldRow label="Gmail BOM Sender" description="Authorize Orbit to send BOM follow-ups from your Gmail and detect replies.">
                <div className="w-[420px] rounded-md border border-line bg-canvas px-3 py-2.5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <Link2 className="size-3.5 text-ink-3 shrink-0" />
                        <p className="text-[13px] font-medium text-ink truncate">
                          {gmailStatus?.connected ? gmailStatus.credential?.gmail_address ?? 'Connected' : 'Not connected'}
                        </p>
                      </div>
                      <p className="text-[12px] text-ink-3">
                        {gmailStatus?.connected
                          ? 'Refresh token stored securely. Orbit can send BOM emails and poll for replies.'
                          : 'Required before approved BOM drafts can actually send from your Gmail account.'}
                      </p>
                      {gmailStatus?.connected && gmailStatus.credential && (
                        <div className="flex flex-wrap items-center gap-2 pt-1 text-[11.5px] text-ink-3">
                          <Pill tone={gmailStatus.credential.has_refresh_token ? 'positive' : 'warn'}>
                            <ShieldCheck className="size-3" />
                            {gmailStatus.credential.has_refresh_token ? 'Offline access granted' : 'No refresh token'}
                          </Pill>
                          {gmailStatus.credential.token_expires_at && (
                            <span className="num">Access token refreshes after {new Date(gmailStatus.credential.token_expires_at).toLocaleString()}</span>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {gmailStatus?.connected && (
                        <button onClick={handleDisconnectGmail} disabled={gmailActionLoading} className={BTN_SECONDARY}>
                          Disconnect
                        </button>
                      )}
                      <button onClick={handleConnectGmail} disabled={gmailActionLoading} className={BTN_PRIMARY}>
                        {gmailActionLoading ? 'Opening…' : gmailStatus?.connected ? 'Reconnect Gmail' : 'Connect Gmail'}
                      </button>
                    </div>
                  </div>
                </div>
              </FieldRow>
            </div>
          </section>

          {/* ── Team Contacts ────────────────────────────────────── */}
          <TeamContactsSection />

          <WorkspaceSourcesSection />

          {/* ── Danger Zone ──────────────────────────────────────── */}
          <section className="py-6">
            <SectionHead title="Danger zone" description="Irreversible actions for your account." danger />
            <div className="bg-surface border border-negative-line rounded-lg shadow-xs px-4">
              <FieldRow label="Sign out" description="End your current session on this device.">
                <button onClick={() => signOut({ redirectUrl: '/signin' })} className={BTN_SECONDARY}>
                  <LogOut className="size-3.5" />
                  Sign out
                </button>
              </FieldRow>

              <FieldRow label="Delete account" description="Permanently remove your account and all data.">
                <div title="Contact support to delete your account">
                  <button
                    disabled
                    className="inline-flex items-center gap-1.5 h-8 px-3 border border-line text-ink-4 text-[13px] font-medium rounded-md cursor-not-allowed"
                  >
                    <Ban className="size-3.5" />
                    Delete account
                  </button>
                </div>
              </FieldRow>
            </div>
          </section>

        </div>
      </div>
    </div>
  );
}
