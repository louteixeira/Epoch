"""Find Moonraker printers on the local network.

First choice is mDNS: instant and quiet, but it only sees printers that
announce themselves, and not at all from a container that can't see LAN
multicast. Fallback is probing the subnet, which works from anywhere because
plain outgoing TCP does: we ask every address "are you Moonraker?".
"""

import ipaddress
import logging
import os
import socket
import time
from concurrent.futures import ThreadPoolExecutor

import requests
from zeroconf import IPVersion, ServiceBrowser, ServiceStateChange, Zeroconf, ZeroconfServiceTypes

logger = logging.getLogger(__name__)

# Moonraker itself, then Mainsail/Fluidd's web server which proxies /server/ on 80
PROBE_PORTS = (7125, 80)
MAX_PREFIX_LEN = 22  # refuse to scan more than 1024 addresses

# Standard names Moonraker/OctoPrint announce themselves under
MDNS_SERVICE_TYPES = ("_moonraker._tcp.local.", "_octoprint._tcp.local.")
# Some firmware announces under its own per-device name instead, e.g.
# "_Creality-<id>._udp.local.". Those only tell us the printer's address.
VENDOR_SERVICE_PREFIXES = ("_creality",)
MDNS_WAIT = 1.5  # seconds


def _private_network(network):
    if network.prefixlen < MAX_PREFIX_LEN:
        logger.warning("Ignoring discovery subnet %s: larger than /%d", network, MAX_PREFIX_LEN)
        return None
    if not network.is_private or network.is_loopback:
        logger.warning("Ignoring discovery subnet %s: not a private LAN range", network)
        return None
    return network


def _local_ipv4():
    """This machine's LAN address (no packet is sent), or None if offline."""
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        sock.connect(("8.8.8.8", 80))
        return sock.getsockname()[0]
    except OSError:
        return None
    finally:
        sock.close()


def candidate_subnets(request):
    """Subnets to scan: DISCOVERY_SUBNET if set (needed in Docker's default
    network, where the container can't see the LAN), else the subnet of the
    address the app was opened with, else this machine's own."""
    configured = os.getenv("DISCOVERY_SUBNET", "")
    if configured.strip():
        networks = []
        for part in configured.split(","):
            try:
                networks.append(_private_network(ipaddress.ip_network(part.strip(), strict=False)))
            except ValueError:
                logger.warning("Ignoring invalid DISCOVERY_SUBNET entry %r", part)
        return [n for n in networks if n]

    for source in (request.get_host().split(":")[0], _local_ipv4()):
        try:
            address = ipaddress.ip_address(source)
        except (TypeError, ValueError):
            continue  # a hostname, or no address
        if address.version == 4 and not address.is_loopback:
            network = _private_network(ipaddress.ip_network(f"{address}/24", strict=False))
            if network:
                return [network]
    return []


def _probe(host, port):
    try:
        socket.create_connection((host, port), timeout=0.4).close()
    except OSError:
        return None
    try:
        response = requests.get(f"http://{host}:{port}/server/info", timeout=(0.5, 2))
        if not (response.ok and "klippy_state" in response.json().get("result", {})):
            return None
    except (requests.RequestException, ValueError, AttributeError):
        return None

    name = host
    try:
        info = requests.get(f"http://{host}:{port}/printer/info", timeout=(0.5, 2)).json()
        name = info["result"].get("hostname") or host
    except (requests.RequestException, ValueError, KeyError, AttributeError):
        pass
    return {"name": name, "host": host, "port": port, "type": "moonraker"}


def probe_for_moonraker(hosts, ports=PROBE_PORTS):
    """Return one entry per host that answers like Moonraker, preferring the
    earliest port in `ports` (so Mainsail's proxy on 80 doesn't duplicate it)."""
    hosts = [str(h) for h in hosts]
    jobs = [(host, port) for host in hosts for port in ports]
    with ThreadPoolExecutor(max_workers=128) as pool:
        results = list(pool.map(lambda job: _probe(*job), jobs))

    found = {}
    for result in results:  # results follow `jobs` order: port priority per host
        if result and result["host"] not in found:
            found[result["host"]] = result
    return list(found.values())


def scan_subnets(networks):
    return probe_for_moonraker(host for network in networks for host in network.hosts())


def find_by_mdns():
    """Printers announcing themselves over mDNS, as {name, host, port, type}."""
    announced = []  # standard names: they give us the address and port directly
    vendor_hosts = []  # vendor names: address only, so Moonraker is checked afterwards
    resolved = []  # one entry per vendor announcement we've finished reading

    def host_of(zeroconf, service_type, name):
        info = zeroconf.get_service_info(service_type, name)
        addresses = info.parsed_addresses(IPVersion.V4Only) if info else []
        return (addresses[0], info.port) if addresses else (None, None)

    def on_standard(zeroconf, service_type, name, state_change):
        if state_change is ServiceStateChange.Added:
            host, port = host_of(zeroconf, service_type, name)
            if host:
                announced.append({
                    "name": name.split(".")[0],
                    "host": host,
                    "port": port,
                    "type": "moonraker" if "moonraker" in service_type else "octoprint",
                })

    def on_vendor(zeroconf, service_type, name, state_change):
        if state_change is ServiceStateChange.Added:
            host, _ = host_of(zeroconf, service_type, name)
            if host:
                vendor_hosts.append(host)
            resolved.append(name)

    zc = Zeroconf()
    try:
        ServiceBrowser(zc, list(MDNS_SERVICE_TYPES), handlers=[on_standard])
        # Vendor service names are unique per device, so ask the network which names exist
        all_types = ZeroconfServiceTypes.find(zc=zc, timeout=MDNS_WAIT)
        vendor_types = [t for t in all_types if t.lower().startswith(VENDOR_SERVICE_PREFIXES)]
        if vendor_types:
            ServiceBrowser(zc, vendor_types, handlers=[on_vendor])
            deadline = time.monotonic() + MDNS_WAIT
            while len(resolved) < len(vendor_types) and time.monotonic() < deadline:
                time.sleep(0.05)
    finally:
        zc.close()

    # An announcement alone doesn't make it a printer we can talk to
    verified = probe_for_moonraker(dict.fromkeys(vendor_hosts)) if vendor_hosts else []

    unique = {}
    for printer in announced + verified:
        unique.setdefault(f"{printer['host']}:{printer['port']}", printer)
    return list(unique.values())
