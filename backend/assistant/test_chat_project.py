"""Ask Orbit chat scoped to a chosen project. Claude is always mocked."""

from types import SimpleNamespace
from unittest import mock

import pytest

from assistant.models import ChatSession
from files_api.embeddings import generate_embedding
from files_api.models import FileEmbedding, UploadedFile
from projects.models import Project


def _file(project, user, name, text):
    f = UploadedFile.objects.create(project=project, uploaded_by=user, original_name=name,
                                    description=text, file_type="stl", s3_key=name, file_size=1)
    FileEmbedding.objects.create(file=f, embedding_json=generate_embedding(text))
    return f


@pytest.fixture
def projects(user):
    cup = Project.objects.create(name="Pen cup", owner=user, sourcing_context="Prusa MK4, PLA, Amazon only")
    rover = Project.objects.create(name="Rover", owner=user)
    _file(cup, user, "desk_pen_cup.stl", "printed pen cup filament")
    _file(rover, user, "rover_bracket.stl", "printed rover bracket filament")
    return SimpleNamespace(cup=cup, rover=rover)


@pytest.fixture
def claude(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test")
    fake = mock.MagicMock()
    fake.messages.create.return_value = SimpleNamespace(
        content=[SimpleNamespace(type="text", text="ok")], usage=None)
    with mock.patch("assistant.views.anthropic.Anthropic", return_value=fake):
        yield fake


def _chat(client, **body):
    res = client.post("/api/assistant/chat/", {"message": "how much filament?", **body}, format="json")
    return res, res.json()


def _system(claude):
    return claude.messages.create.call_args.kwargs["system"]


def test_chat_scopes_files_and_context_to_the_chosen_project(auth_client, projects, claude):
    res, body = _chat(auth_client, project_id=projects.cup.id)
    assert res.status_code == 200
    assert [s["name"] for s in body["source_files"]] == ["desk_pen_cup.stl"]
    assert "Prusa MK4, PLA, Amazon only" in _system(claude)
    assert ChatSession.objects.get(session_id=body["session_id"]).project == projects.cup


def test_chat_without_project_searches_everything(auth_client, projects, claude):
    _, body = _chat(auth_client, project_id=None)
    assert {s["name"] for s in body["source_files"]} == {"desk_pen_cup.stl", "rover_bracket.stl"}
    assert "Prusa MK4" not in _system(claude)


def test_switching_project_mid_conversation_updates_the_session(auth_client, projects, claude):
    _, first = _chat(auth_client, project_id=projects.cup.id)
    _, second = _chat(auth_client, session_id=first["session_id"], project_id=projects.rover.id)
    assert second["session_id"] == first["session_id"]
    assert [s["name"] for s in second["source_files"]] == ["rover_bracket.stl"]
    assert ChatSession.objects.get(session_id=first["session_id"]).project == projects.rover

    _, third = _chat(auth_client, session_id=first["session_id"], project_id=None)
    assert len(third["source_files"]) == 2
    assert ChatSession.objects.get(session_id=first["session_id"]).project is None


def test_omitting_project_id_keeps_the_sessions_project(auth_client, projects, claude):
    _, first = _chat(auth_client, project_id=projects.cup.id)
    _, second = _chat(auth_client, session_id=first["session_id"])
    assert [s["name"] for s in second["source_files"]] == ["desk_pen_cup.stl"]
    assert "Prusa MK4" in _system(claude)


def test_cannot_chat_about_someone_elses_project(api_client, other_user, projects, claude):
    api_client.force_authenticate(other_user)
    res, _ = _chat(api_client, project_id=projects.cup.id)
    assert res.status_code == 404


def test_session_messages_return_the_project(auth_client, projects, claude):
    _, body = _chat(auth_client, project_id=projects.cup.id)
    data = auth_client.get(f"/api/assistant/sessions/{body['session_id']}/messages/").json()
    assert data["project_id"] == projects.cup.id and data["project_name"] == "Pen cup"
    assert [m["role"] for m in data["messages"]] == ["user", "assistant"]
