import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Loader2, Mail, RefreshCw } from 'lucide-react';
import { useApiClient } from '../../api/client';
import type { RfqDraft, RfqStatus } from '../../api/types';
import { Btn, Panel, Pill, money, type Tone } from './shell/kit';

const STATUS_LABEL: Record<RfqStatus, string> = {
  draft: 'Draft',
  final: 'Final',
  sent: 'Sent — awaiting reply',
  send_failed: 'Send failed',
  needs_review: 'Needs review',
  quoted: 'Quoted',
  declined: 'Declined',
  info_requested: 'Info requested',
  escalated: 'Escalated',
};

const STATUS_TONE: Record<RfqStatus, Tone> = {
  draft: 'neutral',
  final: 'neutral',
  sent: 'brand',
  send_failed: 'negative',
  needs_review: 'warn',
  quoted: 'positive',
  declined: 'neutral',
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
        // A failed Gmail send still returns the record, so the error state shows on the card.
        if (data.rfq) onChange(data.rfq as RfqDraft);
        throw new Error(data.detail ?? 'Request failed.');
      }
      return data as RfqDraft;
    },
    onSuccess: onChange,
    onSettled: () => qc.invalidateQueries({ queryKey: ['rfqs'] }),
  });
}

/** SCRUM-33/34/35: send the RFQ from Gmail and follow the supplier thread. */
export function RfqLoopPanel({ rfq, onChange }: { rfq: RfqDraft; onChange: (rfq: RfqDraft) => void }) {
  const action = useRfqAction(onChange);
  const [kind, setKind] = useState('quote');
  const canSend = ['draft', 'final', 'send_failed'].includes(rfq.status);
  const threadOpen = ['sent', 'escalated', 'info_requested'].includes(rfq.status);
  const p = rfq.parsed_reply;

  return (
    <Panel
      eyebrow="Supplier email"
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
      {rfq.send_error && (
        <p className="text-[12.5px] text-negative bg-negative-soft border border-negative-line rounded-md px-3 py-2">
          Gmail send failed: {rfq.send_error}
        </p>
      )}
      {rfq.needs_attention && (
        <p className="text-[12.5px] text-warn bg-warn-soft border border-warn-line rounded-md px-3 py-2 flex gap-2">
          <AlertTriangle className="size-3.5 mt-0.5 shrink-0" /> {rfq.attention_reason}
        </p>
      )}
      {rfq.gmail_thread_id && (
        <p className="text-[12px] text-ink-3">
          Gmail thread <span className="font-mono text-[11.5px]">{rfq.gmail_thread_id}</span>
          {rfq.sent_at && <span className="num"> · sent {new Date(rfq.sent_at).toLocaleString()}</span>}
        </p>
      )}

      {rfq.reply_text && (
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
              <div className="flex gap-1.5"><dt className="text-ink-3">MOQ</dt><dd className="num text-ink">{p.moq ?? '?'}</dd></div>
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
        {canSend && (
          <Btn
            variant="primary"
            onClick={() => action.mutate({ path: `/api/bom/rfqs/${rfq.id}/send/` })}
            disabled={action.isPending || !rfq.supplier_email}
            title={rfq.supplier_email ? '' : 'Save a supplier email first'}
          >
            {rfq.status === 'send_failed' ? 'Retry send' : 'Approve & send from Gmail'}
          </Btn>
        )}
        {rfq.status === 'needs_review' && <ReviewButtons rfq={rfq} onChange={onChange} />}
        {rfq.demo_mode && threadOpen && (
          <span className="flex gap-2 items-center border border-dashed border-line rounded-md px-2 py-1">
            <span className="eyebrow">Demo</span>
            <select value={kind} onChange={(e) => setKind(e.target.value)} className={inputCls}>
              <option value="quote">Clear quote</option>
              <option value="unclear">Unclear quote (review)</option>
              <option value="decline">Decline</option>
              <option value="info">Info request</option>
            </select>
            <Btn
              size="sm"
              variant="ghost"
              onClick={() => action.mutate({ path: `/api/bom/rfqs/${rfq.id}/simulate-reply/`, body: { kind } })}
              disabled={action.isPending}
            >
              Simulate supplier reply
            </Btn>
          </span>
        )}
        {action.isPending && <Loader2 className="size-4 animate-spin text-ink-3" />}
      </div>
    </Panel>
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
      <input className={input} value={moq} onChange={(e) => setMoq(e.target.value)} placeholder="MOQ" />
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

/** Every RFQ for this BOM, so thread state survives a reload. */
export function RfqList({ bomId, onOpen }: { bomId: number; onOpen: (rfq: RfqDraft) => void }) {
  const apiFetch = useApiClient();
  const qc = useQueryClient();
  const { data = [] } = useQuery<RfqDraft[]>({
    queryKey: ['rfqs', 'bom', bomId],
    queryFn: async () => {
      const res = await apiFetch(`/api/bom/rfqs/?bom=${bomId}`);
      if (!res.ok) throw new Error('Could not load RFQs.');
      return res.json();
    },
  });
  const poll = useMutation({
    mutationFn: async () => {
      const res = await apiFetch('/api/bom/rfqs/poll/', { method: 'POST' });
      if (!res.ok) throw new Error('Could not check Gmail for replies.');
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['rfqs'] }),
  });
  if (!data.length) return null;
  return (
    <Panel
      title="RFQs for this BOM"
      actions={
        <Btn size="sm" onClick={() => poll.mutate()} disabled={poll.isPending}>
          <RefreshCw className={`size-3.5 ${poll.isPending ? 'animate-spin' : ''}`} /> Check for replies
        </Btn>
      }
    >
      {poll.error && <p className="px-4 pt-3 text-[12px] text-negative">{(poll.error as Error).message}</p>}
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
