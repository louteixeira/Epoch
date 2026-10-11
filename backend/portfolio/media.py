"""
Uploaded and imported files (pictures, slicer files) are only served to people
who are logged in. A browser can't send the login token with an <img>, so the
API hands out links that carry their own signature and expiry instead, the way
cloud storage does with presigned links. A link nobody was given doesn't work.
"""
import time

from django.conf import settings
from django.core.exceptions import PermissionDenied
from django.core.files.storage import FileSystemStorage
from django.core.signing import Signer
from django.utils.crypto import constant_time_compare
from django.views.static import serve

# A link works for one to two of these. It stays the same for a whole one, so
# browsers can keep the file instead of downloading it on every page load
LINK_LIFETIME_SECONDS = 24 * 60 * 60


def _signature(name, expires):
    return Signer(salt="portfolio.media").signature(f"{name}:{expires}")


class SignedMediaStorage(FileSystemStorage):
    """Where media files are kept; every link it gives out is signed."""

    def url(self, name):
        expires = (int(time.time()) // LINK_LIFETIME_SECONDS + 2) * LINK_LIFETIME_SECONDS
        name = name.replace("\\", "/")
        return f"{super().url(name)}?expires={expires}&signature={_signature(name, expires)}"


def serve_media(request, path):
    """Serves a media file to whoever holds a signed link to it that hasn't expired."""
    expires = request.GET.get("expires", "")
    signature = request.GET.get("signature", "")
    if not (
        expires.isdecimal()
        and int(expires) > time.time()
        and constant_time_compare(signature, _signature(path, expires))
    ):
        raise PermissionDenied
    response = serve(request, path, document_root=settings.MEDIA_ROOT)
    response["Cache-Control"] = f"private, max-age={LINK_LIFETIME_SECONDS}"
    return response
