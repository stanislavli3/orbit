import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Loader2, Mail, Send, Undo2, XCircle } from 'lucide-react';
import { useApiClient } from '../../api/client';
import type { RfqDraft, RfqStatus } from '../../api/types';
import { Btn, Panel, Pill, money, type Tone } from './shell/kit';

const STATUS_LABEL: Record<RfqStatus, string> = {
  draft: 'Draft',
  final: 'Final',
  sent: 'Requested — awaiting reply',
  send_failed: 'Draft',
  needs_review: 'Needs review',
  quoted: 'Quoted',
  declined: 'Declined',
  info_requested: 'Info requested',
  escalated: 'No reply yet',
};

export const STATUS_TONE: Record<RfqStatus, Tone> = {
  draft: 'neutral',
  final: 'neutral',
  sent: 'brand',
  send_failed: 'neutral', // shown as a plain draft now that Orbit doesn't send
  needs_review: 'warn',
  quoted: 'positive',
  declined: 'negative',
  info_requested: 'warn',
  escalated: 'warn',
};

export function RfqStatusBadge({ status }: { status: RfqStatus }) {
  return (
    <Pill tone={STATUS_TONE[status]} dot>
      {STATUS_LABEL[status]}
    </Pill>
  );
}

const inputCls =
  'h-7 bg-surface border border-line rounded-md px-2 text-[12px] text-ink placeholder:text-ink-4 hover:border-line-strong focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15';

function useRfqAction(onChange: (rfq: RfqDraft) => void) {
  const apiFetch = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ path, body }: { path: string; body?: object }) => {
      const res = await apiFetch(path, { method: 'POST', body: body ? JSON.stringify(body) : undefined });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        // Some errors still return the record, so its state shows on the card.
        if (data.rfq) onChange(data.rfq as RfqDraft);
        throw new Error(data.detail ?? 'Request failed.');
      }
      return data as RfqDraft;
    },
    onSuccess: onChange,
    onSettled: () => qc.invalidateQueries({ queryKey: ['rfqs'] }),
  });
}

const NOT_SENT: RfqStatus[] = ['draft', 'final', 'send_failed'];
const OPEN: RfqStatus[] = ['sent', 'escalated', 'info_requested'];

/**
 * Where this request stands. The buyer sends the drafted email from their own mail
 * and records each step with one click; Orbit never emails the supplier.
 */
