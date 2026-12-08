"""SCRUM-31 (explicit COTS status) and SCRUM-32 (RFQ spec sheets)."""

from importlib import import_module

import pytest
from django.apps import apps as django_apps

from bom_agent.models import Bom, BomLineItem, BomResearchRun, BomRow, RfqDraft, SupplierQuote
from bom_agent.research_pipeline import _handle_record_supplier_quote
from projects.models import Project


@pytest.fixture
def project(db, user):
    return Project.objects.create(name="P", owner=user)


@pytest.fixture
def item(project, user):
    run = BomResearchRun.objects.create(project=project, created_by=user)
    return BomLineItem.objects.create(run=run, part_name="Bracket")


def make_quote(item, **kw):
    defaults = dict(supplier_name="Acme", unit_price="1.00", moq=1, lead_time_days=5)
    return SupplierQuote.objects.create(line_item=item, **{**defaults, **kw})


# ── SCRUM-31 ─────────────────────────────────────────────────────────────────

def test_backfill_uses_tooling_cost_and_marks_quotes_inferred(item):
    commodity = make_quote(item, tooling_cost=0, is_cots=False)
    machined = make_quote(item, tooling_cost=250, is_cots=True)
    migration = import_module("bom_agent.migrations.0012_supplierquote_is_cots_and_rfq_draft")
    migration.backfill_cots(django_apps, None)

    commodity.refresh_from_db()
    machined.refresh_from_db()
    assert (commodity.is_cots, commodity.is_cots_source) == (True, "backfill")
    assert (machined.is_cots, machined.is_cots_source) == (False, "backfill")


def test_agent_sets_cots_explicitly_even_with_tooling_cost(item):
    inputs = dict(supplier_name="Fastenal", unit_price=0.1, moq=100, lead_time_days=3,
                  tooling_cost=50, landed_cost_usd=0.12, is_avl=True, is_cots=True, country="USA")
    _handle_record_supplier_quote(item, item.run, inputs)
    quote = item.quotes.get()
    assert (quote.is_cots, quote.is_cots_source) == (True, "agent")


@pytest.mark.parametrize("given, stored", [(100, 100), ("475", 475), (0, None), (-3, None), ("lots", None), (None, None)])
def test_agent_records_parts_per_pack_for_print_material(auth_client, item, given, stored):
    """A resin bottle's price is per pack; parts_per_pack lets the UI show cost per part."""
    inputs = dict(supplier_name="Elegoo", unit_price=50, moq=1, lead_time_days=5, tooling_cost=0,
                  landed_cost_usd=50, is_avl=False, is_cots=True, country="USA", parts_per_pack=given)
    _handle_record_supplier_quote(item, item.run, inputs)
    assert item.quotes.get().parts_per_pack == stored
    quote = auth_client.get(f"/api/bom/runs/{item.run.pk}/").json()["line_items"][0]["quotes"][0]
    assert quote["parts_per_pack"] == stored


def test_human_override_via_patch(auth_client, item):
    quote = make_quote(item, tooling_cost=0, is_cots=True)
    response = auth_client.patch(f"/api/bom/quotes/{quote.pk}/", {"is_cots": False}, format="json")
    assert response.status_code == 200
    assert response.json()["is_cots"] is False and response.json()["is_cots_source"] == "human"
    # The source can't be forged by the client.
    auth_client.patch(f"/api/bom/quotes/{quote.pk}/", {"is_cots_source": "agent"}, format="json")
    quote.refresh_from_db()
    assert quote.is_cots_source == "human"


def test_other_users_cannot_override_quotes(api_client, other_user, item):
    quote = make_quote(item)
    api_client.force_authenticate(other_user)
    assert api_client.patch(f"/api/bom/quotes/{quote.pk}/", {"is_cots": True}, format="json").status_code == 404


# ── SCRUM-32 ─────────────────────────────────────────────────────────────────

@pytest.fixture
def row(project):
    bom = Bom.objects.create(project=project, status="approved")
    return BomRow.objects.create(bom=bom, line_no=1, part_number="ORB-1042",
                                 description="Mounting bracket", material="6061-T6",
                                 process="machined", quantity=4)


