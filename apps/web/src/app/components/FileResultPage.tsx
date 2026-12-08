import { Link, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  Loader2,
  AlertCircle,
  FileText,
  Ruler,
  Layers,
  Palette,
  Sparkles,
} from 'lucide-react';
import { useApiClient } from '../../api/client';
import type { Bom, ExtractionResult, UploadedFile } from '../../api/types';
import { PartPreview3D } from './PartPreview3D';
import { PageHeader, Panel, Pill, type Tone } from './shell/kit';

function statusTone(status: UploadedFile['status'] | undefined): Tone {
  if (status === 'processed') return 'positive';
  if (status === 'processing') return 'brand';
  if (status === 'failed') return 'negative';
  return 'neutral';
}

function StatRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 h-8 border-b border-line last:border-0">
      <span className="eyebrow shrink-0">{label}</span>
      <span className="text-[12.5px] num text-right text-ink truncate min-w-0">{value}</span>
    </div>
  );
}

function SectionCard({
  icon: Icon,
  title,
  children,
}: {
  icon: React.ComponentType<React.SVGProps<SVGSVGElement>>;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <Panel
      title={
        <span className="inline-flex items-center gap-2">
          <Icon className="size-3.5 text-ink-3" strokeWidth={1.75} />
          {title}
        </span>
      }
      bodyClassName="px-4 py-1.5"
    >
      {children}
    </Panel>
  );
}

