import { ArrowUp, ArrowUpRight, Boxes, CircleDollarSign, FileText, Loader2, Truck, Scale } from 'lucide-react';
import { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { useQuery } from '@tanstack/react-query';
import { PageHeader, Pill } from './shell/kit';
import { useApiClient } from '../../api/client';
import type { AssistantResponse, AssistantSourceFile, Project, SessionMessagesResponse } from '../../api/types';

const suggestedPrompts = [
  {
    icon: CircleDollarSign,
    area: 'Cost',
    prompt: 'Which parts in my latest BOM have no should-cost basis yet?',
  },
  {
    icon: Scale,
    area: 'Cost',
    prompt: 'Compare quoted price vs. should-cost for the machined aluminum parts.',
  },
  {
    icon: Truck,
    area: 'Suppliers',
    prompt: 'Which suppliers have quoted 6061 brackets, and how far apart were they?',
  },
  {
    icon: Boxes,
    area: 'Parts',
    prompt: 'Find parts similar to my most recent upload by material and process.',
  },
  {
    icon: FileText,
    area: 'Files',
    prompt: 'Summarize material, finish and tolerances from the last drawing set.',
  },
];

/** react-markdown output, styled without the typography plugin. */
const ANSWER =
  'text-[13.5px] leading-[1.65] text-ink-2 [&_p]:my-0 [&_p+p]:mt-3 [&_strong]:font-semibold [&_strong]:text-ink ' +
  '[&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-0.5 ' +
  '[&_h1]:text-[14px] [&_h2]:text-[14px] [&_h3]:text-[13px] [&_h1]:mt-4 [&_h2]:mt-4 [&_h3]:mt-3 [&_h1]:mb-1.5 [&_h2]:mb-1.5 [&_h3]:mb-1 [&_h1]:text-ink [&_h2]:text-ink [&_h3]:text-ink ' +
  '[&_a]:text-brand [&_a:hover]:underline [&_code]:font-mono [&_code]:text-[12px] [&_code]:bg-fill [&_code]:px-1 [&_code]:rounded-sm ' +
  '[&_pre]:my-3 [&_pre]:p-3 [&_pre]:bg-canvas [&_pre]:border [&_pre]:border-line [&_pre]:rounded-md [&_pre]:overflow-x-auto [&_pre_code]:bg-transparent [&_pre_code]:p-0 ' +
  '[&_table]:my-3 [&_table]:w-full [&_table]:text-[12.5px] [&_th]:text-left [&_th]:font-medium [&_th]:text-ink-3 [&_th]:bg-canvas [&_th]:px-2 [&_th]:h-8 [&_td]:px-2 [&_td]:h-8 [&_td]:border-t [&_td]:border-line ' +
  '[&_blockquote]:border-l-2 [&_blockquote]:border-line-strong [&_blockquote]:pl-3 [&_blockquote]:text-ink-3';

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  sources?: AssistantSourceFile[];
  isPending?: boolean;
}

const newId = (prefix: string) =>
  `${prefix}-${typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Date.now()}`;

interface AssistantPageProps {
  initialSessionId?: string | null;
}

