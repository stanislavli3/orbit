import { useState } from "react";
import { useClerk, useUser } from "@clerk/clerk-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import {
  Calculator,
  ChevronsUpDown,
  ClipboardList,
  Database,
  FileText,
  FolderOpen,
  History,
  Home,
  Inbox,
  Layers,
  Library,
  LogOut,
  MessageSquare,
  Plus,
  Search,
  Settings,
  Wrench,
} from "lucide-react";
import { useApiClient } from "../../api/client";
import type { Project } from "../../api/types";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";
import { CommandMenu, useCommandMenuHotkey } from "./shell/CommandMenu";
import { useLens, type Lens } from "../lib/lens";

type NavItem = { label: string; path: string; icon: typeof Home; match: (p: string) => boolean };

const KNOWLEDGE: NavItem[] = [
  { label: 'Ask Orbit', path: '/assistant', icon: MessageSquare, match: (p) => p.startsWith('/assistant') },
  { label: 'Library', path: '/library', icon: Library, match: (p) => p.startsWith('/library') },
  { label: 'Extraction runs', path: '/extraction-runs', icon: Wrench, match: (p) => p.startsWith('/extraction-runs') },
  { label: 'History', path: '/history', icon: History, match: (p) => p.startsWith('/history') },
];

const HOME: NavItem = { label: 'Home', path: '/', icon: Home, match: (p) => p === '/' };
const PROJECTS: NavItem = { label: 'Projects', path: '/vault', icon: FolderOpen, match: (p) => p === '/vault' || p.startsWith('/project/') };
const PART_MEMORY: NavItem = { label: 'Part memory', path: '/parts', icon: Database, match: (p) => p.startsWith('/parts') };

/**
 * The lens picks the toolset. Engineering defines what to buy and approves it;
 * Purchasing sources what engineering approved. Both share projects and knowledge.
 */
const NAV: Record<Lens, { title: string; items: NavItem[] }[]> = {
  engineering: [
    {
      title: 'Engineering',
      items: [
        HOME,
        PROJECTS,
        { label: 'Parts lists', path: '/boms', icon: ClipboardList, match: (p) => p === '/boms' || /^\/boms\/\d+$/.test(p) },
        { label: 'Should-cost', path: '/estimate', icon: Calculator, match: (p) => p.startsWith('/estimate') },
        PART_MEMORY,
      ],
    },
    { title: 'Knowledge', items: KNOWLEDGE },
  ],
  purchasing: [
    {
      title: 'Purchasing',
      items: [
        HOME,
        PROJECTS,
        {
          label: 'Purchasing inbox',
          path: '/purchasing',
          icon: Inbox,
          match: (p) => p === '/purchasing' || p.startsWith('/handoff') || p.endsWith('/quote-check'),
        },
        { label: 'RFQs', path: '/rfqs', icon: FileText, match: (p) => p.startsWith('/rfqs') },
        { label: 'Supplier research', path: '/bom', icon: Layers, match: (p) => p === '/bom' || p.startsWith('/bom/') },
        PART_MEMORY,
      ],
    },
    { title: 'Knowledge', items: KNOWLEDGE },
  ],
};

function OrbitMark() {
  return (
    <div className="size-6 rounded-[5px] bg-ink flex items-center justify-center shrink-0">
      <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden="true">
        <circle cx="8" cy="8" r="5.25" fill="none" stroke="white" strokeWidth="1.6" />
        <circle cx="12.4" cy="4.2" r="1.9" fill="var(--brand)" stroke="var(--ink)" strokeWidth="0.8" />
      </svg>
    </div>
  );
}

function LensSwitch() {
  const { lens, setLens } = useLens();
  const opt = (value: Lens, label: string, dot: string) => (
    <button
      type="button"
      onClick={() => setLens(value)}
      aria-pressed={lens === value}
      className={`flex-1 h-7 rounded-[5px] text-[12px] font-medium flex items-center justify-center gap-1.5 transition-colors ${
        lens === value ? "bg-surface text-ink shadow-xs ring-1 ring-line" : "text-ink-3 hover:text-ink"
      }`}
    >
      <span className="size-1.5 rounded-full" style={{ background: dot }} />
      {label}
    </button>
  );
  return (
    <div className="px-3">
      <div className="eyebrow mb-1.5 px-0.5">Lens</div>
      <div className="flex p-0.5 gap-0.5 rounded-md bg-fill">
        {opt("engineering", "Engineering", "var(--eng)")}
        {opt("purchasing", "Purchasing", "var(--buy)")}
      </div>
    </div>
  );
}

