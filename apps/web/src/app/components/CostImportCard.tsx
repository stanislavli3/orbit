import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Loader2 } from 'lucide-react';
import { useApiClient } from '../../api/client';
import type { CostImportBatch, CostImportReport } from '../../api/types';
import { Btn, Panel, Pill } from './shell/kit';

/** Import historical part costs (SCRUM-58): validate first, show rejected rows, then import. */
export function CostImportCard({
  endpoint = '/api/parts/imports/',
  queryKey = 'cost-imports',
  title = 'Import historical part costs',
  hint = 'CSV or Excel with part number, description, material, cost and model year or program.',
}: { endpoint?: string; queryKey?: string; title?: string; hint?: string } = {}) {
  const apiFetch = useApiClient();
  const qc = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<CostImportReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const { data: batches = [] } = useQuery<CostImportBatch[]>({
    queryKey: [queryKey],
    queryFn: async () => {
      const res = await apiFetch(endpoint);
      if (!res.ok) throw new Error('Failed to load imports');
      return res.json();
    },
  });

  async function send(selected: File, dryRun: boolean) {
    setBusy(true);
    setError('');
    const body = new FormData();
    body.append('file', selected);
    body.append('dry_run', String(dryRun));
    try {
      const res = await apiFetch(endpoint, { method: 'POST', body });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail ?? 'Import failed');
      setReport(data);
      if (!dryRun) qc.invalidateQueries({ queryKey: [queryKey] });
    } catch (e) {
      setError((e as Error).message);
      setReport(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel
      title={
        <span className="inline-flex items-center gap-2">
          <FileSpreadsheet className="w-3.5 h-3.5 text-ink-3" strokeWidth={1.75} />
          {title}
        </span>
      }
      actions={
        <>
          <input
            ref={inputRef}
            type="file"
            accept=".csv,.xlsx"
            className="hidden"
            onChange={(e) => {
              const selected = e.target.files?.[0];
              e.target.value = '';
              if (selected) {
                setFile(selected);
                send(selected, true);
              }
            }}
          />
          {busy && <Loader2 className="w-3.5 h-3.5 animate-spin text-ink-3" />}
          <Btn size="sm" onClick={() => inputRef.current?.click()} disabled={busy}>
            Choose file
          </Btn>
        </>
      }
    >
      <p className="px-4 pt-3 pb-3 text-[12.5px] text-ink-3 leading-relaxed">{hint}</p>

      {error && <p className="px-4 pb-3 text-[13px] text-negative">{error}</p>}

      {report && (
        <div className="px-4 pb-4 space-y-3">
          <p className="text-[13px] text-ink">
            <span className="font-medium">{report.filename}</span>:{' '}
            <span className="num">
              {report.dry_run
                ? `${report.valid_rows} of ${report.total_rows} rows are ready to import.`
                : `${report.imported_rows} rows imported.`}
              {report.rejected.length > 0 && ` ${report.rejected.length} rejected.`}
            </span>
          </p>

          {report.rejected.length > 0 && (
            <div className="border border-line rounded-md overflow-hidden">
              <table className="w-full text-[12.5px]">
                <thead className="bg-canvas">
                  <tr className="h-8">
                    <th className="eyebrow font-medium px-3 text-left w-14">Row</th>
                    <th className="eyebrow font-medium px-3 text-left w-36">Part number</th>
                    <th className="eyebrow font-medium px-3 text-left">Why it was rejected</th>
                  </tr>
                </thead>
                <tbody>
                  {report.rejected.map((r) => (
                    <tr key={r.row} className="border-t border-line align-top">
                      <td className="px-3 py-2 num text-ink-3">{r.row}</td>
                      <td className="px-3 py-2 text-ink">{r.values.part_number || '—'}</td>
                      <td className="px-3 py-2 text-warn">
                        <span className="inline-flex items-start gap-1.5">
                          <AlertTriangle className="w-3 h-3 mt-[3px] shrink-0" />
                          {r.errors.join('; ')}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {report.dry_run && file && report.valid_rows > 0 && (
            <Btn variant="primary" onClick={() => send(file, false)} disabled={busy}>
              <CheckCircle2 className="w-3.5 h-3.5" />
              Import {report.valid_rows} row{report.valid_rows !== 1 ? 's' : ''}
            </Btn>
          )}
        </div>
      )}

      {batches.length > 0 && (
        <div className="border-t border-line">
          <div className="px-4 pt-3 pb-1.5 eyebrow">Past imports</div>
          <ul className="pb-2">
            {batches.slice(0, 5).map((b) => (
              <li key={b.id} className="flex items-center gap-2 px-4 h-8 text-[12.5px] text-ink">
                <span className="truncate min-w-0">{b.filename}</span>
                {b.is_sample && <Pill tone="warn">Sample data</Pill>}
                <span className="flex-1" />
                <span className="num text-ink-3 whitespace-nowrap">
                  {b.imported_rows} imported
                  {b.rejected_rows > 0 && `, ${b.rejected_rows} rejected`}
                </span>
                <span className="num text-ink-4 whitespace-nowrap">{new Date(b.created_at).toLocaleDateString()}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}
