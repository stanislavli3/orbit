"""Organization foundation: a shared Library for members, nothing else shared yet."""

import pytest
from django.contrib.auth.models import User

from accounts.models import Membership, Organization, library_owner_ids
from assistant.rag import find_library_docs
from bom_agent.models import LibraryDocument


def _doc(owner, name, doc_type="avl"):
    return LibraryDocument.objects.create(
        workspace_owner=owner, original_name=name, doc_type=doc_type,
        s3_key=f"library/{owner.pk}/{name}", file_size=1,
    )


@pytest.fixture
def org(db, user, other_user):
    acme = Organization.objects.create(name="Acme Manufacturing")
    Membership.objects.create(user=user, organization=acme, role="owner")
    Membership.objects.create(user=other_user, organization=acme)
    return acme


@pytest.mark.django_db
def test_user_without_org_only_reads_own_library(user, other_user):
    _doc(user, "mine.xlsx")
    _doc(other_user, "theirs.xlsx")
    assert library_owner_ids(user) == [user.pk]
    assert [d.original_name for d in find_library_docs(user, doc_types=["avl"])] == ["mine.xlsx"]


@pytest.mark.django_db
def test_org_members_share_the_supplier_list(org, user, other_user):
    outsider = User.objects.create_user(username="outsider", password="x")
    _doc(other_user, "acme_avl.xlsx")
    _doc(outsider, "not_acme.xlsx")
    assert set(library_owner_ids(user)) == {user.pk, other_user.pk}
    assert [d.original_name for d in find_library_docs(user, doc_types=["avl"])] == ["acme_avl.xlsx"]


@pytest.mark.django_db
def test_library_list_shows_org_docs_but_delete_stays_owner_only(org, auth_client, other_user):
    shared = _doc(other_user, "acme_avl.xlsx")
    names = [d["original_name"] for d in auth_client.get("/api/library/documents/").json()]
    assert names == ["acme_avl.xlsx"]
    assert auth_client.delete(f"/api/library/documents/{shared.pk}/").status_code == 404
    assert LibraryDocument.objects.filter(pk=shared.pk).exists()


@pytest.mark.django_db
def test_me_reports_organization(org, auth_client, other_user):
    assert auth_client.get("/api/auth/me/").json()["organization"] == {
        "id": org.id, "name": "Acme Manufacturing", "role": "owner"}
    Membership.objects.filter(user=other_user).delete()
    from rest_framework.test import APIClient
    c = APIClient()
    c.force_authenticate(other_user)
    assert c.get("/api/auth/me/").json()["organization"] is None
