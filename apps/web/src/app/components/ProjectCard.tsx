import { Folder } from 'lucide-react';
import { ago } from './shell/kit';

interface ProjectCardProps {
  name: string;
  fileCount: number;
  description?: string;
  fileTypes?: string[];
  createdAt?: string;
}

const FILE_TAG_LABEL: Record<string, string> = {
  step: 'STP',
  stp: 'STP',
  pdf: 'PDF',
  dwg: 'DWG',
  dxf: 'DXF',
  iges: 'IGS',
  igs: 'IGS',
};

function FileTypeTag({ ext }: { ext: string }) {
  const label = FILE_TAG_LABEL[ext.toLowerCase()];
  if (!label) return null;
  return (
    <span className="inline-flex items-center h-4 px-1 rounded-sm border border-line bg-fill font-mono text-[9.5px] font-medium tracking-wider text-ink-3">
      {label}
    </span>
  );
}

export function ProjectCard({ name, fileCount, description, fileTypes, createdAt }: ProjectCardProps) {
  const uniqueTypes = [...new Set((fileTypes ?? []).map(t => t.toLowerCase()))].slice(0, 4);

  return (
    <div className="bg-surface border border-line rounded-lg shadow-xs p-4 hover:border-line-strong transition-colors cursor-pointer">
      <div className="flex items-start gap-3">
        <div className="size-7 rounded-md bg-fill border border-line flex items-center justify-center shrink-0">
          <Folder className="size-3.5 text-ink-3" strokeWidth={1.75} />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-[13px] font-semibold text-ink leading-tight truncate">{name}</h3>
          <p className="text-[12px] text-ink-3 leading-relaxed line-clamp-1 mt-0.5">
            {description || <span className="text-ink-4">No description</span>}
          </p>
        </div>
      </div>

      <div className="flex items-center justify-between mt-4 pt-3 border-t border-line">
        <span className="text-[12px] text-ink-2 num">
          {fileCount} {fileCount === 1 ? 'file' : 'files'}
          {createdAt && <span className="text-ink-4"> · {ago(createdAt)}</span>}
        </span>
        {uniqueTypes.length > 0 && (
          <div className="flex items-center gap-1">
            {uniqueTypes.map(t => <FileTypeTag key={t} ext={t} />)}
          </div>
        )}
      </div>
    </div>
  );
}
