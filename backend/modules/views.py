from rest_framework import status
from rest_framework.permissions import SAFE_METHODS, IsAdminUser, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .apps import all_modules
from .models import ModuleSetting
from .registry import describe


class ModulesView(APIView):
    """GET: every module and whether it's on (anyone signed in; the UI shows only those on).
    PATCH {"id": ..., "enabled": ...}: an admin switches one."""

    def get_permissions(self):
        return [IsAuthenticated()] if self.request.method in SAFE_METHODS else [IsAdminUser()]

    def get(self, request):
        return Response(describe())

    def patch(self, request):
        module_id = request.data.get("id")
        enabled = request.data.get("enabled")
        if not isinstance(module_id, str) or module_id not in {m.id for m in all_modules()} or not isinstance(enabled, bool):
            return Response({"detail": "Unknown module or missing enabled."}, status=status.HTTP_400_BAD_REQUEST)
        ModuleSetting.objects.update_or_create(module=module_id, defaults={"enabled": enabled})
        return Response(describe())
