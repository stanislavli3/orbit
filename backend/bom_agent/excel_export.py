import io
import json
import re
from decimal import Decimal

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side

from files_api.s3_service import upload_bytes_to_s3


HEADER_FILL = PatternFill("solid", fgColor="FF1F4E78")
HEADER_FONT = Font(name="Calibri", size=11, bold=True, color="FFFFFFFF")
BODY_FONT = Font(name="Calibri", size=11, color="FF000000")
BLUE_FONT = Font(name="Calibri", size=11, color="FF0000FF")
TITLE_FONT = Font(name="Calibri", size=11, bold=True, color="FF1F1F1F")
THIN_BORDER = Border(
    left=Side(style="thin", color="D9D9D9"),
    right=Side(style="thin", color="D9D9D9"),
    top=Side(style="thin", color="D9D9D9"),
    bottom=Side(style="thin", color="D9D9D9"),
)
GREEN_FILL = PatternFill("solid", fgColor="FFC6EFCE")
AMBER_FILL = PatternFill("solid", fgColor="FFFCE4D6")
FLAG_FILL = PatternFill("solid", fgColor="FFFDE9D9")
SECTION_FILL = PatternFill("solid", fgColor="FFDDEBF7")
LINK_FONT = Font(name="Calibri", size=11, color="FF0563C1", underline="single")
MONEY = '$#,##0.00'
# Sub-dollar per-part costs (resin, filament) need a third decimal to be readable.
PER_PART_MONEY = '[<1]$0.000;$#,##0.00'


def _stringify(value) -> str:
    if value is None:
        return ""
    if isinstance(value, (list, dict)):
        return json.dumps(value, ensure_ascii=False)
    return str(value)


def _safe_decimal(value) -> Decimal | None:
    if value in (None, ""):
        return None
    return Decimal(str(value))


def pack_size(quote) -> int:
    """Parts one priced unit makes: >1 for print material (spool, bottle), else 1."""
    return quote.parts_per_pack if quote.parts_per_pack and quote.parts_per_pack > 1 else 1


def per_part(quote, price=None) -> Decimal:
    if price is None:
        price = quote.unit_price
    return _safe_decimal(price) / pack_size(quote)


def best_quote(item):
    """Cheapest per part (landed, then list price), then shortest lead time.

    Same ranking as the results table in the app (apps/web/.../quoteCost.ts).
    """
    quotes = list(item.quotes.all())
    if not quotes:
        return None
    return min(
        quotes,
        key=lambda quote: (
            per_part(quote, quote.landed_cost_usd if quote.landed_cost_usd is not None else quote.unit_price),
            per_part(quote),
            quote.lead_time_days,
        ),
    )


def _quote_summary(quote) -> str:
    if pack_size(quote) > 1:
        price = f"${quote.unit_price} pack of {pack_size(quote):,} parts (${per_part(quote):.3f}/part)"
    else:
        price = f"${quote.unit_price}/unit"
    return f"{quote.supplier_name}: {price}, MOQ {quote.moq}, {quote.lead_time_days}d lead"


def _link_cell(cell, url: str) -> None:
    if url and re.match(r"^https?://", url, re.IGNORECASE):
        cell.value = url
        cell.hyperlink = url
        cell.font = LINK_FONT


def _extract_country(notes: str) -> str:
    match = re.search(r"\[Country:\s*([^\]]+)\]", notes or "")
    return match.group(1).strip() if match else ""


def _extract_first_number(value) -> float | None:
    if value is None:
        return None
    if isinstance(value, (int, float)):
        return float(value)
    if isinstance(value, Decimal):
        return float(value)

    text = str(value)
    match = re.search(r"(\d+(?:\.\d+)?)", text.replace(",", ""))
    return float(match.group(1)) if match else None


def _timeline_days(raw_value) -> int | None:
    if raw_value in (None, ""):
        return None

    if isinstance(raw_value, (int, float, Decimal)):
        return int(raw_value)

    text = str(raw_value).strip().lower()
    match = re.search(r"(\d+(?:\.\d+)?)", text)
    if not match:
        return None

    value = float(match.group(1))
    if "week" in text:
        return int(value * 7)
    if "month" in text:
        return int(value * 30)
    return int(value)


def _item_confidence(item, results_section: dict) -> float:
    quotes = list(item.quotes.all())
    source_count = sum(1 for quote in quotes if quote.source_url)
    score = 0.3
    if item.material_spec or results_section.get("material"):
        score += 0.2
    if results_section.get("summary"):
        score += 0.15
    score += min(0.25, len(quotes) * 0.08)
    score += min(0.1, source_count * 0.05)
    return round(min(score, 0.95), 2)


