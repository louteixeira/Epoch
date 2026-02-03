from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import (
    PrinterViewSet,
    PrintViewSet,
    PrintCategoryViewSet,
    PrintJobViewSet,
    PrintJobArtifactViewSet,
    SpoolViewSet,
)


router = DefaultRouter()
router.register(r"printers", PrinterViewSet)
router.register(r"prints", PrintViewSet)
router.register(r"print-categories", PrintCategoryViewSet)
router.register(r"print-jobs", PrintJobViewSet)
router.register(r"print-job-artifacts", PrintJobArtifactViewSet)
router.register(r"spools", SpoolViewSet)

urlpatterns = [
    path("", include(router.urls)),
]
