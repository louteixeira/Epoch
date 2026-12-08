# Epoch

**The print notebook that knows your spools.** Before a print: does the
filament fit, and what will it cost? Afterwards: what did it cost, and what
worked?

Epoch syncs the print history of your Klipper printers, works out which spool
each print used from the slicer's G-code, and keeps the grams, electricity and
cost of every print. It runs on your own machine; nothing leaves your network
except fetching MakerWorld pages you link.

- **Prints**: every job from the printer, with its preview, time, outcome,
  filament and cost; group repeats of the same model.
- **Spools**: what's left on each, matched to prints by material and colour;
  Creality CFS slots linked to spools.
- **To Print**: a list of MakerWorld links or sliced files, each with its time,
  grams and cost before you print it.
- **Desktop app**: a window plus a tray widget for the last print and what
  needs attention.

### Modules

Optional parts an admin switches on or off in **Settings → Modules**:

- **Live camera** (on by default): each printer's camera on the Overview, in
  the tray and in Settings.
- **Slicing** (off by default): exact time, filament and cost for a model in
  To Print before you slice it. Epoch runs [OrcaSlicer](https://github.com/SoftFever/OrcaSlicer)'s
  command line with the settings of your printer's newest print (read from its
  G-code, so it slices the way your own slicer did) and the spools you choose.
  Multi-colour prints include the filament purged at each colour change.
  Install OrcaSlicer 2.5 or later yourself; Epoch finds it in the usual place or
  takes its path in Settings. OrcaSlicer is AGPL-3.0 and is not bundled:
  Epoch only runs it as a separate program, so Epoch stays MIT. The path is a
  program Epoch's server runs, so only admins can set it. In Docker, Orca has
  to be installed in the container.

## Supported printers

Klipper printers with Moonraker. Tested on a **Creality Hi with the CFS**;
other Klipper printers (Creality K1/K2, Voron, Sovol, …) should work but are
untested. **Bambu Lab, OctoPrint and stock Prusa firmware are not supported
yet.** Details, and exactly what Epoch reads from a printer:
[docs/printers.md](docs/printers.md).

## Install

There are no release builds yet; build it yourself one of two ways.

### Docker (any OS, runs in the browser)

```bash
cp .env.example .env
docker compose up --build
```

Open `http://<this machine>:8000` and create the first account (it becomes the
admin; others are added from Settings). Data lives in the `epoch_data` volume.
On Linux the container uses host networking so it can find printers; on Docker
Desktop (Windows, macOS) set `DISCOVERY_SUBNET` in `.env`.

Run it on your home or another private network, create the admin account
straight away, and set `ALLOWED_HOSTS` in `.env`: see [SECURITY.md](SECURITY.md).

### Desktop app (Windows)

A Windows installer with a tray widget; it runs its own server on
`127.0.0.1:47613`. Building it needs Rust (MSVC), Node 22+ and
[uv](https://docs.astral.sh/uv/): see [shell/README.md](shell/README.md). The
installer is not code-signed, so SmartScreen warns on first run.

## Development

| Folder | What |
|---|---|
| `backend/` | Django REST API; also serves the built frontend |
| `frontend/` | React UI, used in the browser and the installed app |
| `shell/` | Installable Windows app: window, tray, widget ([README](shell/README.md)) |

```bash
uv --directory backend run python manage.py runserver 8000
```

```bash
npm --prefix frontend run dev
```

Tests: `uv --directory backend run pytest`.

Without Docker, after building the frontend and running `collectstatic`:

```bash
uv --directory backend run python serve.py --port 8000 --data-dir data
```

## License

MIT, see [LICENSE](LICENSE).