export function AppSidebar() {
  const { lens } = useLens();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const apiFetch = useApiClient();
  const queryClient = useQueryClient();
  const { user } = useUser();
  const { signOut } = useClerk();

  const [cmdOpen, setCmdOpen] = useState(false);
  useCommandMenuHotkey(setCmdOpen);
  const [menuOpen, setMenuOpen] = useState(false);

  // "?new=1" (from the command menu or empty states) opens the create dialog.
  // The URL param is derived into `dialogOpen` and cleared when the dialog closes.
  const openedFromUrl = searchParams.get("new") === "1";
  const [openedManually, setOpenedManually] = useState(false);
  const dialogOpen = openedManually || openedFromUrl;
  const setDialogOpen = (open: boolean) => {
    setOpenedManually(open);
    if (!open && openedFromUrl) {
      const next = new URLSearchParams(searchParams);
      next.delete("new");
      setSearchParams(next, { replace: true });
    }
  };
  const [projectName, setProjectName] = useState("");
  const [projectDesc, setProjectDesc] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [createError, setCreateError] = useState("");

  const { data: projects } = useQuery<Project[]>({
    queryKey: ["projects"],
    queryFn: async () => {
      const res = await apiFetch("/api/projects/");
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
      return res.json();
    },
  });

  const handleCreateProject = async () => {
    if (!projectName.trim()) return;
    setSubmitting(true);
    setCreateError("");
    try {
      const res = await apiFetch("/api/projects/", {
        method: "POST",
        body: JSON.stringify({ name: projectName.trim(), description: projectDesc.trim() }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.name?.[0] ?? `Error ${res.status}`);
      }
      const created: Project = await res.json();
      await queryClient.invalidateQueries({ queryKey: ["projects"] });
      setDialogOpen(false);
      setProjectName("");
      setProjectDesc("");
      if (created?.id) navigate(`/project/${created.id}`);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : "Couldn't create project");
    } finally {
      setSubmitting(false);
    }
  };

  const path = location.pathname;
  const recent = (projects ?? [])
    .slice()
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .slice(0, 6);
  const displayName = user?.fullName || user?.primaryEmailAddress?.emailAddress || "Account";
  const initials = (user?.firstName?.[0] ?? "") + (user?.lastName?.[0] ?? "") || displayName[0]?.toUpperCase();

  return (
    <aside className="w-[240px] shrink-0 h-full flex flex-col bg-canvas border-r border-line">
      {/* Workspace */}
      <div className="h-12 px-3 flex items-center gap-2 border-b border-line">
        <OrbitMark />
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold text-ink leading-none tracking-tight">Orbit</div>
          <div className="text-[11px] text-ink-4 leading-none mt-1 truncate">Engineering × Purchasing</div>
        </div>
      </div>

      {/* Search / command */}
      <div className="px-3 pt-3">
        <button
          type="button"
          onClick={() => setCmdOpen(true)}
          className="w-full h-8 px-2.5 flex items-center gap-2 rounded-md bg-surface border border-line text-[12.5px] text-ink-4 hover:border-line-strong transition-colors shadow-xs"
        >
          <Search size={14} />
          <span>Search or jump to…</span>
          <kbd className="ml-auto font-mono text-[10px] text-ink-4 border border-line rounded px-1 leading-4">⌘K</kbd>
        </button>
      </div>

      <div className="pt-3">
        <LensSwitch />
      </div>

      <nav className="flex-1 overflow-y-auto px-2 pt-4 pb-3 space-y-4">
        {NAV[lens].map((group) => (
          <div key={group.title}>
            <div className="eyebrow px-2 mb-1">{group.title}</div>
            {group.items.map((item) => {
              const active = item.match(path);
              const Icon = item.icon;
              return (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => navigate(item.path)}
                  className={`w-full h-8 px-2 flex items-center gap-2.5 rounded-md text-[13px] transition-colors ${
                    active ? "bg-fill-2 text-ink font-medium" : "text-ink-2 hover:bg-fill hover:text-ink"
                  }`}
                >
                  <Icon size={15} className={active ? "text-ink" : "text-ink-4"} strokeWidth={active ? 2.1 : 1.8} />
                  {item.label}
                </button>
              );
            })}
          </div>
        ))}

        <div>
          <div className="flex items-center justify-between px-2 mb-1">
            <span className="eyebrow">Projects</span>
            <button
              type="button"
              onClick={() => setDialogOpen(true)}
              title="New project"
              className="size-5 rounded flex items-center justify-center text-ink-4 hover:text-ink hover:bg-fill-2"
            >
              <Plus size={13} />
            </button>
          </div>
          {recent.length === 0 ? (
            <button
              type="button"
              onClick={() => setDialogOpen(true)}
              className="w-full text-left px-2 py-1.5 text-[12.5px] text-ink-4 hover:text-ink"
            >
              Create your first project
            </button>
          ) : (
            recent.map((p) => {
              const active = path.startsWith(`/project/${p.id}`);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => navigate(`/project/${p.id}`)}
                  className={`w-full h-7 px-2 flex items-center gap-2.5 rounded-md text-[12.5px] transition-colors ${
                    active ? "bg-fill-2 text-ink" : "text-ink-3 hover:bg-fill hover:text-ink"
                  }`}
                >
                  <span className="size-[7px] rounded-[2px] bg-line-strong shrink-0" />
                  <span className="truncate">{p.name}</span>
                  <span className="ml-auto text-[11px] text-ink-4 num">{p.file_count}</span>
                </button>
              );
            })
          )}
        </div>
      </nav>

      {/* Account */}
      <div className="relative border-t border-line p-2">
        {menuOpen && (
          <>
            <div className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />
            <div className="absolute bottom-full left-2 right-2 mb-1 z-20 bg-surface border border-line rounded-lg shadow-md p-1">
              <button
                onClick={() => {
                  setMenuOpen(false);
                  navigate("/settings");
                }}
                className="w-full flex items-center gap-2 px-2 h-8 rounded-md text-[13px] text-ink-2 hover:bg-fill"
              >
                <Settings size={14} className="text-ink-4" /> Settings & integrations
              </button>
              <button
                onClick={async () => {
                  setMenuOpen(false);
                  await signOut();
                  navigate("/signin");
                }}
                className="w-full flex items-center gap-2 px-2 h-8 rounded-md text-[13px] text-ink-2 hover:bg-fill"
              >
                <LogOut size={14} className="text-ink-4" /> Sign out
              </button>
            </div>
          </>
        )}
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          className={`w-full h-10 px-2 flex items-center gap-2.5 rounded-md transition-colors ${
            menuOpen || path === "/settings" ? "bg-fill-2" : "hover:bg-fill"
          }`}
        >
          {user?.imageUrl ? (
            <img src={user.imageUrl} alt="" className="size-6 rounded-full" />
          ) : (
            <span className="size-6 rounded-full bg-ink text-white text-[10px] font-semibold flex items-center justify-center">
              {initials}
            </span>
          )}
          <span className="min-w-0 text-left">
            <span className="block text-[12.5px] text-ink font-medium truncate leading-tight">{displayName}</span>
          </span>
          <ChevronsUpDown size={13} className="ml-auto text-ink-4" />
        </button>
      </div>

      <CommandMenu open={cmdOpen} onOpenChange={setCmdOpen} />

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) {
            setProjectName("");
            setProjectDesc("");
            setCreateError("");
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-[15px]">New project</DialogTitle>
            <p className="text-[12.5px] text-ink-3">
              One project per product or assembly. Drop drawings in next; engineering and purchasing both work from it.
            </p>
          </DialogHeader>
          <div className="space-y-3 py-1">
            {createError && (
              <p className="text-[12.5px] text-negative bg-negative-soft border border-negative-line rounded-md px-3 py-2">
                {createError}
              </p>
            )}
            <div className="space-y-1">
              <label className="text-ink-2 text-[12px]">Name</label>
              <input
                type="text"
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleCreateProject()}
                placeholder="e.g. Gearbox assembly, Rev B"
                autoFocus
                className="w-full h-9 px-3 bg-surface border border-line rounded-md text-[13px] text-ink placeholder:text-ink-4 focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15"
              />
            </div>
            <div className="space-y-1">
              <label className="text-ink-2 text-[12px]">
                Description <span className="text-ink-4 font-normal">(optional)</span>
              </label>
              <textarea
                value={projectDesc}
                onChange={(e) => setProjectDesc(e.target.value)}
                placeholder="Volumes, target launch, anything purchasing should know"
                rows={3}
                className="w-full px-3 py-2 bg-surface border border-line rounded-md text-[13px] text-ink placeholder:text-ink-4 focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15 resize-none"
              />
            </div>
          </div>
          <DialogFooter>
            <button onClick={() => setDialogOpen(false)} className="h-8 px-3 text-[13px] text-ink-3 hover:text-ink">
              Cancel
            </button>
            <button
              onClick={handleCreateProject}
              disabled={!projectName.trim() || submitting}
              className="h-8 px-3.5 bg-ink text-white text-[13px] font-medium rounded-md hover:bg-ink-hover disabled:opacity-40"
            >
              {submitting ? "Creating…" : "Create project"}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </aside>
  );
}
