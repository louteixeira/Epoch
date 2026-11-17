"""
URL configuration for epoch_project project.

The `urlpatterns` list routes URLs to views. For more information please see:
    https://docs.djangoproject.com/en/6.0/topics/http/urls/
Examples:
Function views
    1. Add an import:  from my_app import views
    2. Add a URL to urlpatterns:  path('', views.home, name='home')
Class-based views
    1. Add an import:  from other_app.views import Home
    2. Add a URL to urlpatterns:  path('', Home.as_view(), name='home')
Including another URLconf
    1. Import the include() function: from django.urls import include, path
    2. Add a URL to urlpatterns:  path('blog/', include('blog.urls'))
"""

from django.conf import settings
from django.contrib import admin
from django.http import FileResponse, Http404
from django.urls import path, include, re_path

from portfolio.media import serve_media

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/", include("modules.urls")),
    path("api/", include("portfolio.urls")),
    # Served explicitly (not just under DEBUG): in Docker there's no other
    # web server in front of Django to hand these off to, so printer photos,
    # print images and job artifacts would 404 without this. Only signed
    # links from the API are honoured (see portfolio/media.py).
    re_path(r"^media/(?P<path>.*)$", serve_media),
]


def frontend_index(request, *args, **kwargs):
    """Serve the built SPA's index.html for any path this urlconf hasn't
    otherwise matched, so a hard refresh or a direct link to a client-side
    route (e.g. /settings) still loads the app instead of 404ing."""
    index_path = settings.FRONTEND_DIST / "index.html"
    if not index_path.exists():
        raise Http404
    return FileResponse(open(index_path, "rb"))


if settings.FRONTEND_DIST.exists():
    # Must stay last: it matches everything not already matched above.
    urlpatterns += [re_path(r"^.*$", frontend_index)]
