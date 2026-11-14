# Supported printers

Epoch talks to printers through [Moonraker](https://moonraker.readthedocs.io),
the API server of Klipper firmware. Any printer that runs Klipper with Moonraker
can be added; nothing else can be synced yet.

| Printer | Status |
|---|---|
| Creality Hi with the CFS | **Tested daily.** History, filament and CFS slots. |
| Creality K1 / K1 Max / K1C, K2 and other Creality Klipper printers | Should work wherever Moonraker answers (on some K1 firmware that means rooting the printer to install it). Not tested; CFS slots only checked on the Hi. |
| Voron, RatRig, Sovol SV08 and other Klipper + Moonraker printers (Mainsail or Fluidd) | Should work: Epoch only uses standard Moonraker endpoints. Not tested on real hardware. |
| OctoPrint (stock Prusa i3, Ender 3 with a Pi, …) | **Not supported.** Discovery may list it, but sync and connection tests use Moonraker's API and will fail. |
| Bambu Lab (X1, P1, A1, H2) | **Not supported.** Bambu printers use their own LAN MQTT and FTP, not Moonraker. |
| Stock Prusa firmware (MK4, Core One, XL via PrusaLink/Connect) | **Not supported.** |

Without a supported printer you can still use Epoch by hand: add spools, add
prints yourself, and estimate files in **To Print**.

## What Epoch reads from a printer

All of it is read-only. Epoch never starts, stops or changes a print.

- **Connection test**: `GET /server/info`.
- **Print history** (`POST /api/printers/<id>/sync_history/`): every job in
  `GET /server/history/list`, a page of 100 at a time. Each job gives the file
  name, start and end, print time, outcome (completed, cancelled, anything else
  counts as failed) and the filament length the printer really measured.
- **Which filament a print used**: the end of the job's G-code file
  (`GET /server/files/gcodes/<file>`, last 30 KB). Epoch reads the slicer's
  `; filament_type`, `; filament_colour` and `; filament used [g]` comments,
  scales the grams to the measured length, and matches each filament to a
  spool by material and colour. With a single filament and no match, it uses
  the spool you set as mounted on the printer.
- **Preview picture**: the thumbnail the slicer embeds at the top of the G-code.
- **Filament slots** (`GET /printer/objects/query?box`): see the CFS below.

Sync runs when you press **Sync** in Settings, or when the desktop app's tray
widget opens and a printer hasn't synced for 15 minutes; there is no background
loop.

Epoch sends no API key, so Moonraker must let the machine Epoch runs on in
without one: list its address or subnet under `trusted_clients` in
`moonraker.conf` if the connection test is refused.

### Slicers

Filament detection needs G-code with the comments of **Creality Print,
OrcaSlicer or PrusaSlicer** (which share the same format). Other slicers' files
still sync, but their filament falls back to the mounted spool.

## Creality CFS

Epoch reads the CFS from Klipper's `box` object, as the Creality Hi reports it
(`backend/portfolio/creality_cfs.py`): units `T1`–`T4`, slots `A`–`D`, with each
slot's material and colour. Settings shows those slots, suggests a spool for
each, and lets you link them; a linked slot's spool wins when matching prints.

Only the Hi has been checked. A K2 Plus or a K1 with a CFS likely reports the
same object; if its shape differs, Epoch shows the printer without slots instead
of failing. Other multi-filament units (Klipper's MMU, ERCF, Box Turtle, Bambu's
AMS) aren't read yet; a reader for one goes in
`backend/portfolio/filament_slots.py`.

## Finding printers

**Discover** in Settings (`backend/portfolio/discovery.py`) looks two ways:

1. **mDNS**, about 1.5 s: printers announcing `_moonraker._tcp`, and Creality
   printers announcing their own `_Creality-<id>` service (Epoch then checks
   that Moonraker answers at that address). OctoPrint's `_octoprint._tcp` is
   also listed, though it can't be synced.
2. **Scanning the subnet**, when mDNS finds nothing: every address of the
   `/24` Epoch was opened from (or this machine's own), on port 7125 and then 80
   (Mainsail/Fluidd proxy Moonraker there), keeping those that answer
   `/server/info` like Moonraker.

In Docker without host networking (Docker Desktop on Windows or macOS), mDNS
can't reach the LAN and the container can't tell your subnet: set
`DISCOVERY_SUBNET=192.168.1.0/24` (your own) in `.env`. Ranges larger than
`/22` or outside private address space are refused.

You can always add a printer by hand: its IP or hostname and port 7125. A full
URL works too, e.g. `https://printer.example.ts.net` for a printer reached over
Tailscale or a reverse proxy.

## Adding support for another printer

Everything printer-specific is in `PrinterViewSet` in
`backend/portfolio/views.py` and the readers it calls. A new kind of printer
needs: a way to list finished jobs with their filament, a way to read the file
(or slicer info) of a job, and optionally a slot reader. Open an issue first;
Bambu (LAN MQTT and FTP) and OctoPrint are the likely next ones.
