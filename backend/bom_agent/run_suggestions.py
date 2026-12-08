"""Pre-fill a parts list from a finished BOM run, as suggestions for the engineer.

Only empty fields are filled and only on parts lists still in review; each one is
tagged ``suggested by BOM run #N`` in ``row.sources`` until someone edits it.
Fields the run is weak on (process, quantity per product) are left alone.
No model calls: this copies what the run already found.
"""

import re
from decimal import Decimal

from .models import Bom, BomLineItem, BomResearchRun, BomRow, SupplierQuote

NO_STANDARD = {"", "none", "n/a", "na", "unknown", "not specified"}
MIN_PRICE = Decimal("0.01")


def _per_part(q: SupplierQuote) -> Decimal:
    """Cost of one part, the app's way: landed (else list) price of a unit ÷ parts per pack."""
    from .excel_export import per_part

    return per_part(q, q.landed_cost_usd if q.landed_cost_usd is not None else q.unit_price)


def best_quote(item: BomLineItem, material: str = "") -> SupplierQuote | None:
    """The buyer's selected quote, else the cheapest per part, among quotes for
    ``material`` when the row already names one (a resin part isn't priced off PLA)."""
    quotes = list(item.quotes.all())
    selected = [q for q in quotes if q.is_selected]
    if selected:
        return selected[0]
    words = [w for w in re.findall(r"[a-z0-9]+", material.lower()) if len(w) > 2]
    matching = [q for q in quotes if any(w in q.supplier_name.lower() for w in words)]
    return min(matching or quotes, key=_per_part, default=None)


def _pack_label(supplier_name: str) -> str:
    """'Filamatrix PLA 1kg (USA-made) — sale price' -> 'Filamatrix PLA 1kg'."""
    label = re.split(r"\s+[—–]\s+|\s*\(", supplier_name, maxsplit=1)[0].strip()
    return (label or supplier_name)[:60]


def suggestions(item: BomLineItem, run: BomResearchRun, material: str = "") -> dict:
    """field -> value the run can vouch for; pack and price come from one quote."""
    found = (run.results_json or {}).get(f"item_{item.pk}", {})
    out = {}
    run_material = re.split(r"\s+[—–]\s+", (found.get("material") or "").strip(), maxsplit=1)[0]
    if run_material:
        out["material"] = run_material[:200]
    standard = (found.get("material_standard") or "").strip()
    if standard.lower() not in NO_STANDARD:
        out["spec"] = standard[:200]
    quote = best_quote(item, material=material)
    if quote is not None:
        if quote.parts_per_pack:
            out["purchase_unit"] = _pack_label(quote.supplier_name)
            out["parts_per_unit"] = quote.parts_per_pack
        price = _per_part(quote).quantize(MIN_PRICE)
        if price >= MIN_PRICE:
            out["entered_price"] = price
            out["entered_price_note"] = f"BOM run #{run.pk}: {quote.supplier_name}"[:200]
    return out


def apply_to_row(row: BomRow, values: dict, run: BomResearchRun) -> list[str]:
    """Write ``values`` into the row's empty fields; returns the fields filled."""
    tag = f"suggested by BOM run #{run.pk}"
    filled = []
    for field in ("material", "spec"):
        if field in values and not getattr(row, field).strip():
            setattr(row, field, values[field])
            filled.append(field)
    # A pack is a pair: never mix one quote's yield with another unit's name.
    if "purchase_unit" in values and not row.purchase_unit.strip() and not row.parts_per_unit:
        row.purchase_unit, row.parts_per_unit = values["purchase_unit"], values["parts_per_unit"]
        filled += ["purchase_unit", "parts_per_unit"]
    if "entered_price" in values and row.entered_price is None:
        row.entered_price, row.entered_price_note = values["entered_price"], values["entered_price_note"]
        filled += ["entered_price", "entered_price_note"]
    if filled:
        row.sources = {**row.sources, **{f: tag for f in filled if f != "entered_price_note"}}
        row.save(update_fields=[*filled, "sources"])
    return filled


def _norm(text: str) -> str:
    return " ".join((text or "").lower().split())


def _same_part(item: BomLineItem, row: BomRow, only_row: bool) -> bool:
    """A project-wide run's line (no bom_row) is this row: the file's only line, or named after it."""
    if only_row:
        return True
    name = _norm(item.part_name)
    return any(k and (name == k or name.startswith(k + " (")) for k in (_norm(row.part_number), _norm(row.description)))


def target_rows(item: BomLineItem) -> list[BomRow]:
    """The parts-list rows this line item describes, in lists still under review."""
    if item.bom_row_id:
        row = item.bom_row
        return [row] if row.bom.status == "needs_review" else []
    if not item.file_id:
        return []
    bom = (
        Bom.objects.filter(source_file_id=item.file_id, status="needs_review")
        .prefetch_related("rows").order_by("-created_at", "-id").first()
    )
    if bom is None:
        return []
    rows = list(bom.rows.all())
    return [r for r in rows if _same_part(item, r, len(rows) == 1)]


# ── Finding the research for a parts list (buyer side) ───────────────────────
# A run started from the parts list links rows directly (bom_row). A run engineering
# started on the whole project links only the file, so it is matched by file + name.

def runs_for_bom(bom: Bom):
    """Runs that researched this parts list: started ones first (a set-up never started
    shouldn't hide engineering's results), then newest first."""
    from django.db.models import Case, IntegerField, Value, When

    q = BomResearchRun.objects.filter(bom=bom)
    if bom.source_file_id:
        q = q | BomResearchRun.objects.filter(
            line_items__file_id=bom.source_file_id, line_items__bom_row__isnull=True
        )
    unstarted = Case(When(status="gathering_inputs", then=Value(1)), default=Value(0), output_field=IntegerField())
    return q.distinct().annotate(unstarted=unstarted).order_by("unstarted", "-created_at", "-id")


def research_items(row: BomRow) -> list[BomLineItem]:
    """Researched line items for this row, newest run first."""
    items = BomLineItem.objects.filter(bom_row=row)
    file_id = row.bom.source_file_id
    if file_id:
        items = items | BomLineItem.objects.filter(file_id=file_id, bom_row__isnull=True)
    only_row = row.bom.rows.count() == 1
    return [
        i for i in items.select_related("run").prefetch_related("quotes").order_by("-run__created_at", "-run_id")
        if i.bom_row_id == row.pk or _same_part(i, row, only_row)
    ]


def apply_run(run: BomResearchRun) -> int:
    """Fill the parts lists a completed run covers; returns the rows changed."""
    changed = 0
    for item in run.line_items.select_related("bom_row__bom").prefetch_related("quotes"):
        for row in target_rows(item):
            values = suggestions(item, run, material=row.material)
            changed += bool(values and apply_to_row(row, values, run))
    return changed


def apply_latest_run(bom: Bom) -> int:
    """A freshly built parts list takes suggestions from the newest completed run on its file."""
    if not bom.source_file_id or bom.status != "needs_review":
        return 0
    item = (
        BomLineItem.objects.filter(file_id=bom.source_file_id, run__status="completed")
        .select_related("run").order_by("-run__completed_at", "-run_id").first()
    )
    return apply_run(item.run) if item else 0
