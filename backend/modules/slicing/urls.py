from django.urls import path

from .views import LearnProfileView, SliceEstimateView, SlicingSetupView

urlpatterns = [
    path("slicing/", SlicingSetupView.as_view(), name="slicing_setup"),
    path("printers/<int:pk>/slicing-profile/", LearnProfileView.as_view(), name="slicing_learn_profile"),
    path("estimates/<int:pk>/slice/", SliceEstimateView.as_view(), name="slicing_slice_estimate"),
]
