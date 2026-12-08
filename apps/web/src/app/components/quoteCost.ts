import type { SupplierQuote } from '../../api/types';

/**
 * Cost per part for a supplier quote. Most quotes are priced per part, but 3D-print
 * material is priced per pack (a filament spool, a resin bottle) that makes
 * `parts_per_pack` parts, so the cost per part is the pack price divided by that.
 */

const packSize = (q: SupplierQuote) => (q.parts_per_pack && q.parts_per_pack > 1 ? q.parts_per_pack : 1);

const landedOrUnit = (q: SupplierQuote) => Number(q.landed_cost_usd ?? q.unit_price);

export function costPerPart(q: SupplierQuote, price: number = landedOrUnit(q)): number {
  return price / packSize(q);
}

/** What `qty` parts cost to buy: whole packs for print material, else price x qty. */
export function extendedCost(q: SupplierQuote, qty: number, price: number = landedOrUnit(q)): number {
  return Math.ceil(qty / packSize(q)) * price;
}

/** Cheapest quote per part, then cheapest list price, then shortest lead time. */
export function bestQuote(quotes: SupplierQuote[]): SupplierQuote | null {
  if (!quotes.length) return null;
  return [...quotes].sort(
    (a, b) =>
      costPerPart(a) - costPerPart(b) ||
      costPerPart(a, Number(a.unit_price)) - costPerPart(b, Number(b.unit_price)) ||
      a.lead_time_days - b.lead_time_days,
  )[0];
}

export const isPackQuote = (q: SupplierQuote) => packSize(q) > 1;
