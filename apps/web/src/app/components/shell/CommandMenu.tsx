import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Command as CommandPrimitive } from 'cmdk';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '../ui/dialog';
import {
  ArrowRight,
  Calculator,
  ClipboardList,
  FileText,
  FolderOpen,
  Inbox,
  Home,
  Layers,
  Library,
  MessageSquare,
  Search,
  Settings,
  Wrench,
  Plus,
  Users,
} from 'lucide-react';
import { useApiClient } from '../../../api/client';
import type { Bom, Project, BomResearchRun } from '../../../api/types';
import { useLens } from '../../lib/lens';
import { bomHref } from '../../lib/pipeline';

const PAGES = [
  { label: 'Home', path: '/', icon: Home, keywords: 'dashboard overview cost desk' },
  { label: 'Projects', path: '/vault', icon: FolderOpen, keywords: 'drawings files cad step' },
  { label: 'Parts lists', path: '/boms', icon: ClipboardList, keywords: 'bom bill of materials engineering review approve' },
  { label: 'Purchasing inbox', path: '/purchasing', icon: Inbox, keywords: 'buyer approved source sourcing' },
  { label: 'RFQs', path: '/rfqs', icon: FileText, keywords: 'request for quote supplier replies' },
  { label: 'Supplier research', path: '/bom', icon: Layers, keywords: 'bom runs agent suppliers prices excel' },
  { label: 'Should-cost', path: '/estimate', icon: Calculator, keywords: 'estimate price target quote check' },
  { label: 'Ask Orbit', path: '/assistant', icon: MessageSquare, keywords: 'assistant chat ai' },
  { label: 'Library', path: '/library', icon: Library, keywords: 'knowledge base documents specs' },
  { label: 'Extraction runs', path: '/extraction-runs', icon: Wrench, keywords: 'parse files' },
  { label: 'Search', path: '/search', icon: Search, keywords: 'find files boms cost history' },
  { label: 'Settings', path: '/settings', icon: Settings, keywords: 'integrations gmail drive account' },
];

export function useCommandMenuHotkey(setOpen: (fn: (v: boolean) => boolean) => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setOpen]);
}

function Item({
  onSelect,
  icon: Icon,
  label,
  hint,
  value,
}: {
  onSelect: () => void;
  icon: typeof Home;
  label: string;
  hint?: string;
  value: string;
}) {
  return (
    <CommandPrimitive.Item
      value={value}
      onSelect={onSelect}
      className="group flex items-center gap-2.5 px-2.5 h-9 rounded-md text-[13px] text-ink-2 cursor-pointer data-[selected=true]:bg-fill data-[selected=true]:text-ink"
    >
      <Icon size={15} className="text-ink-4 group-data-[selected=true]:text-ink-2 shrink-0" />
      <span className="truncate">{label}</span>
      {hint && <span className="ml-auto text-[11px] text-ink-4 font-mono truncate max-w-[40%]">{hint}</span>}
      <ArrowRight size={13} className="ml-1 text-ink-4 opacity-0 group-data-[selected=true]:opacity-100 shrink-0" />
    </CommandPrimitive.Item>
  );
}

