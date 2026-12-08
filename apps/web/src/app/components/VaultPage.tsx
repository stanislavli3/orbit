import { useState } from 'react';
import { Search, Folder, X, Users, MoreHorizontal, Pencil, Trash2, Plus, FolderOpen } from 'lucide-react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useApiClient } from '../../api/client';
import type { Project } from '../../api/types';
import { Btn, Empty, PageHeader, ago } from './shell/kit';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '../components/ui/dialog';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '../components/ui/popover';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from '../components/ui/alert-dialog';

type Tab = 'all' | 'yours' | 'shared';

const ROW_GRID = 'grid grid-cols-12 gap-4 px-4 items-center';

const inputCls =
  'w-full h-9 px-3 bg-surface border border-line rounded-md text-[13px] text-ink placeholder:text-ink-4 outline-none hover:border-line-strong focus:border-brand focus:ring-2 focus:ring-brand/15 transition-colors';

function SkeletonRow() {
  return (
    <div className={`${ROW_GRID} h-12 border-b border-line last:border-0 animate-pulse`}>
      <div className="col-span-6 flex items-center gap-3">
        <div className="size-7 rounded-md bg-fill shrink-0" />
        <div className="flex-1">
          <div className="h-3 bg-fill rounded w-1/2 mb-1.5" />
          <div className="h-2.5 bg-fill rounded w-1/3" />
        </div>
      </div>
      <div className="col-span-2 flex justify-end"><div className="h-3 bg-fill rounded w-8" /></div>
      <div className="col-span-2"><div className="h-3 bg-fill rounded w-14" /></div>
      <div className="col-span-2" />
    </div>
  );
}

