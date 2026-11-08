"""
Reads a MakerWorld model from its link: name, designer, cover picture, and the
print profile's plates with the filament each uses, so a planned print gets an
estimate without downloading anything.

MakerWorld has no public API. Its pages sit behind a bot check, but the JSON
its own site loads them from (/api/v1/design-service/design/<id>) answers
without signing in. It isn't documented and can change, so every failure here
is a MakerWorldError, and the caller keeps the link without the details.
"""
import re

import requests

API_URL = "https://makerworld.com/api/v1/design-service/design/{id}"
TIMEOUT_SECONDS = 10
# The cover at card size instead of the full few-MB upload
COVER_SIZE = "?x-oss-process=image/resize,w_640"
MAX_COVER_BYTES = 5 * 1024 * 1024

# makerworld.com/en/models/1021213-audi-r8-keychain#profileId-207861327
MODEL_LINK = re.compile(r"^https?://(?:www\.)?makerworld\.com/(?:[a-z]{2}(?:-[a-z]{2,4})?/)?models/(\d+)", re.I)
PROFILE = re.compile(r"profileId-(\d+)")


class MakerWorldError(Exception):
    pass


def model_id(url):
    """The model's number in a MakerWorld link, or None for any other link."""
    match = MODEL_LINK.match(url.strip())
    return match.group(1) if match else None


def _get(url, **kwargs):
    try:
        response = requests.get(url, timeout=TIMEOUT_SECONDS, headers={"User-Agent": "Epoch"}, **kwargs)
    except requests.RequestException as e:
        raise MakerWorldError(f"MakerWorld couldn't be reached: {e}")
    if response.status_code != 200:
        raise MakerWorldError(f"MakerWorld answered {response.status_code}.")
    return response


def _profile(design, url):
    """The print profile the link points at, or the model's default one."""
    instances = design.get("instances") or []
    wanted = PROFILE.search(url)
    wanted = int(wanted.group(1)) if wanted else design.get("defaultInstanceId")
    for match in (
        lambda i: i.get("profileId") == wanted or i.get("id") == wanted,
        lambda i: i.get("isDefault"),
        lambda i: True,
    ):
        found = next((i for i in instances if match(i)), None)
        if found:
            return found
    return None


def _plates(profile):
    """Its plates as gcode_meta reads them from a sliced file."""
    plates = []
    raw = ((profile or {}).get("extention") or {}).get("modelInfo", {}).get("plates") or []
    for plate in raw:
        filaments = [
            {
                "slot": int(f["id"]),
                "type": f.get("type") or None,
                "color": (f.get("color") or "")[:7] or None,
                "grams": float(f.get("usedG") or 0),
            }
            for f in plate.get("filaments") or []
        ]
        plates.append({
            "index": int(plate.get("index") or len(plates) + 1),
            "print_time_seconds": int(plate.get("prediction") or 0) or None,
            "filaments": filaments,
        })
    return plates


def fetch_model(url):
    """{name, designer, cover_url, plates} for a MakerWorld link; plates may be empty."""
    design_id = model_id(url)
    if not design_id:
        raise MakerWorldError("This isn't a link to a MakerWorld model.")
    try:
        design = _get(API_URL.format(id=design_id)).json()
        name = design["title"]
        if not isinstance(name, str) or not name.strip():
            raise TypeError
    except (ValueError, KeyError, TypeError):
        raise MakerWorldError("MakerWorld sent something Epoch couldn't read.")
    try:
        plates = _plates(_profile(design, url))
    except (ValueError, KeyError, TypeError, AttributeError):
        plates = []
    return {
        "name": name,
        "designer": ((design.get("designCreator") or {}).get("name") or "")[:100],
        "cover_url": design.get("coverUrl") or "",
        "plates": plates,
    }


def fetch_cover(cover_url):
    """The cover picture's bytes, or None when it can't be had."""
    if not isinstance(cover_url, str) or not cover_url.startswith("https://"):
        return None
    resize = COVER_SIZE if "?" not in cover_url else "&" + COVER_SIZE[1:]
    try:
        response = _get(cover_url + resize, stream=True, allow_redirects=False)
        content = b""
        for chunk in response.iter_content(64 * 1024):
            content += chunk
            if len(content) > MAX_COVER_BYTES:
                return None
    except (MakerWorldError, requests.RequestException):
        return None
    return content or None
