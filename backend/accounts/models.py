"""Organizations (enterprise accounts): the foundation.

An organization groups users of one company. For now it shares the Library
(supplier lists / AVL, material specs, compliance docs) with every member, so
sourcing for any member uses the company's approved suppliers. Files, BOMs,
parts and quotes stay per-user until full org sharing lands.

Orgs and memberships are created by staff in Django admin. ``clerk_org_id`` is
there to link a Clerk Organization later, so sign-up can create these rows.
"""

from django.contrib.auth.models import User
from django.db import models


class Organization(models.Model):
    name = models.CharField(max_length=200)
    clerk_org_id = models.CharField(max_length=100, blank=True, default="", db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return self.name


class Membership(models.Model):
    ROLE_CHOICES = [("owner", "Owner"), ("member", "Member")]

    # One organization per user for now (the usual enterprise-account shape).
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="membership")
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name="memberships")
    role = models.CharField(max_length=20, choices=ROLE_CHOICES, default="member")
    joined_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.user} in {self.organization} ({self.role})"


def library_owner_ids(user) -> list[int]:
    """Users whose Library this user's sourcing can read: themselves, plus every
    member of their organization if they belong to one."""
    org_id = Membership.objects.filter(user=user).values_list("organization_id", flat=True).first()
    if org_id is None:
        return [user.pk]
    return list(Membership.objects.filter(organization_id=org_id).values_list("user_id", flat=True))
