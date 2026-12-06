from django.urls import path, include
from rest_framework.routers import DefaultRouter
from rest_framework_simplejwt.views import (
    TokenObtainPairView,
    TokenRefreshView,
)
from .views import (
    PrinterViewSet,
    PrintViewSet,
    PrintCategoryViewSet,
    PrintJobViewSet,
    PrintJobArtifactViewSet,
    SpoolViewSet,
    RegisterView,
    RegistrationStatusView,
    UserListCreateView,
    UserView,
    SiteSettingsView,
    DiscoverPrintersView,
    MaterialsView,
    EstimateViewSet,
    HealthView,
    PlannedPrintViewSet,
)


router = DefaultRouter()
router.register(r"printers", PrinterViewSet)
router.register(r"prints", PrintViewSet)
router.register(r"print-categories", PrintCategoryViewSet)
router.register(r"print-jobs", PrintJobViewSet)
router.register(r"print-job-artifacts", PrintJobArtifactViewSet)
router.register(r"spools", SpoolViewSet)
router.register(r"estimates", EstimateViewSet)
router.register(r"planned-prints", PlannedPrintViewSet)

urlpatterns = [
    path("health/", HealthView.as_view(), name="health"),
    path("auth/login/", TokenObtainPairView.as_view(), name="token_obtain_pair"),
    path("auth/login/refresh/", TokenRefreshView.as_view(), name="token_refresh"),
    path("auth/register/", RegisterView.as_view(), name="auth_register"),
    path("auth/registration-status/", RegistrationStatusView.as_view(), name="auth_registration_status"),
    path("auth/user/", UserView.as_view(), name="auth_user"),
    path("settings/", SiteSettingsView.as_view(), name="site_settings"),
    path("users/", UserListCreateView.as_view(), name="users"),
    path("discover-printers/", DiscoverPrintersView.as_view(), name="discover_printers"),
    path("materials/", MaterialsView.as_view(), name="materials"),
    path("", include(router.urls)),
]
