import { Zap } from 'lucide-react';
import type { GalvanicReport } from '../../api/types';
import { Panel, Pill } from './shell/kit';

const METHOD: Record<GalvanicReport['method'], string> = {
  placement_distance: 'parts placed near each other in the STEP assembly',
  assembly_structure: 'parts under the same parent subassembly',
  same_bom: 'flat BOM, every pair treated as touching',
};

export function GalvanicFlags({ report }: { report: GalvanicReport }) {
  return (
    <Panel
      className="break-inside-avoid"
      title={
        <span className="inline-flex items-center gap-1.5">
          <Zap className="size-3.5 text-warn" /> Material pairs that may corrode
        </span>
      }
      actions={<Pill tone={report.flags.length ? 'warn' : 'neutral'}><span className="num">{report.flags.length}</span></Pill>}
      bodyClassName="p-4 space-y-3"
    >
      <p className="text-[12px] text-ink-3">
        Galvanic check, {report.environment} environment (flag above <span className="num">{report.threshold_v.toFixed(2)} V</span>) · contact = {METHOD[report.method]}
      </p>
      {report.flags.length === 0 && <p className="text-[12.5px] text-ink-4">No dissimilar-metal pairs above the threshold.</p>}
      {report.flags.length > 0 && (
        <ul className="divide-y divide-line border border-line rounded-md">
          {report.flags.map((f, i) => (
            <li key={i} className="px-3 py-2.5 space-y-1">
              <div className="flex items-center gap-2 text-[13px] text-ink">
                <Pill tone={f.severity === 'high' ? 'negative' : 'warn'} dot>
                  <span className="capitalize">{f.severity}</span>
                </Pill>
                <span className="font-medium">{f.parts.join(' ↔ ')}</span>
                <span className="text-ink-2">— {f.title}</span>
              </div>
              <div className="text-[12px] text-ink-2">{f.detail}</div>
              <ul className="text-[12px] text-ink-3 list-disc ml-4">
                {f.mitigations.map((m) => <li key={m}>{m}</li>)}
              </ul>
            </li>
          ))}
        </ul>
      )}
      <p className="text-[11px] text-ink-4">{report.note}</p>
    </Panel>
  );
}
