"""
Where a printer's camera is, probed only while someone is looking. Nothing here touches
the database.

Cameras come in two kinds Epoch can play:
- "mjpeg": a multipart JPEG stream (mjpg-streamer, crowsnest, OctoPrint), shown as an <img>;
- "creality": Creality OS's WebRTC service on port 8000, which answers an SDP offer posted
  to /call/webrtc_local as base64-encoded JSON (the format go2rtc calls "creality").
"""
import base64
import json
import re
from urllib.parse import urljoin, urlsplit

import requests

CREALITY_PORT = 8000
CREALITY_SIGNAL = "/call/webrtc_local"
MJPEG_PORT = 8080
PROBE_TIMEOUT = (0.5, 2)


def _answers(url, expect=None):
    try:
        response = requests.get(url, timeout=PROBE_TIMEOUT, stream=True)
        response.close()
    except requests.RequestException:
        return False
    return response.ok and (expect is None or expect in response.headers.get("Content-Type", ""))


# source says how the camera was found, for Settings: "typed" in Settings, "moonraker"
# (listed by it), "found" (probed on the printer), or None when there's none
def _camera(kind, url, source=None):
    return {"kind": kind, "url": url, "source": source}


def kind_of(url):
    path = urlsplit(url).path
    return "creality" if path.rstrip("/") == CREALITY_SIGNAL else "mjpeg"


def creality_signal_url(moonraker_url, override=""):
    """The only address a WebRTC offer for this printer may go to."""
    if override.strip():
        return override.strip() if kind_of(override.strip()) == "creality" else None
    return f"http://{urlsplit(moonraker_url).hostname}:{CREALITY_PORT}{CREALITY_SIGNAL}"


def find_camera(moonraker_url, override=""):
    """Where to watch the printer: the address typed in Settings, else the first MJPEG
    camera Moonraker lists, else mjpg-streamer's default port, else Creality's WebRTC
    service. mjpg-streamer is checked first because its answer (a JPEG) is specific,
    while anything on port 8000 is taken for Creality's."""
    if override.strip():
        return _camera(kind_of(override.strip()), override.strip(), "typed")

    host = urlsplit(moonraker_url).hostname
    try:
        response = requests.get(f"{moonraker_url}/server/webcams/list", timeout=5)
        webcams = response.json()["result"]["webcams"] if response.ok else []
    except (requests.RequestException, ValueError, KeyError, TypeError):
        webcams = []
    for cam in webcams:
        if not cam.get("enabled", True) or not cam.get("stream_url"):
            continue
        if cam.get("service", "mjpegstreamer") not in ("mjpegstreamer", "mjpegstreamer-adaptive"):
            continue  # WebRTC services other than Creality's speak other protocols
        # Relative URLs are served by the web interface on port 80, not Moonraker
        return _camera("mjpeg", urljoin(f"http://{host}/", cam["stream_url"]), "moonraker")

    if _answers(f"http://{host}:{MJPEG_PORT}/?action=snapshot", "image/"):
        return _camera("mjpeg", f"http://{host}:{MJPEG_PORT}/?action=stream", "found")
    if _answers(f"http://{host}:{CREALITY_PORT}/"):
        return _camera("creality", creality_signal_url(moonraker_url), "found")
    return _camera(None, None)


# A candidate's address: the fifth field of "a=candidate:<foundation> <component> <transport>
# <priority> <address> <port> typ ..."
MDNS_CANDIDATE = re.compile(r"^(a=candidate:\S+ \S+ \S+ \S+ )\S+\.local ", re.MULTILINE)


def without_mdns(offer):
    """Browsers hide the page's own address behind a random <uuid>.local name, which
    Creality's camera can't resolve: it then connects but never finishes the encrypted
    handshake, so no video comes. With 0.0.0.0 in its place the camera answers the
    browser's connectivity checks instead, and learns its real address from them."""
    return MDNS_CANDIDATE.sub(r"\g<1>0.0.0.0 ", offer)


def creality_answer(signal_url, offer):
    """Sends the browser's SDP offer to the printer and returns its SDP answer. The printer
    sends no CORS headers, so the page can't ask it directly."""
    offer = without_mdns(offer)
    body = base64.b64encode(json.dumps({"type": "offer", "sdp": offer}).encode()).decode()
    response = requests.post(signal_url, data=body, headers={"Content-Type": "plain/text"}, timeout=10)
    response.raise_for_status()
    answer = json.loads(base64.b64decode(response.text))
    return answer["sdp"]
