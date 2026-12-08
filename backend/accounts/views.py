from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import permissions

from .models import Membership


class MeView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        membership = Membership.objects.select_related("organization").filter(user=request.user).first()
        return Response(
            {
                "id": request.user.id,
                "username": request.user.username,
                "email": request.user.email,
                "organization": {
                    "id": membership.organization_id,
                    "name": membership.organization.name,
                    "role": membership.role,
                } if membership else None,
            }
        )
