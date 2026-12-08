import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from unittest import TestCase
from unittest.mock import MagicMock, patch

from django.contrib.auth.models import User
from rest_framework.test import APITestCase

from zeroconf import ServiceStateChange

from .discovery import candidate_subnets, find_by_mdns, probe_for_moonraker


def fake_server(responses):
    """Serve `responses` ({path: (content_type, body)}) on a free localhost port."""

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            content_type, body = responses.get(self.path, ("text/plain", "not found"))
            self.send_response(200 if self.path in responses else 404)
            self.send_header("Content-Type", content_type)
            self.end_headers()
            self.wfile.write(body.encode())

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


MOONRAKER = {
    "/server/info": ("application/json", json.dumps({"result": {"klippy_state": "ready"}})),
    "/printer/info": ("application/json", json.dumps({"result": {"hostname": "voron"}})),
}


class ProbeTests(TestCase):
    def test_finds_moonraker_and_uses_its_hostname(self):
        server = fake_server(MOONRAKER)
        self.addCleanup(server.shutdown)
        port = server.server_address[1]
        self.assertEqual(
            probe_for_moonraker(["127.0.0.1"], ports=(port,)),
            [{"name": "voron", "host": "127.0.0.1", "port": port, "type": "moonraker"}],
        )

    def test_ignores_other_web_servers(self):
        server = fake_server({"/server/info": ("text/html", "<html>router login</html>")})
        self.addCleanup(server.shutdown)
        self.assertEqual(probe_for_moonraker(["127.0.0.1"], ports=(server.server_address[1],)), [])

    def test_ignores_closed_ports(self):
        server = fake_server(MOONRAKER)
        port = server.server_address[1]
        server.shutdown()
        server.server_close()
        self.assertEqual(probe_for_moonraker(["127.0.0.1"], ports=(port,)), [])

    def test_one_entry_per_host_preferring_first_port(self):
        servers = [fake_server(MOONRAKER), fake_server(MOONRAKER)]
        for s in servers:
            self.addCleanup(s.shutdown)
        first, second = (s.server_address[1] for s in servers)
        found = probe_for_moonraker(["127.0.0.1"], ports=(first, second))
        self.assertEqual([f["port"] for f in found], [first])


class CandidateSubnetTests(TestCase):
    def request(self, host):
        return MagicMock(get_host=lambda: host)

    def networks(self, host, env=None):
        with patch.dict("os.environ", {"DISCOVERY_SUBNET": env} if env else {}, clear=False):
            return [str(n) for n in candidate_subnets(self.request(host))]

    def test_env_setting_wins(self):
        self.assertEqual(self.networks("192.168.1.5:8000", env="10.0.0.0/24, 192.168.7.0/24"),
                         ["10.0.0.0/24", "192.168.7.0/24"])

    def test_env_setting_rejects_huge_public_and_invalid_ranges(self):
        self.assertEqual(self.networks("localhost", env="10.0.0.0/8,8.8.8.0/24,nonsense"), [])

    def test_uses_subnet_of_address_the_app_was_opened_with(self):
        self.assertEqual(self.networks("192.168.1.50:8000"), ["192.168.1.0/24"])

    def test_public_host_header_is_never_scanned(self):
        with patch("portfolio.discovery._local_ipv4", return_value=None):
            self.assertEqual(self.networks("8.8.8.8"), [])

    def test_falls_back_to_this_machines_subnet(self):
        with patch("portfolio.discovery._local_ipv4", return_value="192.168.1.134"):
            self.assertEqual(self.networks("localhost:8000"), ["192.168.1.0/24"])


class FakeZeroconf:
    """Stands in for the network: `services` maps (type, instance name) to (ip, port)."""

    services = {}

    def get_service_info(self, service_type, name):
        if (service_type, name) not in self.services:
            return None
        host, port = self.services[(service_type, name)]
        return MagicMock(port=port, parsed_addresses=lambda version=None: [host])

    def close(self):
        pass


class FakeBrowser:
    def __init__(self, zc, types, handlers):
        for (service_type, name) in zc.services:
            if service_type in types:
                handlers[0](zeroconf=zc, service_type=service_type, name=name,
                            state_change=ServiceStateChange.Added)


class MdnsTests(TestCase):
    def find(self, services, vendor_moonraker=()):
        """Run find_by_mdns on a fake network; `vendor_moonraker` are the hosts
        that really answer as Moonraker when verified."""
        FakeZeroconf.services = services
        types = tuple({t for (t, _) in services})
        def probe(hosts):
            return [
                {"name": "Creality Hi-0810", "host": h, "port": 7125, "type": "moonraker"}
                for h in hosts if h in vendor_moonraker
            ]

        with patch("portfolio.discovery.Zeroconf", FakeZeroconf),                 patch("portfolio.discovery.ServiceBrowser", FakeBrowser),                 patch("portfolio.discovery.ZeroconfServiceTypes.find", return_value=types),                 patch("portfolio.discovery.probe_for_moonraker", side_effect=probe):
            return find_by_mdns()

    def test_standard_moonraker_announcement(self):
        found = self.find({("_moonraker._tcp.local.", "voron._moonraker._tcp.local."): ("192.168.1.20", 7125)})
        self.assertEqual(found, [{"name": "voron", "host": "192.168.1.20", "port": 7125, "type": "moonraker"}])

    def test_vendor_announcement_is_verified_against_moonraker(self):
        services = {("_Creality-123._udp.local.", "Creality._Creality-123._udp.local."): ("192.168.1.101", 5353)}
        self.assertEqual(
            self.find(services, vendor_moonraker=["192.168.1.101"]),
            [{"name": "Creality Hi-0810", "host": "192.168.1.101", "port": 7125, "type": "moonraker"}],
        )

    def test_vendor_announcement_without_moonraker_is_dropped(self):
        services = {("_Creality-123._udp.local.", "Creality._Creality-123._udp.local."): ("192.168.1.101", 5353)}
        self.assertEqual(self.find(services), [])

    def test_unrelated_devices_are_ignored(self):
        self.assertEqual(self.find({("_airplay._tcp.local.", "tv._airplay._tcp.local."): ("192.168.1.9", 7000)}), [])

    def test_same_printer_announced_both_ways_appears_once(self):
        services = {
            ("_moonraker._tcp.local.", "hi._moonraker._tcp.local."): ("192.168.1.101", 7125),
            ("_Creality-123._udp.local.", "Creality._Creality-123._udp.local."): ("192.168.1.101", 5353),
        }
        self.assertEqual(len(self.find(services, vendor_moonraker=["192.168.1.101"])), 1)


class DiscoverEndpointTests(APITestCase):
    found = {"name": "voron", "host": "192.168.1.101", "port": 7125, "type": "moonraker"}

    def setUp(self):
        self.client.force_authenticate(User.objects.create_user("owner", password="a-long-Passphrase-42"))

    def test_mdns_results_skip_the_subnet_scan(self):
        with patch("portfolio.views.find_by_mdns", return_value=[self.found]),                 patch("portfolio.views.scan_subnets") as scan:
            response = self.client.get("/api/discover-printers/")
        self.assertEqual(response.json(), {"printers": [self.found]})
        scan.assert_not_called()

    def test_falls_back_to_subnet_scan_when_mdns_finds_nothing(self):
        with patch("portfolio.views.find_by_mdns", return_value=[]),                 patch("portfolio.views.scan_subnets", return_value=[self.found]):
            response = self.client.get("/api/discover-printers/")
        self.assertEqual(response.json(), {"printers": [self.found]})