def _flag_text(flag: bool) -> str:
    return "Flagged" if flag else "OK"


def _set_widths(sheet, widths: dict[str, int]) -> None:
    for column, width in widths.items():
        sheet.column_dimensions[column].width = width


def _style_sheet(sheet) -> None:
    for row in sheet.iter_rows():
        for cell in row:
            cell.border = THIN_BORDER
            if cell.row == 1:
                cell.fill = HEADER_FILL
                cell.font = HEADER_FONT
                cell.alignment = Alignment(horizontal="center", vertical="center")
            else:
                if cell.font.color is None and not cell.font.bold:
                    cell.font = BODY_FONT
                cell.alignment = Alignment(vertical="top", wrap_text=True)


def _append_summary_sheet(workbook, run, items) -> None:
    sheet = workbook.active
    sheet.title = "BOM Summary"
    # Same columns as the results table in the app. Price is what one listing
    # costs (a whole spool/bottle for print material); cost per part and the
    # extended cost (whole packs to buy) are live formulas off it.
    headers = [
        "#",
        "Part Name",
        "Part Number",
        "Material",
        "Qty",
        "Best Supplier",
        "Price",
        "Parts per Pack",
        "Best Cost / Part",
        "Extended Cost",
        "Lead Time (days)",
        "Status",
        "Buy / Contact Link",
    ]
    sheet.append(headers)

    for idx, item in enumerate(items, start=1):
        quote = best_quote(item)
        row = sheet.max_row + 1
        sheet.append(
            [
                idx,
                item.part_name,
                item.part_number,
                item.material_spec,
                item.quantity,
                quote.supplier_name if quote else "No quotes captured",
                float(quote.unit_price) if quote else None,
                pack_size(quote) if quote else None,
                f"=G{row}/H{row}" if quote else None,
                f"=ROUNDUP(E{row}/H{row},0)*G{row}" if quote else None,
                quote.lead_time_days if quote else "",
                item.status,
                "",
            ]
        )
        if quote:
            _link_cell(sheet[f"M{row}"], quote.source_url)

    total_row = max(2, sheet.max_row + 1)
    sheet[f"I{total_row}"] = "Total"
    sheet[f"I{total_row}"].font = TITLE_FONT
    end_row = max(2, total_row - 1)
    sheet[f"J{total_row}"] = f"=SUM(J2:J{end_row})"
    sheet.freeze_panes = "A2"

    for row in range(2, total_row + 1):
        sheet[f"G{row}"].number_format = MONEY
        sheet[f"I{row}"].number_format = PER_PART_MONEY
        sheet[f"J{row}"].number_format = MONEY

    _set_widths(
        sheet,
        {
            "A": 6,
            "B": 28,
            "C": 18,
            "D": 24,
            "E": 8,
            "F": 30,
            "G": 12,
            "H": 14,
            "I": 16,
            "J": 15,
            "K": 16,
            "L": 14,
            "M": 50,
        },
    )
    _style_sheet(sheet)


def _append_supplier_sheet(workbook, run, items) -> None:
    """One section per part, laid out like the app's expanded supplier comparison.

    Quotes are sorted cheapest per part first; the best one is highlighted green
    and the longest lead time amber.
    """
    sheet = workbook.create_sheet("Supplier Comparison")
    headers = [
        "Supplier",
        "AVL",
        "Price",
        "Parts per Pack",
        "Per Part",
        "MOQ",
        "Lead Time (days)",
        "Tooling Cost",
        "Notes",
        "Buy / Contact Link",
    ]
    sheet.append(headers)
    last_col = "J"

    for item in items:
        section_row = sheet.max_row + 1
        title = item.part_name
        if item.part_number:
            title += f" ({item.part_number})"
        title += f" · Qty {item.quantity}"
        summary = (run.results_json or {}).get(f"item_{item.id}", {}).get("summary", "")
        if summary:
            title += f" — {summary}"
        sheet.append([title])
        sheet.merge_cells(f"A{section_row}:{last_col}{section_row}")
        sheet[f"A{section_row}"].font = TITLE_FONT
        for cell in sheet[section_row]:
            cell.fill = SECTION_FILL

        item_quotes = sorted(item.quotes.all(), key=lambda quote: (per_part(quote), quote.lead_time_days))
        if not item_quotes:
            sheet.append(["No supplier quotes captured for this part."])
            continue

        longest_lead = max(quote.lead_time_days for quote in item_quotes)
        for position, quote in enumerate(item_quotes):
            row = sheet.max_row + 1
            sheet.append(
                [
                    quote.supplier_name,
                    "AVL" if quote.is_avl else "Non-AVL",
                    float(quote.unit_price),
                    pack_size(quote),
                    f"=C{row}/D{row}",
                    quote.moq,
                    quote.lead_time_days,
                    float(quote.tooling_cost),
                    quote.notes,
                    "",
                ]
            )
            _link_cell(sheet[f"J{row}"], quote.source_url)
            sheet[f"C{row}"].number_format = MONEY
            sheet[f"E{row}"].number_format = PER_PART_MONEY
            sheet[f"H{row}"].number_format = MONEY
            if position == 0:
                sheet[f"E{row}"].fill = GREEN_FILL
            if len(item_quotes) > 1 and quote.lead_time_days == longest_lead:
                sheet[f"G{row}"].fill = AMBER_FILL
            if not quote.is_avl:
                sheet[f"B{row}"].fill = FLAG_FILL

    sheet.freeze_panes = "A2"
    _set_widths(
        sheet,
        {
            "A": 40,
            "B": 10,
            "C": 12,
            "D": 14,
            "E": 12,
            "F": 8,
            "G": 16,
            "H": 13,
            "I": 70,
            "J": 50,
        },
    )
    _style_sheet(sheet)


