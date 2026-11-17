from django.urls import path

from .views import CameraOfferView, CameraView

# The same addresses the camera had before it became a module
urlpatterns = [
    path("printers/<int:pk>/camera/", CameraView.as_view(), name="printer_camera"),
    path("printers/<int:pk>/camera/offer/", CameraOfferView.as_view(), name="printer_camera_offer"),
]