export function AssistantPage({ initialSessionId }: AssistantPageProps) {
  const apiFetch = useApiClient();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(initialSessionId ?? null);
  // null = all projects. Sent with every message; the session remembers it.
  const [projectId, setProjectId] = useState<number | null>(null);
  const [isLoadingMessages, setIsLoadingMessages] = useState(!!initialSessionId);

  const { data: projects = [] } = useQuery<Project[]>({
    queryKey: ['projects'],
    queryFn: async () => {
      const res = await apiFetch('/api/projects/');
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
  });
  const selectedProject = projects.find((p) => p.id === projectId);
  // Enter the loading state during render when a new session is requested.
  const [loadingFor, setLoadingFor] = useState(initialSessionId);
  if (initialSessionId !== loadingFor) {
    setLoadingFor(initialSessionId);
    if (initialSessionId) setIsLoadingMessages(true);
  }

  useEffect(() => {
    if (!initialSessionId) return;
    apiFetch(`/api/assistant/sessions/${initialSessionId}/messages/`)
      .then((r) => r.json())
      .then((data: SessionMessagesResponse) => {
        setProjectId(data.project_id ?? null);
        setMessages(
          data.messages.map((msg) => ({
            id: newId(msg.role === 'user' ? 'u' : 'a'),
            role: msg.role,
            content: msg.content,
            sources: [],
          }))
        );
      })
      .catch(() => {})
      .finally(() => setIsLoadingMessages(false));
  }, [initialSessionId]); // eslint-disable-line react-hooks/exhaustive-deps

  const buildSources = (payload: AssistantResponse): AssistantSourceFile[] => {
    if (payload.source_files?.length) return payload.source_files;
    if (payload.sources?.length) {
      return payload.sources.map((id) => ({ id, name: `File #${id}` }));
    }
    return [];
  };

  const replacePending = (
    pendingId: string,
    content: string,
    sources: AssistantSourceFile[],
    isError = false
  ) => {
    setMessages((prev) =>
      prev.map((msg) =>
        msg.id === pendingId ? { ...msg, content, sources, isPending: false, role: 'assistant' } : msg
      )
    );
    if (isError) {
      setError(content);
    }
  };

  const handleSend = async (customInput?: string) => {
    const text = (customInput ?? input).trim();
    if (!text || isSending) return;

    const userMessage: Message = { id: newId('u'), role: 'user', content: text };
    const pendingId = newId('a');

    setMessages((prev) => [
      ...prev,
      userMessage,
      { id: pendingId, role: 'assistant', content: '', isPending: true },
    ]);
    setInput('');
    setIsSending(true);
    setError(null);

    try {
      const response = await apiFetch('/api/assistant/chat/', {
        method: 'POST',
        body: JSON.stringify({
          message: text,
          project_id: projectId,
          ...(sessionId ? { session_id: sessionId } : {}),
        }),
      });

      const data = (await response.json()) as AssistantResponse;
      const sources = buildSources(data);

      if (!response.ok) {
        replacePending(pendingId, data.error || 'AI assistant is not configured.', sources, true);
        return;
      }

      if (!sessionId && data.session_id) {
        setSessionId(data.session_id);
      }

      replacePending(pendingId, data.response, sources);
    } catch {
      replacePending(pendingId, 'AI assistant is not configured.', [], true);
    } finally {
      setIsSending(false);
    }
  };

  const header = (
    <PageHeader
      eyebrow="Assistant"
      title="Ask Orbit"
      subtitle="Ask about parts, costs and suppliers. Answers come from your files, BOMs and past quotes, with sources."
      actions={
        <>
          <label className="flex items-center gap-2 text-[12px] text-ink-3">
            Project
            <select
              aria-label="Project to ask about"
              value={projectId ?? ''}
              onChange={(e) => setProjectId(e.target.value ? Number(e.target.value) : null)}
              disabled={isSending || isLoadingMessages}
              className="h-8 max-w-56 bg-surface border border-line rounded-md px-2.5 text-[13px] text-ink hover:border-line-strong focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15 disabled:opacity-50"
            >
              <option value="">All projects</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </label>
          {sessionId && <Pill tone="neutral">Session {sessionId.slice(0, 8)}</Pill>}
        </>
      }
    />
  );
  const scopeLabel = selectedProject ? selectedProject.name : 'all projects';

  if (isLoadingMessages) {
    return (
      <div className="flex-1 flex flex-col h-full overflow-hidden bg-canvas">
        {header}
        <div className="flex-1 flex items-center justify-center gap-2 text-[12.5px] text-ink-3">
          <Loader2 className="size-3.5 animate-spin" />
          Loading conversation
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden bg-canvas">
      {header}

      <div className="flex-1 overflow-auto">
        {messages.length === 0 ? (
          <div className="max-w-[760px] mx-auto px-8 pt-10 pb-8">
            <div className="eyebrow mb-2">Start with</div>
            <div className="bg-surface border border-line rounded-lg shadow-xs divide-y divide-line overflow-hidden">
              {suggestedPrompts.map((p) => (
                <button
                  key={p.prompt}
                  type="button"
                  onClick={() => handleSend(p.prompt)}
                  className="group w-full h-11 px-4 flex items-center gap-3 text-left hover:bg-canvas transition-colors"
                >
                  <p.icon className="size-4 text-ink-4 group-hover:text-brand shrink-0 transition-colors" strokeWidth={1.75} />
                  <span className="flex-1 min-w-0 truncate text-[13px] text-ink">{p.prompt}</span>
                  <span className="eyebrow shrink-0 w-[72px] text-right">{p.area}</span>
                  <ArrowUpRight className="size-3.5 text-ink-4 opacity-0 group-hover:opacity-100 shrink-0 transition-opacity" />
                </button>
              ))}
            </div>
            <p className="mt-3 text-[12px] text-ink-4">
              {selectedProject
                ? `Answers draw on the files in ${selectedProject.name} and its sourcing context.`
                : 'Answers draw on files in your Vault, BOM runs, cost imports and supplier quotes in this workspace.'}
            </p>
          </div>
        ) : (
          <div className="max-w-[760px] mx-auto px-8 py-6">
            {error && (
              <div className="mb-4 bg-negative-soft border border-negative-line text-negative px-3 py-2 rounded-md text-[12.5px]">
                {error}
              </div>
            )}
            <div className="space-y-5">
              {messages.map((message) =>
                message.role === 'user' ? (
                  <div key={message.id} className="pt-5 first:pt-0 border-t border-line first:border-t-0">
                    <div className="eyebrow mb-1.5">Question</div>
                    <div className="text-[15px] leading-snug font-medium text-ink whitespace-pre-wrap tracking-[-0.01em]">
                      {message.content}
                    </div>
                  </div>
                ) : (
                  <div key={message.id} className="bg-surface border border-line rounded-lg shadow-xs">
                    <div className="flex items-center justify-between h-9 px-4 border-b border-line">
                      <span className="eyebrow">Orbit</span>
                      {!message.isPending && message.sources && message.sources.length > 0 && (
                        <span className="text-[11.5px] text-ink-4 num">
                          {message.sources.length} source{message.sources.length === 1 ? '' : 's'}
                        </span>
                      )}
                    </div>
                    <div className="px-4 py-3.5">
                      {message.isPending ? (
                        <div className="flex items-center gap-2 text-[12.5px] text-ink-3">
                          <Loader2 className="size-3.5 animate-spin" />
                          Reading your workspace
                        </div>
                      ) : (
                        <ReactMarkdown className={ANSWER}>{message.content}</ReactMarkdown>
                      )}
                    </div>
                    {message.sources && message.sources.length > 0 && (
                      <div className="border-t border-line bg-canvas/60 px-4 py-2.5 rounded-b-lg">
                        <div className="eyebrow mb-1.5">Sources</div>
                        <ol className="flex flex-wrap gap-1.5">
                          {message.sources.map((source, i) => (
                            <li
                              key={source.id}
                              className="inline-flex items-center gap-1.5 h-6 pl-1 pr-2 bg-surface border border-line rounded-md text-[12px] text-ink-2 max-w-[280px]"
                            >
                              <span className="inline-flex items-center justify-center min-w-4 h-4 px-1 rounded-sm bg-fill text-ink-3 font-mono text-[10px] num">
                                {i + 1}
                              </span>
                              <FileText className="size-3 text-ink-4 shrink-0" />
                              <span className="truncate">{source.name}</span>
                            </li>
                          ))}
                        </ol>
                      </div>
                    )}
                  </div>
                )
              )}
            </div>
          </div>
        )}
      </div>

      <div className="border-t border-line bg-surface px-8 py-3">
        <div className="max-w-[760px] mx-auto">
          <div className="bg-surface border border-line rounded-lg shadow-xs focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/15 transition-colors">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder={`Ask about ${scopeLabel}: a part, a cost, a supplier or a BOM…`}
              rows={1}
              className="block w-full px-3 pt-2.5 pb-1 bg-transparent text-[13px] text-ink placeholder:text-ink-4 focus:outline-none resize-none"
              style={{ minHeight: '40px', maxHeight: '140px' }}
            />
            <div className="flex items-center justify-between gap-3 px-2 pb-2 pl-3">
              <span className="text-[11.5px] text-ink-4">
                <kbd className="font-mono text-[10.5px] px-1 py-px border border-line rounded-sm bg-canvas">Enter</kbd> to send
                <span className="mx-1.5 text-line-strong">·</span>
                <kbd className="font-mono text-[10.5px] px-1 py-px border border-line rounded-sm bg-canvas">Shift</kbd>{' '}
                <kbd className="font-mono text-[10.5px] px-1 py-px border border-line rounded-sm bg-canvas">Enter</kbd> new line
              </span>
              <button
                type="button"
                onClick={() => handleSend()}
                disabled={!input.trim() || isSending}
                aria-label="Send"
                className="inline-flex items-center justify-center gap-1.5 h-7 px-2.5 rounded-md bg-ink text-white text-[12px] font-medium border border-ink hover:bg-ink-hover disabled:opacity-40 disabled:pointer-events-none transition-colors"
              >
                {isSending ? <Loader2 className="size-3.5 animate-spin" /> : <ArrowUp className="size-3.5" strokeWidth={2} />}
                Ask
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