def _append_inputs_sheet(workbook, run) -> None:
    sheet = workbook.create_sheet("Assumptions & Inputs")
    headers = ["Section", "Input", "Entered / Assumed Value", "Derived / Formula", "Notes"]
    sheet.append(headers)

    tracked_keys = [
        ("production_volume", run.inputs_json.get("production_volume", "")),
        ("timeline", run.inputs_json.get("timeline", "")),
        ("budget", run.inputs_json.get("budget", "")),
        ("exchange_rates", run.inputs_json.get("exchange_rates", run.inputs_json.get("exchange_rate", ""))),
        ("shipping_assumptions", run.inputs_json.get("shipping_assumptions", "")),
    ]
    seen = {key for key, _ in tracked_keys}
    for key, value in sorted(run.inputs_json.items()):
        if key not in seen:
            tracked_keys.append((key, value))

    row_lookup = {}
    for key, value in tracked_keys:
        row = sheet.max_row + 1
        row_lookup[key] = row
        sheet.append(["User Input", key.replace("_", " ").title(), _stringify(value), "", ""])

    standards = [
        ("Industry Standard", "Domestic handling uplift", "1.08", "", "Hardcoded default multiplier"),
        ("Industry Standard", "International shipping uplift", "1.15", "", "Hardcoded default multiplier"),
        ("Industry Standard", "FX fallback", "1.00", "", "Assume USD baseline if rate not provided"),
        ("Industry Standard", "Tooling amortization batches", "100", "", "Used for worksheet context only"),
    ]
    for standard in standards:
        sheet.append(list(standard))
        current_row = sheet.max_row
        for cell in sheet[current_row]:
            cell.font = BLUE_FONT

    production_row = row_lookup.get("production_volume")
    timeline_row = row_lookup.get("timeline")
    budget_row = row_lookup.get("budget")
    exchange_row = row_lookup.get("exchange_rates")
    shipping_row = row_lookup.get("shipping_assumptions")

    derived_rows = [
        (
            "Derived",
            "Volume upper bound",
            "",
            (
                f'=IF(C{production_row}="1–10 units",10,'
                f'IF(C{production_row}="50–100 units",100,'
                f'IF(C{production_row}="500–1 000 units",1000,'
                f'IF(C{production_row}="1 000+ units",1000,""))))'
                if production_row
                else ""
            ),
            "Formula-driven interpretation of the selected production band",
        ),
        (
            "Derived",
            "Timeline days",
            "",
            f'=IFERROR(VALUE(LEFT(C{timeline_row},FIND(" ",C{timeline_row}&" ")-1)), "")' if timeline_row else "",
            "Formula extracts the first numeric timeline value when provided",
        ),
        (
            "Derived",
            "Budget numeric",
            "",
            f'=IFERROR(VALUE(SUBSTITUTE(SUBSTITUTE(C{budget_row},"$",""),",","")), "")' if budget_row else "",
            "Formula removes currency symbols and commas",
        ),
        (
            "Derived",
            "FX multiplier in use",
            "",
            f'=IF(C{exchange_row}="",1,C{exchange_row})' if exchange_row else '=1',
            "Defaults to 1 when no exchange rate was supplied",
        ),
        (
            "Derived",
            "Shipping assumption in use",
            "",
            f'=IF(C{shipping_row}="",1.15,C{shipping_row})' if shipping_row else '=1.15',
            "Falls back to the hardcoded international shipping uplift",
        ),
    ]
    for derived in derived_rows:
        sheet.append(list(derived))
        current_row = sheet.max_row
        sheet[f"D{current_row}"].font = BODY_FONT

    sheet.freeze_panes = "A2"
    _set_widths(sheet, {"A": 18, "B": 28, "C": 24, "D": 24, "E": 36})
    _style_sheet(sheet)

    for row in range(2, sheet.max_row + 1):
        if sheet[f"A{row}"].value == "Industry Standard":
            for cell in sheet[row]:
                cell.font = BLUE_FONT


