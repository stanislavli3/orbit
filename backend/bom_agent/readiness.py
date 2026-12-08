"""What an engineer must fill in before a parts list can go to purchasing.

A buyer can't source a line without knowing what it is, how many, what it's
made of and how it's made. Bought-in parts (fasteners, COTS) need no material.
"""

from .models import Bom, BomRow

# field -> the prompt shown next to an empty cell
REQUIRED_LABELS = {
    "description": "Add a part name or part number",
    "quantity": "Set the quantity",
    "material": "Add material",
    "process": "Add process",
}


def missing_fields(row: BomRow) -> list[str]:
    missing = []
    if not (row.description or row.part_number).strip():
        missing.append("description")
    if not row.quantity or row.quantity < 1:
        missing.append("quantity")
    if not row.material.strip() and row.process.strip().lower() != "purchased":
        missing.append("material")
    if not row.process.strip():
        missing.append("process")
    return missing


def bom_missing(bom: Bom) -> dict[int, list[str]]:
    """row id -> missing fields, only for incomplete rows."""
    return {r.pk: m for r in bom.rows.all() if (m := missing_fields(r))}
