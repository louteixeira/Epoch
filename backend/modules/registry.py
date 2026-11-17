from django.http import Http404
from rest_framework.permissions import BasePermission

from .apps import all_modules
from .models import ModuleSetting


def is_enabled(module_id):
    module = next((m for m in all_modules() if m.id == module_id), None)
    if module is None:
        return False
    setting = ModuleSetting.objects.filter(module=module_id).first()
    return setting.enabled if setting else module.on_by_default


def describe():
    """Every module with whether it's on, in the order INSTALLED_APPS lists them."""
    saved = dict(ModuleSetting.objects.values_list("module", "enabled"))
    return [
        {"id": m.id, "name": m.verbose_name, "description": m.description, "enabled": saved.get(m.id, m.on_by_default)}
        for m in all_modules()
    ]


def ModuleEnabled(module_id):
    """A permission for a module's views: while the module is off they answer 404, as if
    they weren't there."""

    class Enabled(BasePermission):
        def has_permission(self, request, view):
            if not is_enabled(module_id):
                raise Http404
            return True

    return Enabled
