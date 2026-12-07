import { useState } from 'react';
import { Link } from 'react-router';
import ReactMarkdown from 'react-markdown';
import { Loader2, Sparkles } from 'lucide-react';
import { useApiClient } from '../../api/client';
import type { AskResponse } from '../../api/types';

/** react-markdown output, styled without the typography plugin. */
const ANSWER =
  'text-[13px] leading-[1.6] text-ink-2 [&_p]:my-0 [&_p+p]:mt-2.5 [&_strong]:font-semibold [&_strong]:text-ink ' +
  '[&_ul]:my-1.5 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:my-1.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-0.5 ' +
  '[&_h1]:text-[13px] [&_h2]:text-[13px] [&_h3]:text-[13px] [&_h1]:text-ink [&_h2]:text-ink [&_h3]:text-ink [&_h1]:mt-3 [&_h2]:mt-3 [&_h3]:mt-2 ' +
  '[&_a]:text-brand [&_a:hover]:underline [&_code]:font-mono [&_code]:text-[12px] [&_code]:bg-fill [&_code]:px-1 [&_code]:rounded-sm';

/** SCRUM-25: ask a question with this BOM (bomId) or one BOM row (rowId) as context. */
export function AskOrbitPanel({ bomId, rowId, placeholder }: { bomId?: number; rowId?: number; placeholder?: string }) {
  const apiFetch = useApiClient();
  const [question, setQuestion] = useState('');
  const [data, setData] = useState<AskResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function ask(e: React.FormEvent) {
    e.preventDefault();
    if (!question.trim()) return;
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch('/api/assistant/ask/', {
        method: 'POST',
        body: JSON.stringify({ question, bom_id: bomId, row_id: rowId }),
      });
      if (!res.ok) throw new Error('Orbit could not answer that.');
      setData(await res.json());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Orbit could not answer that.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="bg-surface border border-line rounded-lg shadow-xs text-[13px]">
      <form
        onSubmit={ask}
        className="flex items-center gap-2 p-2 pl-3"
      >
        <Sparkles className="size-3.5 text-brand shrink-0" strokeWidth={1.75} />
        <input
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder={placeholder ?? 'Ask Orbit about this…'}
          className="flex-1 min-w-0 h-8 px-2.5 bg-surface rounded-md border border-line text-[13px] text-ink placeholder:text-ink-4 hover:border-line-strong focus:border-brand focus:ring-2 focus:ring-brand/15 focus:outline-none transition-colors"
        />
        <button
          type="submit"
          disabled={loading || !question.trim()}
          className="inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-md bg-ink text-white text-[13px] font-medium border border-ink hover:bg-ink-hover disabled:opacity-40 disabled:pointer-events-none transition-colors"
        >
          {loading && <Loader2 className="size-3.5 animate-spin" />}
          Ask Orbit
        </button>
      </form>
      {error && (
        <p className="mx-3 mb-3 px-2.5 py-1.5 rounded-md bg-negative-soft border border-negative-line text-[12px] text-negative">{error}</p>
      )}
      {data && (
        <div className="border-t border-line">
          <div className="px-4 py-3">
            <div className="flex items-center gap-2 mb-1.5">
              <span className="eyebrow">Answer</span>
              {data.mode === 'retrieval_only' && <span className="eyebrow text-ink-4">· Retrieval only</span>}
            </div>
            <div className={ANSWER}>
              <ReactMarkdown>{data.answer}</ReactMarkdown>
            </div>
          </div>
          {data.mode === 'ai' && data.sources.length > 0 && (
            <div className="border-t border-line bg-canvas/60 px-4 py-2.5 rounded-b-lg">
              <div className="eyebrow mb-1.5">Sources</div>
              <ol className="space-y-1">
                {data.sources.map((s) => (
                  <li key={s.n} className="flex items-baseline gap-2 text-[12px] min-w-0">
                    <span className="inline-flex items-center justify-center min-w-4 h-4 px-1 rounded-sm bg-fill border border-line text-ink-3 font-mono text-[10px] num shrink-0">
                      {s.n}
                    </span>
                    <Link to={s.link} className="text-ink-2 hover:text-brand hover:underline truncate">
                      {s.citation}
                    </Link>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
