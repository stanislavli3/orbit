import { useState } from 'react';
import { Link } from 'react-router';
import { ArrowRight } from 'lucide-react';
import type { RfqDraft } from '../../api/types';
import { RfqEditor } from './RfqEditor';
import { RfqList, RfqLoopPanel, RfqReviewQueue } from './RfqLoop';
import { PageHeader } from './shell/kit';

/** Purchasing: every request for quote across parts lists, plus replies waiting on a decision. */
export function RfqsPage() {
  const [rfq, setRfq] = useState<RfqDraft | null>(null);
  return (
    <div className="flex-1 min-w-0 h-full overflow-y-auto bg-canvas">
      <PageHeader
        eyebrow="Purchasing"
        title="Requests for quote"
        subtitle="Every RFQ you've drafted or sent, and supplier replies that need a decision. Draft new ones from a parts list in the purchasing inbox."
      />
      <div className="px-8 py-6 max-w-[1200px] space-y-4">
        <RfqReviewQueue />
        <RfqList onOpen={setRfq} />
        {rfq && (
          <>
            <p className="text-[12.5px]">
              <Link to={`/handoff/${rfq.bom_id}`} className="inline-flex items-center gap-1 text-ink-3 hover:text-ink">
                Open {rfq.bom_reference} in the buyer workspace <ArrowRight className="size-3.5" />
              </Link>
            </p>
            <RfqEditor key={rfq.id} rfq={rfq} onChange={setRfq} />
            <RfqLoopPanel rfq={rfq} onChange={setRfq} />
          </>
        )}
        <p className="text-[12px] text-ink-4">
          No RFQs yet? Open a parts list from the <Link to="/purchasing" className="underline">purchasing inbox</Link> and use
          Draft RFQ on a line.
        </p>
      </div>
    </div>
  );
}