export function RfqLoopPanel({ rfq, onChange }: { rfq: RfqDraft; onChange: (rfq: RfqDraft) => void }) {
  const action = useRfqAction(onChange);
  const [logging, setLogging] = useState(false);
  const mark = (to: 'requested' | 'declined' | 'draft') =>
    action.mutate({ path: `/api/bom/rfqs/${rfq.id}/mark/`, body: { action: to } });
  const notSent = NOT_SENT.includes(rfq.status);
  const canLog = notSent || OPEN.includes(rfq.status);
  const canUndo = [...OPEN, 'declined', 'needs_review'].includes(rfq.status);
  const p = rfq.parsed_reply;

  return (
    <Panel
      eyebrow="Quote status"
      title={
        <span className="inline-flex items-center gap-1.5">
          <Mail className="size-3.5 text-ink-3" />
          {rfq.supplier_name || rfq.supplier_email || 'No supplier yet'}
        </span>
      }
      actions={
        <>
          {rfq.row_sourcing_status === 'sourced' && (
            <Pill tone="positive">
              <CheckCircle2 className="size-3" /> Line sourced
            </Pill>
          )}
          <RfqStatusBadge status={rfq.status} />
        </>
      }
      bodyClassName="p-4 space-y-3"
    >
      {rfq.needs_attention && (
        <p className="text-[12.5px] text-warn bg-warn-soft border border-warn-line rounded-md px-3 py-2 flex gap-2">
          <AlertTriangle className="size-3.5 mt-0.5 shrink-0" /> {rfq.attention_reason}
        </p>
      )}
      {rfq.sent_at && !notSent && (
        <p className="text-[12px] text-ink-3 num">Requested {new Date(rfq.sent_at).toLocaleString()}</p>
      )}
      {rfq.status === 'quoted' && (
        <dl className="flex flex-wrap gap-x-6 gap-y-1 text-[12px]">
          <div className="flex gap-1.5"><dt className="text-ink-3">Quoted price</dt><dd className="num font-medium text-ink">{p.unit_price != null ? money(p.unit_price, { cents: true }) : '?'}</dd></div>
          <div className="flex gap-1.5"><dt className="text-ink-3">Lead time</dt><dd className="num text-ink">{p.lead_time_days ?? '?'} days</dd></div>
          <div className="flex gap-1.5"><dt className="text-ink-3">Min quantity</dt><dd className="num text-ink">{p.moq ?? '?'}</dd></div>
        </dl>
      )}

      {rfq.reply_text && rfq.status !== 'quoted' && (
        <div className="space-y-1.5">
          <p className="text-[12px] text-ink-3">
            <span className="eyebrow mr-2">Supplier reply</span>
            read as <span className="font-medium text-ink">{p.intent}</span>
            {p.confidence != null && <span className="num"> (confidence {Math.round(p.confidence * 100)}%)</span>}
          </p>
          <pre className="whitespace-pre-wrap font-sans text-[12px] bg-canvas border border-line rounded-md px-3 py-2 text-ink-2">{rfq.reply_text}</pre>
          {p.intent === 'quote' && (
            <dl className="flex flex-wrap gap-x-6 gap-y-1 text-[12px]">
              <div className="flex gap-1.5"><dt className="text-ink-3">Price</dt><dd className="num font-medium text-ink">{p.unit_price != null ? money(p.unit_price) : '?'}</dd></div>
              <div className="flex gap-1.5"><dt className="text-ink-3">Lead time</dt><dd className="num text-ink">{p.lead_time_days ?? '?'} days</dd></div>
              <div className="flex gap-1.5"><dt className="text-ink-3">Min quantity</dt><dd className="num text-ink">{p.moq ?? '?'}</dd></div>
              {p.notes && <div className="text-ink-2">{p.notes}</div>}
            </dl>
          )}
        </div>
      )}

      {rfq.status === 'declined' && (
        <div className="text-[12px] text-ink-2">
          Research resumed without {rfq.excluded_suppliers.join(', ')}.{' '}
          {rfq.next_suppliers.length
            ? <>Next suppliers to try: {rfq.next_suppliers.map((s) => s.supplier).join(', ')}.</>
            : 'No other approved supplier has history for this part — add one in Part history.'}
        </div>
      )}

      {action.error && <p className="text-[12px] text-negative">{(action.error as Error).message}</p>}
      <div className="flex flex-wrap gap-2 items-center">
        {notSent && (
          <Btn size="sm" variant="primary" onClick={() => mark('requested')} disabled={action.isPending}>
            <Send className="size-3.5" /> Mark requested
          </Btn>
        )}
        {canLog && !logging && (
          <Btn size="sm" variant={notSent ? 'secondary' : 'primary'} onClick={() => setLogging(true)} disabled={action.isPending}>
            <CheckCircle2 className="size-3.5" /> Quote received
          </Btn>
        )}
        {canLog && (
          <Btn size="sm" onClick={() => mark('declined')} disabled={action.isPending}>
            <XCircle className="size-3.5" /> Supplier declined
          </Btn>
        )}
        {rfq.status === 'needs_review' && <ReviewButtons rfq={rfq} onChange={onChange} />}
        {canUndo && (
          <Btn size="sm" variant="ghost" onClick={() => mark('draft')} disabled={action.isPending}>
            <Undo2 className="size-3.5" /> Back to draft
          </Btn>
        )}
        {action.isPending && <Loader2 className="size-4 animate-spin text-ink-3" />}
      </div>
      {logging && canLog && (
        <LogQuote
          rfq={rfq}
          onDone={(r) => {
            setLogging(false);
            onChange(r);
          }}
          onCancel={() => setLogging(false)}
        />
      )}
    </Panel>
  );
}

/** The supplier's answer, typed in by the buyer: saved to part history and the line marked sourced. */
function LogQuote({ rfq, onDone, onCancel }: { rfq: RfqDraft; onDone: (rfq: RfqDraft) => void; onCancel: () => void }) {
  const action = useRfqAction(onDone);
  const [price, setPrice] = useState('');
  const [lead, setLead] = useState('');
  const [moq, setMoq] = useState('');
  const input = `${inputCls} w-28 num`;
  return (
    <div className="flex flex-wrap gap-2 items-center rounded-md border border-line bg-canvas px-3 py-2">
      <span className="eyebrow">Their quote</span>
      <input className={input} value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Unit price $" />
      <input className={input} value={lead} onChange={(e) => setLead(e.target.value)} placeholder="Lead days" />
      <input className={input} value={moq} onChange={(e) => setMoq(e.target.value)} placeholder="Min quantity" />
      <Btn
        size="sm"
        variant="primary"
        disabled={action.isPending || !price.trim()}
        onClick={() =>
          action.mutate({
            path: `/api/bom/rfqs/${rfq.id}/mark/`,
            body: { action: 'quoted', unit_price: price.trim(), lead_time_days: lead ? Number(lead) : null, moq: moq ? Number(moq) : null },
          })
        }
      >
        Save quote
      </Btn>
      <Btn size="sm" variant="ghost" onClick={onCancel}>
        Cancel
      </Btn>
      {action.error && <span className="text-[12px] text-negative">{(action.error as Error).message}</span>}
    </div>
  );
}