def test_draft_rfq_copies_row_and_flags_missing_fields(auth_client, row):
    response = auth_client.post(f"/api/bom/structured/{row.bom_id}/rows/{row.pk}/rfq/")
    assert response.status_code == 201
    data = response.json()
    assert data["status"] == "draft"
    assert (data["part_number"], data["material"], data["quantity"]) == ("ORB-1042", "6061-T6", 4)
    assert data["part_context"] == "Mounting bracket"
    # Never invented: blank size, tolerance and due date become explicit assumptions.
    assert data["tolerance"] == "" and data["due_date"] is None
    assumptions = " ".join(data["assumptions"])
    for label in ("Blank / stock size", "Tolerance", "Quote due date"):
        assert label in assumptions
    assert "Material" not in assumptions
    assert all("assumption — confirm" in a for a in data["assumptions"])


def test_rfq_is_editable_and_exports_printable_html(auth_client, row):
    rfq_id = auth_client.post(f"/api/bom/structured/{row.bom_id}/rows/{row.pk}/rfq/").json()["id"]
    response = auth_client.patch(f"/api/bom/rfqs/{rfq_id}/", {
        "tolerance": "±0.05 mm", "blank_size": "50 x 30 x 10 mm", "due_date": "2026-12-01",
    }, format="json")
    assert response.status_code == 200
    assert response.json()["assumptions"] == []

    html = auth_client.get(f"/api/bom/rfqs/{rfq_id}/export/")
    assert html.status_code == 200 and html["Content-Type"].startswith("text/html")
    body = html.content.decode()
    assert "±0.05 mm" in body and "6061-T6" in body and "2026" in body
    assert "Assumption — confirm" not in body


def test_export_marks_missing_fields(auth_client, row):
    rfq = RfqDraft.objects.create(bom_row=row, created_by=row.bom.project.owner, part_number="X")
    body = auth_client.get(f"/api/bom/rfqs/{rfq.pk}/export/").content.decode()
    assert "Assumption — confirm" in body and "Tolerance: not stated" in body


def test_other_users_cannot_draft_or_read_rfqs(api_client, other_user, row, user):
    rfq = RfqDraft.objects.create(bom_row=row, created_by=user)
    api_client.force_authenticate(other_user)
    assert api_client.post(f"/api/bom/structured/{row.bom_id}/rows/{row.pk}/rfq/").status_code == 404
    assert api_client.get(f"/api/bom/rfqs/{rfq.pk}/").status_code == 404


# ── Engineer → buyer: approved parts list drives research and RFQs ──────────

def test_rfq_needs_an_approved_parts_list(auth_client, row):
    Bom.objects.filter(pk=row.bom_id).update(status="needs_review")
    response = auth_client.post(f"/api/bom/structured/{row.bom_id}/rows/{row.pk}/rfq/")
    assert response.status_code == 400
    assert "Approve the parts list first" in response.json()["detail"]


def test_research_run_from_bom_seeds_one_line_per_validated_row(auth_client, row):
    response = auth_client.post("/api/bom/runs/", {"bom_id": row.bom_id}, format="json")
    assert response.status_code == 201
    data = response.json()
    assert data["bom"] == row.bom_id
    [line] = data["line_items"]
    assert (line["bom_row"], line["part_number"], line["quantity"]) == (row.pk, "ORB-1042", 4)
    assert line["part_name"] == "Mounting bracket" and line["material_spec"] == "6061-T6"
    assert auth_client.get(f"/api/bom/structured/{row.bom_id}/").json()["latest_run_id"] == data["id"]


def test_research_run_from_unapproved_or_foreign_bom_is_refused(api_client, auth_client, other_user, row):
    Bom.objects.filter(pk=row.bom_id).update(status="needs_review")
    assert auth_client.post("/api/bom/runs/", {"bom_id": row.bom_id}, format="json").status_code == 400
    Bom.objects.filter(pk=row.bom_id).update(status="approved")
    api_client.force_authenticate(other_user)
    assert api_client.post("/api/bom/runs/", {"bom_id": row.bom_id}, format="json").status_code == 404


