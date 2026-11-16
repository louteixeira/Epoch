import base64
import json
from unittest.mock import MagicMock, patch

from django.contrib.auth.models import User
from django.test import SimpleTestCase
from rest_framework.test import APITestCase

from .models import Printer
from .printer_live import find_camera, parse_live, without_mdns

MOONRAKER = "http://10.0.0.3:7125"
CREALITY = "http://10.0.0.3:8000/call/webrtc_local"


def reply(json_body=None, ok=True, content_type="text/html", text=""):
    response = MagicMock(ok=ok, headers={"Content-Type": content_type}, text=text)
    response.json.return_value = json_body
    response.raise_for_status.side_effect = None if ok else Exception("bad status")
    return response


def printer_answering(routes):
    """A fake requests.get: the first route whose key is in the URL answers, others refuse."""
    import requests

    def get(url, **kwargs):
        for part, response in routes.items():
            if part in url:
                return response
        raise requests.ConnectionError(url)
    return get


class ParseLiveTests(SimpleTestCase):
    def test_reads_progress_layers_and_time_left(self):
        live = parse_live({
            "print_stats": {"state": "printing", "filename": "benchy.gcode", "print_duration": 1800,
                            "info": {"current_layer": 40, "total_layer": 160}},
            "display_status": {"progress": 0.25},
        })
        self.assertEqual(live["state"], "printing")
        self.assertEqual((live["layer"], live["total_layers"]), (40, 160))
        self.assertEqual(live["remaining_seconds"], 5400)

    def test_no_time_left_before_any_progress(self):
        live = parse_live({"print_stats": {"state": "printing", "print_duration": 30}, "display_status": {"progress": 0}})
        self.assertIsNone(live["remaining_seconds"])


class FindCameraTests(SimpleTestCase):
    def test_typed_address_wins(self):
        self.assertEqual(find_camera(MOONRAKER, " http://cam.local/stream "), {"kind": "mjpeg", "url": "http://cam.local/stream", "source": "typed"})
        self.assertEqual(find_camera(MOONRAKER, CREALITY)["kind"], "creality")

    def test_moonraker_listed_mjpeg_camera_resolved_against_the_web_interface(self):
        webcams = {"result": {"webcams": [{"enabled": True, "service": "mjpegstreamer", "stream_url": "/webcam/?action=stream"}]}}
        with patch("portfolio.printer_live.requests.get", side_effect=printer_answering({"webcams/list": reply(webcams)})):
            self.assertEqual(find_camera(MOONRAKER), {"kind": "mjpeg", "url": "http://10.0.0.3/webcam/?action=stream", "source": "moonraker"})

    def test_creality_webrtc_when_moonraker_lists_none(self):
        # What a Creality Hi answered: no webcams, 8080 closed, 8000 open
        routes = {"webcams/list": reply({"result": {"webcams": []}}), ":8000/": reply()}
        with patch("portfolio.printer_live.requests.get", side_effect=printer_answering(routes)):
            self.assertEqual(find_camera(MOONRAKER), {"kind": "creality", "url": CREALITY, "source": "found"})

    def test_mjpg_streamer_default_port(self):
        routes = {"webcams/list": reply({"result": {"webcams": []}}), ":8080/": reply(content_type="image/jpeg")}
        with patch("portfolio.printer_live.requests.get", side_effect=printer_answering(routes)):
            self.assertEqual(find_camera(MOONRAKER), {"kind": "mjpeg", "url": "http://10.0.0.3:8080/?action=stream", "source": "found"})

    def test_none_found(self):
        with patch("portfolio.printer_live.requests.get", side_effect=printer_answering({})):
            self.assertEqual(find_camera(MOONRAKER), {"kind": None, "url": None, "source": None})


class LiveApiTests(APITestCase):
    def setUp(self):
        self.client.force_authenticate(User.objects.create_user("lou", password="x"))
        self.printer = Printer.objects.create(name="Hi", brand="Creality", model="Hi", moonraker_host="10.0.0.3")

    def test_live_when_printer_is_off(self):
        with patch("portfolio.printer_live.requests.get", side_effect=printer_answering({})):
            response = self.client.get(f"/api/printers/{self.printer.id}/live/")
        self.assertEqual(response.json(), {"connected": False})

    def test_offer_is_relayed_to_this_printers_creality_camera(self):
        answer = base64.b64encode(json.dumps({"type": "answer", "sdp": "v=0 answer"}).encode()).decode()
        routes = {"webcams/list": reply({"result": {"webcams": []}}), ":8000/": reply()}
        with patch("portfolio.printer_live.requests.get", side_effect=printer_answering(routes)), \
                patch("portfolio.printer_live.requests.post", return_value=reply(text=answer)) as post:
            response = self.client.post(f"/api/printers/{self.printer.id}/camera/offer/", {"url": CREALITY, "sdp": "v=0 offer"}, format="json")
        self.assertEqual(response.json(), {"sdp": "v=0 answer"})
        sent = json.loads(base64.b64decode(post.call_args.kwargs["data"]))
        self.assertEqual(sent, {"type": "offer", "sdp": "v=0 offer"})

    def test_offer_gives_the_camera_no_mdns_names(self):
        # Creality's camera never finished the handshake with a browser's .local candidate
        offer = ("v=0\r\na=candidate:1 1 udp 2113937151 a498fa18-970e-40f8-b8d5-b2e5439d5e47.local 34913 typ host\r\n"
                 "a=candidate:2 1 udp 1677729535 203.0.113.4 34913 typ srflx raddr 0.0.0.0 rport 0\r\n")
        self.assertEqual(without_mdns(offer),
                         "v=0\r\na=candidate:1 1 udp 2113937151 0.0.0.0 34913 typ host\r\n"
                         "a=candidate:2 1 udp 1677729535 203.0.113.4 34913 typ srflx raddr 0.0.0.0 rport 0\r\n")

    def test_offer_refuses_other_addresses(self):
        routes = {"webcams/list": reply({"result": {"webcams": []}}), ":8000/": reply()}
        with patch("portfolio.printer_live.requests.get", side_effect=printer_answering(routes)), \
                patch("portfolio.printer_live.requests.post") as post:
            response = self.client.post(f"/api/printers/{self.printer.id}/camera/offer/",
                                        {"url": "http://10.0.0.9:8000/call/webrtc_local", "sdp": "v=0"}, format="json")
        self.assertEqual(response.status_code, 400)
        post.assert_not_called()
