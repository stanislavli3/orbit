"""A finished BOM run pre-fills empty parts-list fields as suggestions. No network."""

from decimal import Decimal
from unittest.mock import patch

import pytest
from django.utils import timezone

from bom_agent.models import Bom, BomLineItem, BomResearchRun, BomRow, SupplierQuote
from bom_agent.run_suggestions import apply_run
from bom_agent.tasks import build_bom
from files_api.models import UploadedFile
from files_api.test_stl import BOX, binary_stl
from projects.models import Project

RESULTS = {"material": "PLA filament (FDM) — user-selected process", "material_standard": "ASTM D6400"}


@pytest.fixture
def project(db, user):
    return Project.objects.create(name="Prints", owner=user)


@pytest.fixture
def stl(project, user):
    data = binary_stl(BOX)
    return UploadedFile.objects.create(project=project, uploaded_by=user, original_name="stand.stl",
                                       file_type="stl", s3_key="projects/1/stand.stl", file_size=len(data)), data


def finished_run(project, user, file, part_name="stand (3D-printed part: 40 x 20 x 10 mm)", **results):
    run = BomResearchRun.objects.create(project=project, created_by=user, status="completed",
                                        completed_at=timezone.now())
    item = BomLineItem.objects.create(run=run, file=file, part_name=part_name)
    run.results_json = {f"item_{item.pk}": {**RESULTS, **results}}
    run.save(update_fields=["results_json"])
    quote = dict(moq=1, lead_time_days=5, is_cots=True)
    SupplierQuote.objects.create(line_item=item, supplier_name="Filamatrix PLA 1kg (USA-made)",
                                 unit_price="18.74", parts_per_pack=500, landed_cost_usd="20.00", **quote)
    SupplierQuote.objects.create(line_item=item, supplier_name="Resin Co 1kg", unit_price="30.00",
                                 parts_per_pack=300, landed_cost_usd="30.00", **quote)
    return run


def test_run_fills_only_empty_fields_and_tags_them(project, user, stl):
    file, data = stl
    bom = build_bom(file, data)
    row = bom.rows.get()
    BomRow.objects.filter(pk=row.pk).update(spec="Engineer spec", process="",
                                            sources={**row.sources, "spec": "edited by eng"})

    assert apply_run(finished_run(project, user, file)) == 1
    row.refresh_from_db()
    assert row.material == "PLA filament (FDM)"
    assert row.spec == "Engineer spec"  # engineer's value is kept
    assert (row.purchase_unit, row.parts_per_unit) == ("Filamatrix PLA 1kg", 500)  # cheapest per part ($20 landed ÷ 500)
    assert row.entered_price == Decimal("0.04") and "Filamatrix" in row.entered_price_note
    assert row.process == "" and row.quantity == 1  # the run is weak on these: untouched
    assert row.sources["material"].startswith("suggested by BOM run #")
    assert row.sources["spec"] == "edited by eng"


def test_new_parts_list_picks_up_an_earlier_run(project, user, stl):
    file, data = stl
    finished_run(project, user, file, material_standard="none")
    row = build_bom(file, data).rows.get()
    assert row.material == "PLA filament (FDM)" and row.spec == ""  # "none" is no standard
    assert row.sources["purchase_unit"].startswith("suggested")


def test_approved_lists_and_unmatched_rows_are_left_alone(project, user, stl):
    file, _ = stl
    approved = Bom.objects.create(project=project, source_file=file, status="approved")
    BomRow.objects.create(bom=approved, line_no=1, part_number="stand")
    review = Bom.objects.create(project=project, source_file=file, status="needs_review")
    for n, pn in enumerate(("bracket", "cover"), start=1):
        BomRow.objects.create(bom=review, line_no=n, part_number=pn)
    assert apply_run(finished_run(project, user, file)) == 0  # newest list has no "stand" row
    assert not BomRow.objects.exclude(material="").exists()


def test_pack_and_price_follow_the_material_already_on_the_row(project, user, stl):
    file, data = stl
    row = build_bom(file, data).rows.get()
    BomRow.objects.filter(pk=row.pk).update(material="Resin")
    apply_run(finished_run(project, user, file))
    row.refresh_from_db()
    assert row.material == "Resin"
    assert (row.purchase_unit, row.entered_price) == ("Resin Co 1kg", Decimal("0.10"))  # not the cheaper PLA


def test_sub_cent_price_is_not_suggested(project, user, stl):
    file, data = stl
    run = finished_run(project, user, file)
    SupplierQuote.objects.filter(line_item__run=run).update(landed_cost_usd="1.00")  # $1 a pack of 500
    row = build_bom(file, data).rows.get()
    assert row.entered_price is None and row.parts_per_unit is not None


@patch("bom_agent.excel_export.upload_bom_workbook", return_value="")
@patch("assistant.rag.find_library_docs", return_value=[])
def test_completed_pipeline_fills_the_parts_list(_docs, _excel, project, user, stl):
    from bom_agent.research_pipeline import run_bom_research

    file, data = stl
    row = build_bom(file, data).rows.get()
    run = finished_run(project, user, file)
    BomResearchRun.objects.filter(pk=run.pk).update(status="researching")
    BomLineItem.objects.filter(run=run).update(status="sourced")  # nothing left to research
    run_bom_research(run.pk)
    row.refresh_from_db()
    assert row.material == "PLA filament (FDM)"

