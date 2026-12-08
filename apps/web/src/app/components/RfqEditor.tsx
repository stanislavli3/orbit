import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, ExternalLink, Mail, Sparkles } from 'lucide-react';
import { useApiClient } from '../../api/client';
import type { RfqDraft } from '../../api/types';
import { RfqStatusBadge } from './RfqLoop';
import { Btn, Panel, money } from './shell/kit';

type RfqField =
  | 'supplier_name'
  | 'supplier_email'
  | 'part_context'
  | 'material'
  | 'blank_size'
  | 'tolerance'
  | 'quantity'
  | 'due_date'
  | 'notes';

const RFQ_FIELDS: { field: RfqField; label: string; type?: string }[] = [
  { field: 'supplier_name', label: 'Supplier' },
  { field: 'supplier_email', label: 'Supplier email', type: 'email' },
  { field: 'part_context', label: 'Part description' },
  { field: 'material', label: 'Material' },
  { field: 'blank_size', label: 'Blank / stock size' },
  { field: 'tolerance', label: 'Tolerance' },
  { field: 'quantity', label: 'Quantity', type: 'number' },
  { field: 'due_date', label: 'Quote due date', type: 'date' },
  { field: 'notes', label: 'Notes to supplier' },
];

const inputCls =
  'w-full h-8 bg-surface border border-line rounded-md px-2.5 text-[13px] text-ink placeholder:text-ink-4 hover:border-line-strong focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15';

/** What Orbit's supplier research found for this part. Shown to the buyer only; never sent. */
function ResearchHint({ research }: { research: NonNullable<RfqDraft['research']> }) {
  const url = /^https?:\/\//i.test(research.source_url) ? research.source_url : '';
  return (
    <div className="flex items-start gap-2 rounded-md border border-line bg-canvas px-3 py-2 text-[12px] text-ink-2">
      <Sparkles className="size-3.5 mt-0.5 text-brand shrink-0" />
      <p>
        Addressed to <span className="font-medium text-ink">{research.supplier_name}</span>, the best per-part price from supplier
        research: {money(research.per_part, { cents: true })}/part
        {research.parts_per_pack > 1 &&
          ` (${money(research.unit_price, { cents: true })} per pack of ${research.parts_per_pack})`}
        , min quantity <span className="num">{research.moq}</span>, <span className="num">{research.lead_time_days}</span> days.{' '}
        {url && (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 underline hover:text-brand"
          >
            Product page <ExternalLink className="size-3" />
          </a>
        )}
        <span className="block text-ink-4 mt-0.5">Only you see this target; it isn't included in the request.</span>
      </p>
    </div>
  );
}

const SENDABLE = ['draft', 'final', 'send_failed'];

/**
 * SCRUM-32: fill in the request; Orbit drafts the email and the buyer sends it
 * from their own mail. Blanks stay "assumption — confirm" in the export.
 */
export function RfqEditor({ rfq, onChange }: { rfq: RfqDraft; onChange: (rfq: RfqDraft) => void }) {
  const apiFetch = useApiClient();
  const qc = useQueryClient();
  const [form, setForm] = useState(() =>
    Object.fromEntries(RFQ_FIELDS.map(({ field }) => [field, rfq[field] == null ? '' : String(rfq[field])])),
  );

  const saveDraft = async () => {
    const body = Object.fromEntries(
      RFQ_FIELDS.map(({ field }) => {
        const value = form[field].trim();
        if (field === 'quantity' || field === 'due_date') return [field, value === '' ? null : value];
        return [field, value];
      }),
    );
    const res = await apiFetch(`/api/bom/rfqs/${rfq.id}/`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error('Could not save the RFQ draft.');
    return (await res.json()) as RfqDraft;
  };

  const save = useMutation({
    mutationFn: saveDraft,
    onSuccess: onChange,
    onSettled: () => qc.invalidateQueries({ queryKey: ['rfqs'] }),
  });

  // Orbit only drafts: save what's on screen, then hand the email to the buyer to send themselves.
  const [copied, setCopied] = useState(false);
  const handOff = useMutation({
    mutationFn: async (how: 'copy' | 'mail') => {
      const saved = await saveDraft();
      if (how === 'copy') {
        await navigator.clipboard.writeText(`Subject: ${saved.email_subject}\n\n${saved.email_body}`);
        setCopied(true);
      } else {
        const to = encodeURIComponent(saved.supplier_email);
        window.location.href = `mailto:${to}?subject=${encodeURIComponent(saved.email_subject)}&body=${encodeURIComponent(saved.email_body)}`;
      }
      return saved;
    },
    onSuccess: onChange,
    onSettled: () => qc.invalidateQueries({ queryKey: ['rfqs'] }),
  });

  const canSend = SENDABLE.includes(rfq.status);
  const busy = save.isPending || handOff.isPending;

  const openPrintable = async () => {
    const res = await apiFetch(`/api/bom/rfqs/${rfq.id}/export/`);
    const url = URL.createObjectURL(await res.blob());
    window.open(url, '_blank');
  };

  return (
    <Panel
      eyebrow="Request for quote"
      title={`${rfq.part_number || 'part'} (${rfq.bom_reference})`}
      actions={<RfqStatusBadge status={rfq.status} />}
      bodyClassName="p-4 space-y-4"
    >
      {rfq.research && <ResearchHint research={rfq.research} />}
      <div className="grid grid-cols-2 gap-x-4 gap-y-3">
        {RFQ_FIELDS.map(({ field, label, type }) => (
          <label key={field} className="flex flex-col gap-1.5">
            <span className="eyebrow">{label}</span>
            <input
              type={type ?? 'text'}
              value={form[field]}
              onChange={(e) => setForm({ ...form, [field]: e.target.value })}
              placeholder={field === 'supplier_email' ? 'Optional, e.g. sales@supplier.com' : 'Assumption — confirm'}
              className={`${inputCls} ${type === 'number' ? 'num' : ''}`}
            />
          </label>
        ))}
      </div>
      {rfq.assumptions.length > 0 && (
        <ul className="text-[12px] text-warn list-disc pl-5 space-y-0.5">
          {rfq.assumptions.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      )}
      {(save.error || handOff.error) && (
        <p className="text-[12px] text-negative">{((handOff.error || save.error) as Error).message}</p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Btn
          variant={canSend ? 'primary' : 'secondary'}
          onClick={() => handOff.mutate('copy')}
          disabled={busy}
          title="Save, then copy the subject and email text to paste into your own mail"
        >
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} {copied ? 'Email copied' : 'Copy email'}
        </Btn>
        <Btn
          onClick={() => handOff.mutate('mail')}
          disabled={busy}
          title="Save, then open this request as a new message in your email app"
        >
          <Mail className="size-3.5" /> Open in my email app
        </Btn>
        <Btn onClick={() => save.mutate()} disabled={busy}>
          Save draft
        </Btn>
        <Btn variant="ghost" onClick={openPrintable}>
          Open printable sheet
        </Btn>
        {canSend && (
          <span className="text-[12px] text-ink-3">
            Orbit drafts; you send it from your own email. Then click <span className="font-medium">Mark requested</span> below.
          </span>
        )}
      </div>
    </Panel>
  );
}
