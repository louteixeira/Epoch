from django.urls import include, path

from .apps import all_modules
from .views import ModulesView

# Each module's own urls.py, mounted under /api/ beside the core's
urlpatterns = [path("modules/", ModulesView.as_view(), name="modules")] + [
    path("", include(f"{module.name}.urls")) for module in all_modules()
]