export function FileResultPage() {
  const { id, fileId } = useParams<{ id: string; fileId: string }>();
  const apiFetch = useApiClient();

  const { data: result, isLoading, error } = useQuery<ExtractionResult>({
    queryKey: ['extraction-result', fileId],
    queryFn: async () => {
      const res = await apiFetch(`/api/files/${fileId}/result/`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    enabled: !!fileId,
    retry: false,
  });

  const { data: files } = useQuery<UploadedFile[]>({
    queryKey: ['files', id],
    queryFn: async () => {
      const res = await apiFetch(`/api/files/project/${id}/`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    enabled: !!id,
  });

  const file = files?.find((f) => String(f.id) === fileId) ?? null;

  // Latest structured BOM for this file (SCRUM-22), newest first.
  const { data: boms } = useQuery<Bom[]>({
    queryKey: ['boms', 'file', fileId],
    queryFn: async () => {
      const res = await apiFetch(`/api/bom/structured/?file_id=${fileId}`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    enabled: !!fileId,
  });
  const latestBom = boms?.[0];

  const bbox = result?.spatial?.bounding_box_estimate;
  const geom = result?.geometry;
  const prods = result?.products;

  return (
    <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden bg-canvas">
      <PageHeader
        eyebrow={
          <Link to={`/project/${id}`} className="inline-flex items-center gap-1 hover:text-ink transition-colors">
            <ArrowLeft className="size-3" strokeWidth={2} />
            Project · Drawing
          </Link>
        }
        title={file?.original_name ?? `File #${fileId}`}
        subtitle={
          file?.file_type ? (
            <span className="inline-flex items-center gap-2">
              <span className="font-mono text-[11.5px] text-ink-3">{file.file_type.toUpperCase()}</span>
              <Pill tone={statusTone(file.status)} dot>{file.status}</Pill>
            </span>
          ) : undefined
        }
        actions={
          latestBom && (
            <Link
              to={`/boms/${latestBom.id}`}
              className="inline-flex items-center gap-2 h-8 px-3 rounded-md bg-surface text-ink text-[13px] font-medium border border-line hover:border-line-strong hover:bg-canvas shadow-xs transition-colors"
            >
              Review BOM · {latestBom.reference}
              {latestBom.review_count > 0 && <Pill tone="warn">{latestBom.review_count} flagged</Pill>}
            </Link>
          )
        }
      />

      {/* Body */}
      <div className="flex-1 overflow-auto">
        <div className="max-w-[1400px] mx-auto px-8 py-6">
          {isLoading && (
            <div className="flex items-center justify-center py-24 gap-2 text-ink-3">
              <Loader2 className="size-4 animate-spin" />
              <span className="text-[13px]">Loading extraction result…</span>
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-negative-line bg-negative-soft p-4 flex items-start gap-3">
              <AlertCircle className="size-4 shrink-0 mt-0.5 text-negative" />
              <div>
                <p className="text-[13px] font-medium text-ink">Extraction result not available</p>
                <p className="text-[12px] text-ink-3 mt-0.5">
                  This file hasn't been processed yet, or the result was lost.
                </p>
              </div>
            </div>
          )}

          {result && (
            <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
              {/* 3D preview — spans 3 cols on large screens */}
              <div className="lg:col-span-3">
                <PartPreview3D result={result} className="h-[480px]" />
                {result.file_description && (
                  <p className="mt-3 text-[12.5px] text-ink-3 leading-relaxed">{result.file_description}</p>
                )}
              </div>

              {/* Metadata side panel */}
              <div className="lg:col-span-2 space-y-4">
                {/* Provenance */}
                <SectionCard icon={FileText} title="Provenance">
                  {result.source_file && <StatRow label="Source file" value={result.source_file} />}
                  {result.schema && <StatRow label="Schema" value={result.schema} />}
                  {result.authoring_system && <StatRow label="Authoring" value={result.authoring_system} />}
                  {result.units?.length_unit && <StatRow label="Units" value={result.units.length_unit} />}
                  <StatRow
                    label="Confidence"
                    value={
                      <span
                        className={
                          result.confidence >= 0.85 ? 'text-positive'
                          : result.confidence >= 0.6 ? 'text-warn'
                          : 'text-negative'
                        }
                      >
                        {result.confidence.toFixed(2)}
                      </span>
                    }
                  />
                </SectionCard>

                {/* Dimensions */}
                {bbox && (
                  <SectionCard icon={Ruler} title="Dimensions">
                    <StatRow label="Bounding X" value={`${bbox.x.toFixed(2)} ${result.units?.length_unit ?? ''}`} />
                    <StatRow label="Bounding Y" value={`${bbox.y.toFixed(2)} ${result.units?.length_unit ?? ''}`} />
                    <StatRow label="Bounding Z" value={`${bbox.z.toFixed(2)} ${result.units?.length_unit ?? ''}`} />
                    {result.spatial?.coordinate_point_count != null && (
                      <StatRow label="Coord points" value={result.spatial.coordinate_point_count.toLocaleString()} />
                    )}
                  </SectionCard>
                )}

                {/* Geometry */}
                {geom && (
                  <SectionCard icon={Layers} title="Geometry">
                    {geom.solid_bodies != null && <StatRow label="Solid bodies" value={geom.solid_bodies} />}
                    {geom.faces != null && <StatRow label="Faces" value={geom.faces} />}
                    {geom.edges != null && <StatRow label="Edges" value={geom.edges} />}
                    {geom.vertices != null && <StatRow label="Vertices" value={geom.vertices} />}
                    {geom.circles != null && geom.circles > 0 && <StatRow label="Circles" value={geom.circles} />}
                    {geom.lines != null && geom.lines > 0 && <StatRow label="Lines" value={geom.lines} />}
                  </SectionCard>
                )}

                {/* Products */}
                {prods?.product_names && prods.product_names.length > 0 && (
                  <SectionCard icon={Sparkles} title="Products">
                    <div className="flex flex-wrap gap-1.5 py-2">
                      {prods.product_names.map((name) => (
                        <Pill key={name}>{name}</Pill>
                      ))}
                    </div>
                  </SectionCard>
                )}

                {/* Appearance */}
                {result.appearance?.colours_rgb && result.appearance.colours_rgb.length > 0 && (
                  <SectionCard icon={Palette} title="Colours">
                    <div className="flex flex-wrap gap-2 py-2">
                      {result.appearance.colours_rgb.slice(0, 8).map((c, i) => (
                        <div
                          key={i}
                          className="size-6 rounded-md border border-line"
                          style={{
                            background: `rgb(${Math.round(c.r * 255)}, ${Math.round(c.g * 255)}, ${Math.round(c.b * 255)})`,
                          }}
                          title={`rgb(${c.r.toFixed(2)}, ${c.g.toFixed(2)}, ${c.b.toFixed(2)})`}
                        />
                      ))}
                    </div>
                  </SectionCard>
                )}

                {/* Warnings */}
                {result.warnings && result.warnings.length > 0 && (
                  <SectionCard icon={AlertCircle} title="Warnings">
                    <ul className="space-y-1 py-2">
                      {result.warnings.map((w, i) => (
                        <li key={i} className="flex items-start gap-2 text-[12px] text-ink-2">
                          <span className="mt-[7px] size-1 rounded-full bg-warn shrink-0" />
                          {w}
                        </li>
                      ))}
                    </ul>
                  </SectionCard>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
