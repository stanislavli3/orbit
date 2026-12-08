"""Project sourcing context, STL line items and the per-part search cap. No network."""

from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest

from bom_agent import research_pipeline
from bom_agent.models import BomLineItem, BomResearchRun
from files_api.models import ExtractionResult, UploadedFile
from files_api.stl import parse_stl
from files_api.test_stl import BOX, binary_stl
from projects.models import Project

CONTEXT = "Printing on a Prusa MK4 with PETG. Prefer the Prusa store, no AliExpress."


@pytest.fixture
def project(db, user):
    return Project.objects.create(name="Desk parts", owner=user, sourcing_context=CONTEXT)


def test_project_sourcing_context_round_trips(auth_client, project):
    r = auth_client.patch(f"/api/projects/{project.id}/", {"sourcing_context": "Resin, Elegoo Saturn"}, format="json")
    assert r.status_code == 200 and r.json()["sourcing_context"] == "Resin, Elegoo Saturn"
    project.refresh_from_db()
    assert project.sourcing_context == "Resin, Elegoo Saturn"


def test_search_tool_is_dropped_after_the_cap():
    names = lambda tools: [t.get("name") for t in tools]  # noqa: E731
    assert "web_search" in names(research_pipeline._tools_for(0))
    assert "web_search" in names(research_pipeline._tools_for(research_pipeline.MAX_SEARCHES_PER_PART - 1))
    capped = names(research_pipeline._tools_for(research_pipeline.MAX_SEARCHES_PER_PART))
    assert "web_search" not in capped and "record_supplier_quote" in capped


def test_replayed_search_results_keep_encrypted_content():
    """The API 400s on a replayed web_search_result without encrypted_content."""
    results = [{"type": "web_search_result", "title": f"t{i}", "url": f"https://x.example/{i}",
                "encrypted_content": f"enc{i}", "page_age": None} for i in range(5)]
    block = SimpleNamespace(model_dump=lambda: {"type": "web_search_tool_result", "tool_use_id": "srvtoolu_1",
                                                "content": [dict(r) for r in results]})
    [out] = research_pipeline._compact_response_content([block])
    assert out["content"] == results[:3]


def _response(searches=0):
    usage = SimpleNamespace(input_tokens=10, output_tokens=5, cache_creation_input_tokens=0,
                            cache_read_input_tokens=0,
                            server_tool_use=SimpleNamespace(web_search_requests=searches))
    return SimpleNamespace(stop_reason="end_turn", content=[SimpleNamespace(type="text", text="done")],
                           usage=usage, model="claude-haiku-5-5")


def test_agent_prompt_carries_context_and_stl_instructions(project, user, monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test")
    run = BomResearchRun.objects.create(project=project, created_by=user)
    item = BomLineItem.objects.create(run=run, part_name="stand (3D-printed part: 40 x 20 x 10 mm)")
    fake = MagicMock()
    fake.messages.create.return_value = _response()
    with patch.object(research_pipeline, "_client", return_value=fake):
        research_pipeline._research_item(item, run, [], "", [], [], "")
    first = fake.messages.create.call_args_list[0].kwargs
    assert CONTEXT in first["system"]
    assert "## 3D-printed parts" in first["system"]
    assert first["model"] == "claude-haiku-5-5"
    assert first["thinking"] == {"type": "disabled"}


@pytest.mark.django_db
def test_research_run_names_stl_line_items_from_the_mesh(auth_client, project, user):
    data = binary_stl(BOX)
    f = UploadedFile.objects.create(project=project, uploaded_by=user, original_name="phone_stand.stl",
                                    file_type="stl", s3_key="projects/1/phone_stand.stl",
                                    file_size=len(data), status="processed")
    ExtractionResult.objects.create(file=f, result_json=parse_stl(data))
    r = auth_client.post("/api/bom/runs/", {"project_id": project.id}, format="json")
    assert r.status_code == 201, r.content
    [name] = BomLineItem.objects.filter(run_id=r.json()["id"]).values_list("part_name", flat=True)
    assert name.startswith("phone_stand (3D-printed part: 40 x 20 x 10 mm")
    assert "PLA filament" in name and "mL resin" in name