export function CommandMenu({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const navigate = useNavigate();
  const apiFetch = useApiClient();
  const { lens, setLens } = useLens();
  const [query, setQuery] = useState('');

  const { data: projects } = useQuery<Project[]>({
    queryKey: ['projects'],
    queryFn: async () => {
      const res = await apiFetch('/api/projects/');
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    enabled: open,
  });
  const { data: runs } = useQuery<BomResearchRun[]>({
    queryKey: ['bom-runs', 'all'],
    queryFn: async () => {
      const res = await apiFetch('/api/bom/runs/');
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    enabled: open,
  });

  const { data: boms } = useQuery<Bom[]>({
    queryKey: ['structured-boms', 'all'],
    queryFn: async () => {
      const res = await apiFetch('/api/bom/structured/');
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    enabled: open,
  });

  const go = (path: string) => {
    onOpenChange(false);
    setQuery('');
    navigate(path);
  };
  const projectName = (id: number) => projects?.find((p) => p.id === id)?.name ?? `Project ${id}`;

  const group =
    '[&_[cmdk-group-heading]]:eyebrow [&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:pb-1.5';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="p-0 gap-0 overflow-hidden sm:max-w-[600px] top-[18%] translate-y-0 border-line shadow-lg [&>button]:hidden">
        <DialogTitle className="sr-only">Command menu</DialogTitle>
        <DialogDescription className="sr-only">Jump to a project, BOM run or page</DialogDescription>
        <CommandPrimitive loop className="flex flex-col">
          <div className="flex items-center gap-2.5 px-4 h-12 border-b border-line">
            <Search size={16} className="text-ink-4" />
            <CommandPrimitive.Input
              value={query}
              onValueChange={setQuery}
              placeholder="Search projects, parts lists, pages…"
              className="flex-1 bg-transparent outline-none text-[14px] text-ink placeholder:text-ink-4"
            />
            <kbd className="text-[10px] font-mono text-ink-4 border border-line rounded px-1.5 py-0.5">ESC</kbd>
          </div>
          <CommandPrimitive.List className="max-h-[420px] overflow-y-auto p-1.5">
            <CommandPrimitive.Empty className="py-10 text-center text-[13px] text-ink-3">
              Nothing matches “{query}”.
            </CommandPrimitive.Empty>

            <CommandPrimitive.Group heading="Actions" className={group}>
              <Item value="new project create upload drawing" icon={Plus} label="New project: drop in a drawing" onSelect={() => go('/vault?new=1')} />
              <Item value="import past quotes cost history" icon={Calculator} label="Import past quotes and part costs" onSelect={() => go('/estimate')} />
              <Item
                value={`switch lens ${lens === 'engineering' ? 'purchasing' : 'engineering'}`}
                icon={Users}
                label={`Switch to ${lens === 'engineering' ? 'Purchasing' : 'Engineering'} lens`}
                onSelect={() => {
                  setLens(lens === 'engineering' ? 'purchasing' : 'engineering');
                  onOpenChange(false);
                }}
              />
            </CommandPrimitive.Group>

            {projects && projects.length > 0 && (
              <CommandPrimitive.Group heading="Projects" className={group}>
                {projects.slice(0, 8).map((p) => (
                  <Item
                    key={p.id}
                    value={`project ${p.name} ${p.id}`}
                    icon={FolderOpen}
                    label={p.name}
                    hint={`${p.file_count} files`}
                    onSelect={() => go(`/project/${p.id}`)}
                  />
                ))}
              </CommandPrimitive.Group>
            )}

            {boms && boms.length > 0 && (
              <CommandPrimitive.Group heading="Parts lists" className={group}>
                {boms.slice(0, 6).map((b) => (
                  <Item
                    key={b.id}
                    value={`parts list bom ${b.reference} ${b.source_name} ${projectName(b.project)}`}
                    icon={ClipboardList}
                    label={`${b.reference} · ${b.source_name}`}
                    hint={projectName(b.project)}
                    onSelect={() => go(bomHref(b.id, lens))}
                  />
                ))}
              </CommandPrimitive.Group>
            )}

            {runs && runs.length > 0 && (
              <CommandPrimitive.Group heading="Supplier research" className={group}>
                {runs.slice(0, 6).map((r) => (
                  <Item
                    key={r.id}
                    value={`bom run ${r.id} ${projectName(r.project)}`}
                    icon={Layers}
                    label={`Research run ${r.id} · ${projectName(r.project)}`}
                    hint={r.status.replace(/_/g, ' ')}
                    onSelect={() => go(`/bom/${r.id}`)}
                  />
                ))}
              </CommandPrimitive.Group>
            )}

            <CommandPrimitive.Group heading="Go to" className={group}>
              {PAGES.map((p) => (
                <Item key={p.path} value={`${p.label} ${p.keywords}`} icon={p.icon} label={p.label} onSelect={() => go(p.path)} />
              ))}
            </CommandPrimitive.Group>
          </CommandPrimitive.List>
          <div className="flex items-center gap-4 px-4 h-9 border-t border-line bg-canvas text-[11px] text-ink-4">
            <span><kbd className="font-mono">↑↓</kbd> navigate</span>
            <span><kbd className="font-mono">↵</kbd> open</span>
            <span className="ml-auto">Orbit</span>
          </div>
        </CommandPrimitive>
      </DialogContent>
    </Dialog>
  );
}