export function VaultPage() {
  const apiFetch = useApiClient();
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [projectName, setProjectName] = useState('');
  const [projectDesc, setProjectDesc] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [createError, setCreateError] = useState('');
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<Tab>('all');

  // Rename state
  const [renameProject, setRenameProject] = useState<Project | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renameError, setRenameError] = useState('');
  const [renaming, setRenaming] = useState(false);

  // Delete state
  const [deleteProject, setDeleteProject] = useState<Project | null>(null);
  const [deleting, setDeleting] = useState(false);

  const { data: projects, isLoading, isError } = useQuery<Project[]>({
    queryKey: ['projects'],
    queryFn: async () => {
      const res = await apiFetch('/api/projects/');
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
      return res.json();
    },
  });

  const handleRenameProject = async () => {
    if (!renameProject || !renameValue.trim()) return;
    setRenaming(true);
    setRenameError('');
    try {
      const res = await apiFetch(`/api/projects/${renameProject.id}/`, {
        method: 'PATCH',
        body: JSON.stringify({ name: renameValue.trim() }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.name?.[0] ?? `Error ${res.status}`);
      }
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
      setRenameProject(null);
    } catch (err) {
      setRenameError(err instanceof Error ? err.message : "Couldn't rename project");
    } finally {
      setRenaming(false);
    }
  };

  const handleDeleteProject = async () => {
    if (!deleteProject) return;
    setDeleting(true);
    try {
      const res = await apiFetch(`/api/projects/${deleteProject.id}/`, { method: 'DELETE' });
      if (!res.ok) throw new Error(`Error ${res.status}`);
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
      setDeleteProject(null);
    } finally {
      setDeleting(false);
    }
  };

  const handleCreateProject = async () => {
    if (!projectName.trim()) return;
    setSubmitting(true);
    setCreateError('');
    try {
      const res = await apiFetch('/api/projects/', {
        method: 'POST',
        body: JSON.stringify({ name: projectName.trim(), description: projectDesc.trim() }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.name?.[0] ?? `Error ${res.status}`);
      }
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
      setDialogOpen(false);
      setProjectName('');
      setProjectDesc('');
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : "Couldn't create project");
    } finally {
      setSubmitting(false);
    }
  };

  const totalFiles = projects?.reduce((sum, p) => sum + p.file_count, 0) ?? 0;

  return (
    <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden bg-canvas">
      <PageHeader
        title="Projects"
        subtitle="Drawings, CAD files and the parts Orbit reads from them, grouped by program."
        actions={
          <Btn variant="primary" onClick={() => setDialogOpen(true)}>
            <Plus className="size-3.5" strokeWidth={2} />
            New project
          </Btn>
        }
      >
        {/* Tabs */}
        <div className="px-8 flex items-center gap-5">
          {(['all', 'yours', 'shared'] as Tab[]).map((t) => {
            const labels: Record<Tab, string> = {
              all: 'All projects',
              yours: 'Your projects',
              shared: 'Shared with you',
            };
            const active = tab === t;
            return (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`h-10 -mb-px border-b-2 text-[13px] transition-colors ${
                  active
                    ? 'text-ink font-medium border-ink'
                    : 'text-ink-3 border-transparent hover:text-ink'
                }`}
              >
                {labels[t]}
              </button>
            );
          })}
        </div>
      </PageHeader>

      <div className="flex-1 overflow-auto">
        <div className="max-w-[1400px] mx-auto px-8 py-6">
          {/* Toolbar: counts + search */}
          <div className="flex items-center justify-between gap-4 mb-3">
            <div className="text-[12.5px] text-ink-3 num">
              {projects && projects.length > 0 ? (
                <>
                  <span className="font-medium text-ink">{projects.length}</span> {projects.length === 1 ? 'project' : 'projects'}
                  <span className="mx-2 text-ink-4">·</span>
                  <span className="font-medium text-ink">{totalFiles}</span> {totalFiles === 1 ? 'file' : 'files'} total
                </>
              ) : null}
            </div>

            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-ink-4 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search projects…"
                className="w-64 h-8 pl-8 pr-8 bg-surface border border-line rounded-md text-[13px] text-ink placeholder:text-ink-4 outline-none hover:border-line-strong focus:border-brand focus:ring-2 focus:ring-brand/15 transition-colors"
              />
              {search && (
                <button
                  onClick={() => setSearch('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-ink-4 hover:text-ink-2 transition-colors"
                  title="Clear search"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="bg-surface border border-line rounded-lg shadow-xs overflow-hidden">
            {/* Header row */}
            <div className={`${ROW_GRID} h-8 bg-canvas border-b border-line`}>
              <div className="col-span-6"><span className="eyebrow">Project</span></div>
              <div className="col-span-2 text-right"><span className="eyebrow">Files</span></div>
              <div className="col-span-2"><span className="eyebrow">Created</span></div>
              <div className="col-span-2" />
            </div>

            {isLoading && Array.from({ length: 6 }).map((_, i) => <SkeletonRow key={i} />)}

            {isError && (
              <Empty
                icon={<Folder className="size-4 text-negative" strokeWidth={1.75} />}
                title="Couldn't load projects"
                body="Orbit couldn't reach the server. Refresh the page or try again in a minute."
              />
            )}

            {projects && (() => {
              if (tab === 'shared') {
                return (
                  <Empty
                    icon={<Users className="size-4" strokeWidth={1.75} />}
                    title="No shared projects yet"
                    body="Projects your teammates share with you show up here."
                  />
                );
              }

              const q = search.trim().toLowerCase();
              const filtered = q
                ? projects.filter(p =>
                    p.name.toLowerCase().includes(q) ||
                    (p.description ?? '').toLowerCase().includes(q)
                  )
                : projects;

              if (projects.length === 0) {
                return (
                  <Empty
                    icon={<FolderOpen className="size-4" strokeWidth={1.75} />}
                    title="No projects yet"
                    body="Create a project and drop in a STEP file or PDF drawing. Orbit turns it into a costed parts list."
                    action={
                      <Btn variant="primary" onClick={() => setDialogOpen(true)}>
                        <Plus className="size-3.5" strokeWidth={2} />
                        Create project
                      </Btn>
                    }
                  />
                );
              }

              if (filtered.length === 0) {
                return (
                  <Empty
                    icon={<Search className="size-4" strokeWidth={1.75} />}
                    title={`No results for "${search}"`}
                    action={<Btn size="sm" onClick={() => setSearch('')}>Clear search</Btn>}
                  />
                );
              }

              return filtered.map((project) => (
                <div
                  key={project.id}
                  className={`${ROW_GRID} relative h-12 border-b border-line last:border-0 hover:bg-canvas transition-colors group/row`}
                >
                  {/* Whole-row link */}
                  <Link
                    to={`/project/${project.id}`}
                    className="absolute inset-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand/30"
                    aria-label={`Open ${project.name}`}
                  />
                  <div className="col-span-6 flex items-center gap-3 min-w-0 pointer-events-none">
                    <div className="size-7 rounded-md bg-fill border border-line flex items-center justify-center shrink-0">
                      <Folder className="size-3.5 text-ink-3" strokeWidth={1.75} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium text-ink truncate group-hover/row:text-brand transition-colors">{project.name}</p>
                      {project.description ? (
                        <p className="text-[12px] text-ink-3 truncate">{project.description}</p>
                      ) : (
                        <p className="text-[12px] text-ink-4">No description</p>
                      )}
                    </div>
                  </div>
                  <div className="col-span-2 text-right pointer-events-none">
                    <span className="text-[12.5px] text-ink num">{project.file_count}</span>
                  </div>
                  <div className="col-span-2 pointer-events-none">
                    <span className="text-[12.5px] text-ink-3 num" title={new Date(project.created_at).toLocaleString()}>
                      {ago(project.created_at)}
                    </span>
                  </div>
                  <div className="col-span-2 flex justify-end relative z-10">
                    <Popover>
                      <PopoverTrigger asChild>
                        <button
                          className="size-7 flex items-center justify-center rounded-md text-ink-3 hover:text-ink hover:bg-fill-2 opacity-0 group-hover/row:opacity-100 data-[state=open]:opacity-100 focus-visible:opacity-100 transition-all"
                          title="Project actions"
                        >
                          <MoreHorizontal className="size-4" />
                        </button>
                      </PopoverTrigger>
                      <PopoverContent align="end" sideOffset={4} className="w-40 p-1">
                        <button
                          className="w-full flex items-center gap-2 h-8 px-2 text-[13px] text-ink rounded-md hover:bg-fill transition-colors"
                          onClick={() => {
                            setRenameProject(project);
                            setRenameValue(project.name);
                            setRenameError('');
                          }}
                        >
                          <Pencil className="size-3.5 text-ink-3" />
                          Rename
                        </button>
                        <button
                          className="w-full flex items-center gap-2 h-8 px-2 text-[13px] text-negative rounded-md hover:bg-negative-soft transition-colors"
                          onClick={() => setDeleteProject(project)}
                        >
                          <Trash2 className="size-3.5" />
                          Delete
                        </button>
                      </PopoverContent>
                    </Popover>
                  </div>
                </div>
              ));
            })()}
          </div>
        </div>
      </div>

      {/* Rename Dialog */}
      <Dialog
        open={!!renameProject}
        onOpenChange={(open) => { if (!open) setRenameProject(null); }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Rename project</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            {renameError && (
              <p className="text-[13px] text-negative bg-negative-soft border border-negative-line rounded-md px-3 py-2">
                {renameError}
              </p>
            )}
            <div className="space-y-1.5">
              <label className="block text-[12px] font-medium text-ink-2">Project name</label>
              <input
                type="text"
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleRenameProject()}
                autoFocus
                className={inputCls}
              />
            </div>
          </div>
          <DialogFooter>
            <Btn variant="ghost" onClick={() => setRenameProject(null)}>Cancel</Btn>
            <Btn variant="primary" onClick={handleRenameProject} disabled={!renameValue.trim() || renaming}>
              {renaming ? 'Saving…' : 'Save'}
            </Btn>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirm Dialog */}
      <AlertDialog
        open={!!deleteProject}
        onOpenChange={(open) => { if (!open) setDeleteProject(null); }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete project?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete <strong>{deleteProject?.name}</strong> and all its files. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteProject}
              disabled={deleting}
              className="bg-negative text-white hover:bg-negative/90 focus:ring-negative"
            >
              {deleting ? 'Deleting…' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Create Project Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Create project</DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {createError && (
              <p className="text-[13px] text-negative bg-negative-soft border border-negative-line rounded-md px-3 py-2">
                {createError}
              </p>
            )}
            <div className="space-y-1.5">
              <label className="block text-[12px] font-medium text-ink-2">Project name</label>
              <input
                type="text"
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleCreateProject()}
                placeholder="e.g. Gearbox assembly, Rev B"
                autoFocus
                className={inputCls}
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-[12px] font-medium text-ink-2">Description <span className="text-ink-4">(optional)</span></label>
              <textarea
                value={projectDesc}
                onChange={(e) => setProjectDesc(e.target.value)}
                placeholder="What is this project for?"
                rows={3}
                className={`${inputCls} h-auto py-2 resize-none`}
              />
            </div>
          </div>

          <DialogFooter>
            <Btn variant="ghost" onClick={() => setDialogOpen(false)}>Cancel</Btn>
            <Btn variant="primary" onClick={handleCreateProject} disabled={!projectName.trim() || submitting}>
              {submitting ? 'Creating…' : 'Create project'}
            </Btn>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
