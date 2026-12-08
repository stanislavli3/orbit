import { CostImportCard } from './CostImportCard';
import { QuickEstimateCard } from './QuickEstimateCard';
import { PageHeader } from './shell/kit';

export function EstimatePage() {
  return (
    <div className="flex-1 min-w-0 flex flex-col h-full bg-canvas">
      <PageHeader
        eyebrow="Should-cost"
        title="Estimates"
        subtitle="Estimate new parts from what similar parts cost on past programs."
      />
      <div className="flex-1 overflow-y-auto">
        <div className="px-8 py-6 space-y-5 max-w-[1320px]">
          <QuickEstimateCard />
          <div className="eyebrow pt-1">Cost history</div>
          <div className="grid gap-5 xl:grid-cols-2 items-start">
            <CostImportCard />
            <CostImportCard
              endpoint="/api/parts/spend-imports/"
              queryKey="spend-imports"
              title="Import supplier spend / invoices"
              hint="CSV or Excel with supplier, part number or description, quantity, unit price, date and invoice/PO ref. Sample: samples/supplier_spend_sample.csv"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
