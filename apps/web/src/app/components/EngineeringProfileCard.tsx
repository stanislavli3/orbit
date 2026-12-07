import { Download, AlertTriangle } from 'lucide-react';
import type { EngineeringProfile } from '../../api/types';
import { Btn, Pill } from './shell/kit';

interface Props {
  profile: EngineeringProfile;
  fileName: string;
  onDownload: () => void;
}

function ConfidencePip({ value }: { value: number }) {
  const tone = value >= 0.85 ? 'text-positive' : value >= 0.6 ? 'text-warn' : 'text-negative';
  return (
    <span className={`flex items-center gap-1.5 num text-[12px] font-medium ${tone}`}>
      <span className="size-1.5 rounded-full bg-current shrink-0" />
      {value.toFixed(2)}
    </span>
  );
}

interface FieldRowProps {
  label: string;
  value: React.ReactNode;
  confidence?: number | null;
}

function FieldRow({ label, value, confidence }: FieldRowProps) {
  return (
    <div className="flex items-center justify-between gap-3 h-9 border-b border-line last:border-0">
      <span className="eyebrow w-24 shrink-0">{label}</span>
      <span className="flex-1 min-w-0 truncate text-[13px] text-ink">{value ?? '—'}</span>
      {confidence != null && <ConfidencePip value={confidence} />}
    </div>
  );
}

export function EngineeringProfileCard({ profile, fileName, onDownload }: Props) {
  const hasProvenance =
    profile.provenance.sources.length > 0 || profile.provenance.warnings.length > 0;

  return (
    <section className="rounded-lg border border-line bg-surface shadow-xs overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 px-4 h-12 border-b border-line">
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-ink leading-tight truncate">
            {profile.part_number ?? fileName.replace(/\.[^.]+$/, '')}
          </p>
          {profile.part_number && (
            <p className="text-[12px] text-ink-3 truncate">{fileName}</p>
          )}
        </div>
        <Pill tone="positive" dot>Extracted</Pill>
      </div>

      {/* Fields */}
      <div className="px-4">
        <FieldRow label="Name" value={profile.name} />
        <FieldRow
          label="Material"
          value={profile.material?.value}
          confidence={profile.material?.confidence ?? null}
        />
        <FieldRow label="Category" value={profile.category} />
        <FieldRow label="Dimensions" value={profile.dimensions} />
        <FieldRow label="Revision" value={profile.revision} />
        <FieldRow
          label="Volume"
          value={profile.volume?.value}
          confidence={profile.volume?.confidence ?? null}
        />
      </div>

      {/* Provenance */}
      {hasProvenance && (
        <div className="px-4 py-3 border-t border-line bg-canvas">
          <p className="eyebrow mb-2">Provenance</p>
          {profile.provenance.sources.length > 0 && (
            <p className="text-[12px] text-ink-3 mb-1.5">
              <span className="font-medium text-ink-2">Sources: </span>
              {profile.provenance.sources.join(', ')}
            </p>
          )}
          {profile.provenance.warnings.map((w, i) => (
            <div key={i} className="flex items-start gap-1.5 text-[12px] text-warn mt-1">
              <AlertTriangle className="size-3.5 shrink-0 mt-0.5" strokeWidth={2} />
              {w}
            </div>
          ))}
        </div>
      )}

      {/* Footer */}
      <div className="flex justify-end px-4 py-2.5 border-t border-line">
        <Btn size="sm" onClick={onDownload}>
          <Download className="size-3.5" strokeWidth={1.75} />
          Download JSON
        </Btn>
      </div>
    </section>
  );
}
