import pytest
from django.contrib.auth.models import User
from rest_framework.test import APIClient


@pytest.fixture(autouse=True)
def _no_https_redirect(settings):
    """Tests run with DEBUG off, which turns on the production HTTPS redirect."""
    settings.SECURE_SSL_REDIRECT = False


@pytest.fixture(autouse=True)
def _no_real_claude(monkeypatch):
    """Tests never call Claude. settings loads backend/.env, so a developer's real
    ANTHROPIC_API_KEY would otherwise make tests spend money and flake on model
    output. Tests that need a key set a fake one and mock the client."""
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)


@pytest.fixture
def api_client():
    return APIClient()


@pytest.fixture
def user(db):
    return User.objects.create_user(
        username="testuser", email="test@example.com", password="x"
    )


@pytest.fixture
def other_user(db):
    return User.objects.create_user(
        username="otheruser", email="other@example.com", password="x"
    )


@pytest.fixture
def auth_client(api_client, user):
    """Authenticated client — bypasses Clerk JWT; tests business logic only."""
    api_client.force_authenticate(user=user)
    return api_client