def _append_research_log_sheet(workbook, run, items) -> None:
    sheet = workbook.create_sheet("Research Log")
    headers = ["Timestamp", "Part", "Entry Type", "Detail", "Source URL", "Confidence", "Notes"]
    sheet.append(headers)

    item_map = {item.id: item for item in items}
    for entry in run.research_log or []:
        item_id = entry.get("item_id")
        item = item_map.get(item_id) if item_id else None
        results_section = (run.results_json or {}).get(f"item_{item_id}", {}) if item_id else {}
        confidence = _item_confidence(item, results_section) if item else ""
        sheet.append(
            [
                entry.get("ts", ""),
                item.part_name if item else entry.get("part_name", ""),
                entry.get("type", ""),
                entry.get("message", ""),
                entry.get("source_url", ""),
                confidence,
                entry.get("query", "") or entry.get("source", ""),
            ]
        )

    for item in items:
        results_section = (run.results_json or {}).get(f"item_{item.id}", {})
        confidence = _item_confidence(item, results_section)
        sheet.append(
            [
                run.completed_at.isoformat() if run.completed_at else "",
                item.part_name,
                "line_item_confidence",
                results_section.get("summary", "Research summary captured"),
                "",
                confidence,
                "Confidence inferred from material coverage, quote count, and source coverage",
            ]
        )
        for quote in item.quotes.all():
            sheet.append(
                [
                    run.completed_at.isoformat() if run.completed_at else "",
                    item.part_name,
                    "data_point",
                    _quote_summary(quote),
                    quote.source_url,
                    confidence,
                    quote.notes,
                ]
            )

    sheet.freeze_panes = "A2"
    _set_widths(sheet, {"A": 14, "B": 26, "C": 18, "D": 46, "E": 42, "F": 12, "G": 40})
    _style_sheet(sheet)


def _append_risk_sheet(workbook, run, items) -> None:
    sheet = workbook.create_sheet("Risk Matrix")
    headers = [
        "Part Name",
        "Part Number",
        "Single-Source",
        "Long Lead Time",
        "Geographic Concentration",
        "Deadline Risk",
        "Summary",
    ]
    sheet.append(headers)

    deadline_days = _timeline_days(run.inputs_json.get("timeline"))

    for item in items:
        results_section = (run.results_json or {}).get(f"item_{item.id}", {})
        quotes = list(item.quotes.all())
        best_lead = min((quote.lead_time_days for quote in quotes), default=None)
        risk_flags = set(results_section.get("risk_flags", []))
        deadline_risk = bool(deadline_days and best_lead and best_lead > deadline_days)
        row = [
            item.part_name,
            item.part_number,
            _flag_text("single-source" in risk_flags),
            _flag_text("long-lead-time" in risk_flags),
            _flag_text("geographic-concentration" in risk_flags),
            _flag_text(deadline_risk),
            results_section.get("risk_summary", ""),
        ]
        sheet.append(row)
        current_row = sheet.max_row
        for column in ("C", "D", "E", "F"):
            if sheet[f"{column}{current_row}"].value == "Flagged":
                sheet[f"{column}{current_row}"].fill = FLAG_FILL

    sheet.freeze_panes = "A2"
    _set_widths(sheet, {"A": 28, "B": 18, "C": 16, "D": 16, "E": 24, "F": 16, "G": 44})
    _style_sheet(sheet)


def build_bom_workbook(run):
    workbook = Workbook(write_only=False)
    workbook.remove(workbook.active)
    workbook.create_sheet("BOM Summary")

    items = list(run.line_items.prefetch_related("quotes").all())
    _append_summary_sheet(workbook, run, items)
    _append_supplier_sheet(workbook, run, items)
    _append_inputs_sheet(workbook, run)
    _append_research_log_sheet(workbook, run, items)
    _append_risk_sheet(workbook, run, items)
    return workbook


def render_bom_workbook(run) -> bytes:
    workbook = build_bom_workbook(run)
    buffer = io.BytesIO()
    workbook.save(buffer)
    workbook.close()
    return buffer.getvalue()


def upload_bom_workbook(run, key: str | None = None) -> str:
    workbook_bytes = render_bom_workbook(run)
    key = key or f"bom-reports/{run.project_id}/run-{run.id}/bom-research-run-{run.id}.xlsx"
    upload_bytes_to_s3(
        workbook_bytes,
        key,
        content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )
    return key