def test_rfq_is_addressed_to_the_best_researched_supplier_without_leaking_price(auth_client, row):
    run_id = auth_client.post("/api/bom/runs/", {"bom_id": row.bom_id}, format="json").json()["id"]
    item = BomLineItem.objects.get(run_id=run_id)
    make_quote(item, supplier_name="Pricey", unit_price="9.00")
    make_quote(item, supplier_name="Bulk", unit_price="20.00", parts_per_pack=10,
               source_url="https://example.com/bulk")

    data = auth_client.post(f"/api/bom/structured/{row.bom_id}/rows/{row.pk}/rfq/").json()
    assert data["supplier_name"] == "Bulk"  # $2.00/part beats $9.00
    assert data["research"]["per_part"] == "2.0000"
    assert data["research"]["source_url"] == "https://example.com/bulk"
    assert "20.00" not in data["notes"]  # the researched price isn't sent to the supplier


def test_rfq_without_research_leaves_supplier_blank(auth_client, row):
    data = auth_client.post(f"/api/bom/structured/{row.bom_id}/rows/{row.pk}/rfq/").json()
    assert data["supplier_name"] == "" and data["research"] is None


# ── Yield: build quantity × qty per product ÷ parts per pack ──────────────────

def test_to_buy_rounds_up_packs_for_the_whole_build(auth_client, row):
    # 2 minis per robot, 50 robots, one resin bottle prints 40 minis -> 100 needed, 3 bottles.
    assert auth_client.patch(f"/api/bom/structured/{row.bom_id}/", {"build_quantity": 50}, format="json").status_code == 200
    res = auth_client.patch(
        f"/api/bom/structured/{row.bom_id}/rows/{row.pk}/",
        {"quantity": 2, "purchase_unit": "bottle of resin", "parts_per_unit": 40},
        format="json",
    )
    assert res.status_code == 200
    data = res.json()
    assert (data["total_needed"], data["units_to_buy"], data["purchase_unit"]) == (100, 3, "bottle of resin")

    # Blank "makes" means one each: buy exactly what's needed.
    data = auth_client.patch(
        f"/api/bom/structured/{row.bom_id}/rows/{row.pk}/", {"parts_per_unit": None}, format="json"
    ).json()
    assert (data["total_needed"], data["units_to_buy"]) == (100, 100)


def test_build_quantity_and_yield_must_be_positive(auth_client, row):
    url = f"/api/bom/structured/{row.bom_id}/"
    assert auth_client.patch(url, {"build_quantity": 0}, format="json").status_code == 400
    assert auth_client.patch(url, {"build_quantity": "many"}, format="json").status_code == 400
    assert auth_client.patch(f"{url}rows/{row.pk}/", {"parts_per_unit": 0}, format="json").status_code == 400


def test_research_and_rfq_use_the_whole_build_and_the_engineers_yield(auth_client, row):
    from bom_agent.research_pipeline import _yield_line

    Bom.objects.filter(pk=row.bom_id).update(build_quantity=10)
    BomRow.objects.filter(pk=row.pk).update(purchase_unit="pack of 25", parts_per_unit=25)
    run = auth_client.post("/api/bom/runs/", {"bom_id": row.bom_id}, format="json").json()
    assert run["line_items"][0]["quantity"] == 40  # 4 per product × 10 products
    line = BomLineItem.objects.get(run_id=run["id"])
    assert "one pack of 25 makes 25" in _yield_line(line) and "parts_per_pack = 25" in _yield_line(line)

    rfq = auth_client.post(f"/api/bom/structured/{row.bom_id}/rows/{row.pk}/rfq/").json()
    assert rfq["quantity"] == 40


def test_research_questions_take_a_typed_material_and_skip_compliance(auth_client, project):
    run = BomResearchRun.objects.create(project=project, created_by=project.owner)
    BomLineItem.objects.create(run=run, part_name="Mini figure", material_spec="", quantity=1)
    questions = auth_client.get(f"/api/bom/runs/{run.pk}/questions/").json()["questions"]
    assert "compliance" not in {q["id"] for q in questions}
    [material] = [q for q in questions if q["id"].startswith("material_file_")]
    assert material["allow_other"] is True and "SLA resin (3D print)" in material["options"]

    # A typed material that isn't one of the options is applied as-is.
    auth_client.patch(f"/api/bom/runs/{run.pk}/inputs/", {"answers": {material["id"]: "Tough resin, grey"}}, format="json")
    assert BomLineItem.objects.get(run=run).material_spec == "Tough resin, grey"
