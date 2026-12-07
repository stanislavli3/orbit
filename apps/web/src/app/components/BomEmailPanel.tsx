import { Fragment, useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Mail,
  Send,
  CheckCircle2,
  X,
  ChevronDown,
  ChevronRight,
  Trash2,
  Pencil,
  CheckCheck,
  Loader2,
  MessageSquareText,
} from 'lucide-react';
import { toast } from 'sonner';
import { useApiClient } from '../../api/client';
import type {
  BomQuestion,
  BomResearchRun,
  TeamRequest,
  TeamRequestApproveAllResponse,
  TeamRequestDraftResponse,
  TeamRequestPollResponse,
} from '../../api/types';
import { Btn, Pill, type Tone } from './shell/kit';

export interface BomEmailComposerTrigger {
  type: 'question' | 'request';
  nonce: number;
  question?: BomQuestion;
  requestId?: number;
}

interface Props {
  runId: number | null;
  runStatus?: BomResearchRun['status'];
  composerTrigger: BomEmailComposerTrigger | null;
  onComposerTriggerHandled: () => void;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function statusPresentation(request: TeamRequest): { label: string; detail: string; tone: Tone } {
  if (request.status === 'answered') {
    return { label: 'Answered', detail: request.answered_at ? `answered ${formatDateTime(request.answered_at)}` : 'reply parsed', tone: 'positive' };
  }
  if (request.is_overdue) {
    return { label: 'No reply', detail: request.sent_at ? `${hoursAgo(request.sent_at)}h ago` : 'overdue', tone: 'negative' };
  }
  if (request.status === 'sent' || request.status === 'follow_up') {
    return { label: 'Waiting', detail: request.sent_at ? `sent ${hoursAgo(request.sent_at)}h ago` : 'waiting', tone: 'warn' };
  }
  if (request.status === 'approved') {
    return { label: 'Approved', detail: 'ready to send', tone: 'brand' };
  }
  return { label: 'Draft', detail: 'not approved', tone: 'neutral' };
}

const FIELD_BASE =
  'w-full rounded-md border border-line bg-surface px-3 text-[13px] text-ink hover:border-line-strong focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15 disabled:bg-canvas disabled:text-ink-3 disabled:hover:border-line';
const FIELD = `${FIELD_BASE} h-9`;
const FIELD_LABEL = 'eyebrow mb-1.5 block';
const DANGER_BTN =
  'inline-flex items-center justify-center rounded-md border border-negative-line bg-surface font-medium text-negative hover:bg-negative-soft transition-colors disabled:opacity-40 disabled:pointer-events-none';

function hoursAgo(iso: string): number {
  const delta = Date.now() - new Date(iso).getTime();
  return Math.max(0, Math.round(delta / (1000 * 60 * 60)));
}

function ComposerModal({
  request,
  isOpen,
  onClose,
  allDrafts,
  onSelectRequest,
  onSave,
  onApprove,
  onApproveAll,
  onSend,
  onDiscard,
}: {
  request: TeamRequest | null;
  isOpen: boolean;
  onClose: () => void;
  allDrafts: TeamRequest[];
  onSelectRequest: (requestId: number) => void;
  onSave: (payload: Partial<TeamRequest>) => Promise<void>;
  onApprove: () => Promise<void>;
  onApproveAll: () => Promise<void>;
  onSend: () => Promise<void>;
  onDiscard: () => Promise<void>;
}) {
  const [draftState, setDraftState] = useState({
    recipient_name: request?.recipient_name ?? '',
    recipient_email: request?.recipient_email ?? '',
    email_subject: request?.email_subject ?? '',
    email_body: request?.email_body ?? '',
  });
  const [editing, setEditing] = useState(request?.status === 'draft');

  if (!isOpen || !request) return null;

  const canEdit = request.status === 'draft';
  const canApprove = request.status === 'draft';
  const canSend = request.status === 'approved';
  const sentState = request.status === 'sent' || request.status === 'follow_up' || request.status === 'answered';

  const status = statusPresentation(request);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/30 px-4">
      <div className="w-full max-w-6xl rounded-xl border border-line bg-surface shadow-lg overflow-hidden">
        <div className="flex items-center justify-between border-b border-line px-5 h-14">
          <div>
            <p className="text-[14px] font-semibold text-ink">Email draft composer</p>
            <p className="text-[12px] text-ink-3">Edit, approve, and send team-request drafts for this BOM run.</p>
          </div>
          <button onClick={onClose} className="inline-flex size-8 items-center justify-center rounded-md text-ink-3 hover:bg-fill hover:text-ink" aria-label="Close">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid min-h-[600px] lg:grid-cols-[272px_minmax(0,1fr)]">
          <aside className="border-r border-line bg-canvas">
            <div className="flex items-center justify-between gap-2 px-3 h-11 border-b border-line">
              <div className="flex items-baseline gap-2">
                <span className="eyebrow">Drafts</span>
                <span className="num text-[11.5px] text-ink-4">{allDrafts.length} total</span>
              </div>
              {allDrafts.some((item) => item.status === 'draft') && (
                <Btn size="sm" onClick={() => void onApproveAll()}>
                  <CheckCheck className="w-3.5 h-3.5" />
                  Approve all
                </Btn>
              )}
            </div>
            <div className="p-2 space-y-1">
              {allDrafts.map((item) => {
                const itemStatus = statusPresentation(item);
                const active = item.id === request.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectRequest(item.id)}
                    className={`w-full rounded-md border px-2.5 py-2 text-left transition-colors ${
                      active ? 'border-brand-line bg-surface ring-2 ring-brand/10' : 'border-transparent hover:bg-surface hover:border-line'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[12.5px] font-medium text-ink truncate">{item.recipient_name}</p>
                      <Pill tone={itemStatus.tone} dot>{itemStatus.label}</Pill>
                    </div>
                    <p className="text-[11.5px] text-ink-3 mt-0.5 line-clamp-2">{item.question}</p>
                  </button>
                );
              })}
            </div>
          </aside>

          <div className="p-5 space-y-4">
            <div className="flex items-start justify-between gap-4 flex-wrap">
              <div className="min-w-0">
                <p className="text-[15px] font-semibold text-ink">{request.recipient_name}</p>
                <p className="text-[12.5px] text-ink-3 mt-0.5">{request.question}</p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <Pill tone={status.tone} dot>{status.label}</Pill>
                {sentState && (
                  <span className="num text-[12px] text-ink-3">
                    Sent {formatDateTime(request.sent_at)}
                  </span>
                )}
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <label className="block">
                <span className={FIELD_LABEL}>Recipient name</span>
                <input
                  value={draftState.recipient_name}
                  disabled={!editing || !canEdit}
                  onChange={(event) => setDraftState((current) => ({ ...current, recipient_name: event.target.value }))}
                  className={FIELD}
                />
              </label>
              <label className="block">
                <span className={FIELD_LABEL}>Recipient email</span>
                <input
                  value={draftState.recipient_email}
                  disabled={!editing || !canEdit}
                  onChange={(event) => setDraftState((current) => ({ ...current, recipient_email: event.target.value }))}
                  className={FIELD}
                />
              </label>
            </div>

            <label className="block">
              <span className={FIELD_LABEL}>Subject</span>
              <input
                value={draftState.email_subject}
                disabled={!editing || !canEdit}
                onChange={(event) => setDraftState((current) => ({ ...current, email_subject: event.target.value }))}
                className={FIELD}
              />
            </label>

            <label className="block">
              <span className={FIELD_LABEL}>Body</span>
              <textarea
                value={draftState.email_body}
                disabled={!editing || !canEdit}
                onChange={(event) => setDraftState((current) => ({ ...current, email_body: event.target.value }))}
                className={`${FIELD_BASE} min-h-[260px] py-2.5 leading-relaxed`}
              />
            </label>

            {request.status === 'answered' && request.response && (
              <div className="rounded-md border border-positive-line bg-positive-soft px-3 py-2.5">
                <p className="eyebrow">Parsed reply</p>
                <p className="text-[13px] text-ink mt-1.5 whitespace-pre-wrap">{request.response}</p>
              </div>
            )}

            <div className="flex items-center justify-between gap-3 flex-wrap border-t border-line pt-4">
              <div className="flex items-center gap-2 flex-wrap">
                <Btn onClick={() => setEditing((current) => !current)} disabled={!canEdit}>
                  <Pencil className="w-3.5 h-3.5" />
                  {editing ? 'Editing' : 'Edit'}
                </Btn>
                <Btn onClick={() => void onSave(draftState)} disabled={!canEdit}>
                  Save
                </Btn>
                <Btn variant="primary" onClick={() => void onApprove()} disabled={!canApprove}>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Approve
                </Btn>
                <button
                  type="button"
                  onClick={() => void onDiscard()}
                  disabled={!canEdit}
                  className={`${DANGER_BTN} h-8 px-3 text-[13px] gap-2`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Discard
                </button>
              </div>
              <Btn variant="brand" onClick={() => void onSend()} disabled={!canSend}>
                <Send className="w-3.5 h-3.5" />
                Send
              </Btn>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function BomEmailPanel({
  runId,
  runStatus,
  composerTrigger,
  onComposerTriggerHandled,
}: Props) {
  const apiFetch = useApiClient();
  const queryClient = useQueryClient();
  const [selectedRequestIdState, setSelectedRequestId] = useState<number | null>(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const [expandedRows, setExpandedRows] = useState<number[]>([]);

  const { data: emails = [], isLoading } = useQuery<TeamRequest[]>({
    queryKey: ['bom-emails', runId],
    queryFn: async () => {
      const response = await apiFetch(`/api/bom/runs/${runId}/emails/`);
      if (!response.ok) {
        throw new Error('Failed to load BOM emails');
      }
      return response.json();
    },
    enabled: !!runId,
  });

  const outstanding = emails.some((request) =>
    ['draft', 'approved', 'sent', 'follow_up'].includes(request.status),
  );

  useEffect(() => {
    if (!runId || !outstanding) return;
    const timer = window.setInterval(async () => {
      try {
        const pollResponse = await apiFetch(`/api/bom/runs/${runId}/emails/poll/`, {
          method: 'POST',
        });
        if (pollResponse.ok) {
          const payload = (await pollResponse.json()) as TeamRequestPollResponse;
          if (payload.count > 0) {
            toast.success('New BOM email reply received.');
          }
        }
      } catch {
        // best-effort background refresh
      } finally {
        void queryClient.invalidateQueries({ queryKey: ['bom-emails', runId] });
        void queryClient.invalidateQueries({ queryKey: ['bom-run', runId] });
      }
    }, 30000);
    return () => window.clearInterval(timer);
  }, [apiFetch, outstanding, queryClient, runId]);

  useEffect(() => {
    if (composerTrigger == null || runId == null) return;

    const trigger = composerTrigger;
    let cancelled = false;
    async function handleTrigger() {
      try {
        if (trigger.type === 'question' && trigger.question) {
          const response = await apiFetch(`/api/bom/runs/${runId}/draft-emails/`, {
            method: 'POST',
          });
          if (!response.ok) {
            const error = await response.json().catch(() => ({}));
            throw new Error(error.detail ?? 'Failed to generate email drafts');
          }
          const payload = (await response.json()) as TeamRequestDraftResponse;
          const matching =
            payload.requests.find((request) => request.question_key === trigger.question?.id)
            ?? payload.requests.find((request) => request.question === trigger.question?.text)
            ?? null;
          void queryClient.invalidateQueries({ queryKey: ['bom-emails', runId] });
          if (!cancelled && matching) {
            setSelectedRequestId(matching.id);
            setComposerOpen(true);
          } else if (!cancelled) {
            toast.message('Drafts generated for outstanding team questions.');
          }
        } else if (trigger.type === 'request' && trigger.requestId) {
          if (!cancelled) {
            setSelectedRequestId(trigger.requestId);
            setComposerOpen(true);
          }
        }
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Failed to open draft composer');
      } finally {
        onComposerTriggerHandled();
      }
    }

    void handleTrigger();
    return () => {
      cancelled = true;
    };
  }, [apiFetch, composerTrigger, onComposerTriggerHandled, queryClient, runId]);

  // Default to the first draft (or first email) until the user picks one.
  const selectedRequestId =
    selectedRequestIdState ||
    ((emails.find((request) => request.status === 'draft') ?? emails[0])?.id ?? selectedRequestIdState);

  const selectedRequest = useMemo(
    () => emails.find((request) => request.id === selectedRequestId) ?? null,
    [emails, selectedRequestId],
  );

  const persistMutation = useMutation({
    mutationFn: async ({
      requestId,
      payload,
    }: {
      requestId: number;
      payload: Partial<TeamRequest>;
    }) => {
      const response = await apiFetch(`/api/bom/runs/${runId}/emails/${requestId}/`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.detail ?? 'Failed to save draft');
      }
      return response.json() as Promise<TeamRequest>;
    },
    onSuccess: (request) => {
      toast.success('Draft updated.');
      setSelectedRequestId(request.id);
      void queryClient.invalidateQueries({ queryKey: ['bom-emails', runId] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  async function postAction(path: string, successMessage: string) {
    const response = await apiFetch(path, { method: 'POST' });
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.detail ?? successMessage);
    }
    return response;
  }

  async function handleApprove() {
    if (!selectedRequest || runId == null) return;
    try {
      await postAction(`/api/bom/runs/${runId}/emails/${selectedRequest.id}/approve/`, 'Failed to approve draft');
      toast.success('Draft approved.');
      await queryClient.invalidateQueries({ queryKey: ['bom-emails', runId] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to approve draft');
    }
  }

  async function handleApproveAll() {
    if (runId == null) return;
    try {
      const response = await postAction(`/api/bom/runs/${runId}/emails/approve-all/`, 'Failed to approve all drafts');
      const payload = (await response.json()) as TeamRequestApproveAllResponse;
      toast.success(`Approved ${payload.approved_count} draft${payload.approved_count === 1 ? '' : 's'}.`);
      await queryClient.invalidateQueries({ queryKey: ['bom-emails', runId] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to approve all drafts');
    }
  }

  async function handleSend() {
    if (!selectedRequest || runId == null) return;
    try {
      await postAction(`/api/bom/runs/${runId}/emails/${selectedRequest.id}/send/`, 'Failed to send email');
      toast.success('Email sent.');
      await queryClient.invalidateQueries({ queryKey: ['bom-emails', runId] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to send email');
    }
  }

  async function handleDiscard() {
    if (!selectedRequest || runId == null) return;
    try {
      const response = await apiFetch(`/api/bom/runs/${runId}/emails/${selectedRequest.id}/`, {
        method: 'DELETE',
      });
      if (!response.ok && response.status !== 204) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.detail ?? 'Failed to discard draft');
      }
      toast.success('Draft discarded.');
      setComposerOpen(false);
      setSelectedRequestId(null);
      await queryClient.invalidateQueries({ queryKey: ['bom-emails', runId] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to discard draft');
    }
  }

  async function handleFollowUp(requestId: number) {
    if (runId == null) return;
    try {
      const response = await postAction(`/api/bom/runs/${runId}/emails/${requestId}/follow-up/`, 'Failed to generate follow-up');
      const payload = (await response.json()) as TeamRequest;
      setSelectedRequestId(payload.id);
      setComposerOpen(true);
      toast.success('Follow-up draft generated. Approve it before sending.');
      await queryClient.invalidateQueries({ queryKey: ['bom-emails', runId] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to generate follow-up');
    }
  }

  const shouldShow = !!runId && (emails.length > 0 || composerOpen || runStatus === 'awaiting_team_input');
  if (!shouldShow) return null;

  return (
    <>
      <section className="mb-6 rounded-lg border border-line bg-surface shadow-xs overflow-hidden">
        <div className="px-4 h-12 border-b border-line flex items-center justify-between gap-4">
          <div className="flex items-baseline gap-2.5 min-w-0">
            <span className="eyebrow inline-flex items-center gap-1.5">
              <Mail className="w-3 h-3" />
              Team requests
            </span>
            <h2 className="text-[13px] font-semibold text-ink tracking-normal">Email status</h2>
            <span className="text-[12px] text-ink-3 truncate hidden md:inline">Clarification emails, approvals, replies and follow-ups.</span>
          </div>
          <div className="flex items-center gap-2">
            {isLoading && <Loader2 className="w-3.5 h-3.5 animate-spin text-ink-3" />}
            {emails.some((request) => request.status === 'draft') && (
              <Btn size="sm" onClick={() => setComposerOpen(true)}>
                <MessageSquareText className="w-3.5 h-3.5" />
                Open drafts
              </Btn>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-[13px]">
            <thead className="bg-canvas border-b border-line">
              <tr className="h-8 text-left">
                <th className="eyebrow font-medium px-4 w-56">Contact</th>
                <th className="eyebrow font-medium px-4">Question</th>
                <th className="eyebrow font-medium px-4 w-40">Status</th>
                <th className="eyebrow font-medium px-4 text-right w-64">Actions</th>
              </tr>
            </thead>
            <tbody>
              {emails.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-10 text-center text-[13px] text-ink-3">
                    No team email drafts have been created for this BOM run yet.
                  </td>
                </tr>
              )}
              {emails.map((request) => {
                const expanded = expandedRows.includes(request.id);
                const status = statusPresentation(request);
                return (
                  <Fragment key={request.id}>
                    <tr className={`border-t border-line first:border-t-0 align-top ${expanded ? 'bg-canvas' : 'hover:bg-canvas'}`}>
                      <td className="px-4 py-2.5">
                        <p className="font-medium text-ink">{request.recipient_name}</p>
                        <p className="text-[12px] text-ink-3">{request.recipient_email}</p>
                      </td>
                      <td className="px-4 py-2.5 text-ink-2">{request.question}</td>
                      <td className="px-4 py-2.5">
                        <Pill tone={status.tone} dot>{status.label}</Pill>
                        <p className="num text-[11.5px] text-ink-4 mt-1">{status.detail}</p>
                      </td>
                      <td className="px-4 py-2">
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          {(request.status === 'draft' || request.status === 'approved') && (
                            <Btn
                              size="sm"
                              onClick={() => {
                                setSelectedRequestId(request.id);
                                setComposerOpen(true);
                              }}
                            >
                              View draft
                            </Btn>
                          )}
                          {request.is_overdue && (
                            <button
                              type="button"
                              onClick={() => void handleFollowUp(request.id)}
                              className={`${DANGER_BTN} h-7 px-2.5 text-[12px]`}
                            >
                              Send follow-up
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedRows((current) =>
                                expanded ? current.filter((value) => value !== request.id) : [...current, request.id],
                              )
                            }
                            className="inline-flex size-7 items-center justify-center rounded-md text-ink-3 hover:bg-fill hover:text-ink"
                            aria-label={expanded ? 'Collapse timeline' : 'Expand timeline'}
                          >
                            {expanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                          </button>
                        </div>
                      </td>
                    </tr>
                    {expanded && (
                      <tr className="bg-canvas">
                        <td colSpan={4} className="px-4 pb-3">
                          <div className="rounded-md border border-line bg-surface">
                            <div className="px-3 h-8 flex items-center border-b border-line">
                              <span className="eyebrow">Timeline</span>
                            </div>
                            <dl className="grid md:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-line">
                              {[
                                { label: 'Draft created', value: formatDateTime(request.created_at), done: true },
                                { label: 'Approved', value: request.approved_at ? formatDateTime(request.approved_at) : 'Pending', done: !!request.approved_at },
                                { label: 'Sent', value: request.sent_at ? formatDateTime(request.sent_at) : 'Not sent yet', done: !!request.sent_at },
                                { label: 'Answered', value: request.answered_at ? formatDateTime(request.answered_at) : 'Awaiting reply', done: !!request.answered_at },
                              ].map((step) => (
                                <div key={step.label} className="px-3 py-2.5">
                                  <dt className="flex items-center gap-1.5 text-[11.5px] text-ink-3">
                                    <span className={`size-1.5 rounded-full ${step.done ? 'bg-positive' : 'bg-line-strong'}`} />
                                    {step.label}
                                  </dt>
                                  <dd className={`num text-[12.5px] mt-1 ${step.done ? 'text-ink' : 'text-ink-4'}`}>{step.value}</dd>
                                </div>
                              ))}
                            </dl>
                            {request.response && (
                              <div className="border-t border-line px-3 py-2.5 bg-positive-soft">
                                <p className="eyebrow">Reply text</p>
                                <p className="mt-1.5 whitespace-pre-wrap text-[13px] text-ink">{request.response}</p>
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <ComposerModal
        key={selectedRequest?.id ?? 'empty'}
        request={selectedRequest}
        isOpen={composerOpen}
        onClose={() => setComposerOpen(false)}
        allDrafts={emails}
        onSelectRequest={(requestId) => setSelectedRequestId(requestId)}
        onSave={async (payload) => {
          if (!selectedRequest) return;
          await persistMutation.mutateAsync({ requestId: selectedRequest.id, payload });
        }}
        onApprove={handleApprove}
        onApproveAll={handleApproveAll}
        onSend={handleSend}
        onDiscard={handleDiscard}
      />
    </>
  );
}