function ReviewButtons({ rfq, onChange }: { rfq: RfqDraft; onChange: (rfq: RfqDraft) => void }) {
  const action = useRfqAction(onChange);
  const [price, setPrice] = useState(rfq.parsed_reply.unit_price ?? '');
  const [lead, setLead] = useState(rfq.parsed_reply.lead_time_days?.toString() ?? '');
  const [moq, setMoq] = useState(rfq.parsed_reply.moq?.toString() ?? '');
  const path = `/api/bom/rfqs/${rfq.id}/review/`;
  const input = `${inputCls} w-24 num`;
  return (
    <span className="flex flex-wrap gap-2 items-center">
      <input className={input} value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Price" />
      <input className={input} value={lead} onChange={(e) => setLead(e.target.value)} placeholder="Lead days" />
      <input className={input} value={moq} onChange={(e) => setMoq(e.target.value)} placeholder="Min quantity" />
      <Btn
        size="sm"
        variant="primary"
        onClick={() => action.mutate({
          path,
          body: { action: 'accept', unit_price: price, lead_time_days: lead ? Number(lead) : null, moq: moq ? Number(moq) : null },
        })}
        disabled={action.isPending || !price}
      >
        Accept
      </Btn>
      <Btn
        size="sm"
        onClick={() => action.mutate({ path, body: { action: 'reject' } })}
        disabled={action.isPending}
      >
        Reject
      </Btn>
      {action.error && <span className="text-[12px] text-negative">{(action.error as Error).message}</span>}
    </span>
  );
}

/** Human-review queue: low-confidence parses wait here instead of auto-committing. */
export function RfqReviewQueue() {
  const apiFetch = useApiClient();
  const qc = useQueryClient();
  const { data = [] } = useQuery<RfqDraft[]>({
    queryKey: ['rfqs', 'needs_review'],
    queryFn: async () => {
      const res = await apiFetch('/api/bom/rfqs/?status=needs_review');
      if (!res.ok) throw new Error('Could not load the review queue.');
      return res.json();
    },
  });
  if (!data.length) return null;
  const refresh = () => void qc.invalidateQueries({ queryKey: ['rfqs'] });
  return (
    <section className="bg-surface border border-warn-line rounded-lg shadow-xs">
      <div className="flex items-center gap-2 px-4 h-11 border-b border-warn-line bg-warn-soft rounded-t-lg">
        <AlertTriangle className="size-3.5 text-warn" />
        <h2 className="text-[13px] font-semibold text-ink">Supplier replies to review</h2>
        <Pill tone="warn"><span className="num">{data.length}</span></Pill>
      </div>
      <div className="divide-y divide-line">
        {data.map((rfq) => (
          <div key={rfq.id} className="px-4 py-3 space-y-1.5">
            <p className="text-[13px] text-ink">
              <span className="font-medium">{rfq.supplier_name || rfq.supplier_email}</span>
              <span className="text-ink-3"> · {rfq.part_number} ({rfq.bom_reference})</span>
            </p>
            <p className="text-[12px] text-ink-2 whitespace-pre-wrap">{rfq.reply_text}</p>
            <ReviewButtons rfq={rfq} onChange={refresh} />
          </div>
        ))}
      </div>
    </section>
  );
}

/** Every RFQ for this BOM (or all of them), so thread state survives a reload. */
export function RfqList({ bomId, onOpen }: { bomId?: number; onOpen: (rfq: RfqDraft) => void }) {
  const apiFetch = useApiClient();
  const { data = [] } = useQuery<RfqDraft[]>({
    queryKey: ['rfqs', 'bom', bomId ?? 'all'],
    queryFn: async () => {
      const res = await apiFetch(bomId ? `/api/bom/rfqs/?bom=${bomId}` : '/api/bom/rfqs/');
      if (!res.ok) throw new Error('Could not load RFQs.');
      return res.json();
    },
  });
  if (!data.length) return null;
  return (
    <Panel
      title={bomId ? 'RFQs for this parts list' : 'All RFQs'}
    >
      <table className="w-full text-[12.5px]">
        <thead className="bg-canvas">
          <tr className="h-8 text-left">
            <th className="eyebrow font-medium px-4">RFQ</th>
            <th className="eyebrow font-medium px-3">Supplier</th>
            <th className="eyebrow font-medium px-3">Status</th>
            <th className="w-10" />
          </tr>
        </thead>
        <tbody>
          {data.map((rfq) => (
            <tr key={rfq.id} className="h-9 border-t border-line hover:bg-canvas">
              <td className="px-4">
                <button onClick={() => onOpen(rfq)} className="text-ink font-medium hover:text-brand">
                  <span className="num">RFQ #{rfq.id}</span> · {rfq.part_number || 'part'}
                </button>
                {!bomId && <span className="ml-2 text-[11.5px] text-ink-4">{rfq.bom_reference}</span>}
              </td>
              <td className="px-3 text-ink-2">{rfq.supplier_name || rfq.supplier_email || '—'}</td>
              <td className="px-3"><RfqStatusBadge status={rfq.status} /></td>
              <td className="px-3">
                {rfq.needs_attention && <AlertTriangle className="size-3.5 text-warn" aria-label="Needs attention" />}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}
