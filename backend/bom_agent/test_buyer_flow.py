"""Buyer side: reuse engineering's run, draft-only RFQs, one-click status. No network."""

from decimal import Decimal
from unittest.mock import patch

import pytest

from bom_agent.models import Bom, BomLineItem, BomResearchRun, BomRow, RfqDraft, SupplierQuote
from files_api.models import UploadedFile
from part_history.models import Quote
from projects.models import Project


@pytest.fixture
def row(db, user):
    project = Project.objects.create(name="Prints", owner=user)
    file = UploadedFile.objects.create(project=project, uploaded_by=user, original_name="stand.stl",
                                       file_type="stl", s3_key="projects/1/stand.stl", file_size=1)
    bom = Bom.objects.create(project=project, source_file=file, status="approved")
    return BomRow.objects.create(bom=bom, line_no=1, part_number="stand", description="3D-printed part",
                                 material="Resin", process="3D printed", quantity=2)


@pytest.fixture
def engineering_run(row, user):
    """A project-wide run: its line knows the file, not the parts-list row."""
    run = BomResearchRun.objects.create(project=row.bom.project, created_by=user, status="completed")
    item = BomLineItem.objects.create(run=run, file=row.bom.source_file, part_name="stand (3D-printed part: 40 mm)")
    SupplierQuote.objects.create(line_item=item, supplier_name="Resin Co", unit_price="30.00", parts_per_pack=300,
                                 landed_cost_usd="0.10", moq=1, lead_time_days=5)
    return run


def test_buyer_sees_engineerings_run_and_its_supplier(auth_client, row, engineering_run):
    bom = auth_client.get(f"/api/bom/structured/{row.bom_id}/").json()
    assert bom["latest_run_id"] == engineering_run.pk

    rfq = auth_client.post(f"/api/bom/structured/{row.bom_id}/rows/{row.pk}/rfq/").json()
    assert rfq["supplier_name"] == "Resin Co" and rfq["research"]["supplier_name"] == "Resin Co"
    assert rfq["email_subject"].startswith("RFQ: stand")
    assert "Material: Resin" in rfq["email_body"] and "30.00" not in rfq["email_body"]  # target price stays private


def test_a_newer_buyer_run_wins(auth_client, row, engineering_run, user):
    newer = BomResearchRun.objects.create(project=row.bom.project, bom=row.bom, created_by=user, status="researching")
    assert auth_client.get(f"/api/bom/structured/{row.bom_id}/").json()["latest_run_id"] == newer.pk


def test_an_unstarted_buyer_run_does_not_hide_engineerings_results(auth_client, row, engineering_run, user):
    BomResearchRun.objects.create(project=row.bom.project, bom=row.bom, created_by=user, status="gathering_inputs")
    assert auth_client.get(f"/api/bom/structured/{row.bom_id}/").json()["latest_run_id"] == engineering_run.pk


def test_other_files_runs_are_not_shown(auth_client, row, user):
    other = UploadedFile.objects.create(project=row.bom.project, uploaded_by=user, original_name="cup.stl",
                                        file_type="stl", s3_key="projects/1/cup.stl", file_size=1)
    run = BomResearchRun.objects.create(project=row.bom.project, created_by=user)
    BomLineItem.objects.create(run=run, file=other, part_name="cup")
    assert auth_client.get(f"/api/bom/structured/{row.bom_id}/").json()["latest_run_id"] is None


def mark(client, rfq, **body):
    return client.post(f"/api/bom/rfqs/{rfq.pk}/mark/", body, format="json")


@pytest.fixture
def rfq(row, user):
    return RfqDraft.objects.create(bom_row=row, created_by=user, part_number="stand", supplier_name="Resin Co")


@patch("bom_agent.rfq_loop.send_gmail_message")
def test_requested_then_quote_received_without_any_email(gmail, auth_client, rfq):
    r = mark(auth_client, rfq, action="requested").json()
    assert r["status"] == "sent" and r["sent_at"] and r["row_sourcing_status"] == "rfq_sent"

    r = mark(auth_client, rfq, action="quoted", unit_price="27.50", lead_time_days=7, moq=1).json()
    assert r["status"] == "quoted" and r["row_sourcing_status"] == "sourced"
    quote = Quote.objects.get(pk=r["quote"])
    assert quote.unit_price == Decimal("27.50") and quote.lead_time_days == 7 and "logged by the buyer" in quote.source
    gmail.assert_not_called()


def test_quote_needs_a_price_and_status_rules_hold(auth_client, rfq):
    assert mark(auth_client, rfq, action="quoted").status_code == 400
    assert mark(auth_client, rfq, action="draft").status_code == 400  # nothing to undo yet
    assert mark(auth_client, rfq, action="sent_by_orbit").status_code == 400


def test_declined_and_undo(auth_client, rfq):
    mark(auth_client, rfq, action="requested")
    r = mark(auth_client, rfq, action="declined").json()
    assert r["status"] == "declined" and r["excluded_suppliers"] == ["Resin Co"] and r["row_sourcing_status"] == ""

    r = mark(auth_client, rfq, action="draft").json()
    assert r["status"] == "draft" and r["sent_at"] is None
    assert mark(auth_client, rfq, action="requested").json()["row_sourcing_status"] == "rfq_sent"
