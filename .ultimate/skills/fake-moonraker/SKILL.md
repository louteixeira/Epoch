---
name: fake-moonraker
description: Run Epoch against a fake printer with scripts/fake_moonraker.py instead of writing a throwaway one. Use when a change touches printer sync, spool detection, thumbnails, live print status, CFS slots, discovery or the print-end websocket watcher and needs checking against a running Moonraker, or when the real printer (192.168.1.101) is off or out of reach.
---

# Fake Moonraker

`scripts/fake_moonraker.py` answers the Moonraker endpoints Epoch reads, using only the standard library. Don't write another one under `/tmp`: if it lacks something, add it there.

Unit tests still mock `requests.get` (`moonraker()` in `backend/portfolio/test_spools.py`, `moonraker_history()` in `test_sync.py`). Use the fake server for checks that go over real HTTP, such as a running Django, the desktop app or a browser, and for websocket checks.

## Run it

Start it with `bash` `background: true` and stop it with the kill command that call returns. Use a free port of your own, since other branches may be running theirs:

```sh
python3 scripts/fake_moonraker.py --port 7391 --quiet                       # idle, two completed jobs
python3 scripts/fake_moonraker.py --port 7391 --state printing --progress 0.6 --cfs
python3 scripts/fake_moonraker.py --port 7391 --state printing --finish-after 20   # print ends, websocket says so
python3 scripts/fake_moonraker.py --port 7391 --jobs 250                    # history longer than one page
```

`--help` lists the rest: `--file`, `--elapsed`, `--state paused|complete`, `--fixtures <dir>`, `--hostname`.

Then point a printer at it: `Printer.objects.create(name="Fake", brand="Creality", model="Hi", moonraker_host="127.0.0.1", moonraker_port=7391)`, or add it in Settings with host `127.0.0.1`. Set `DATA_DIR` to a temp folder so your test data stays out of the user's database.

## What it serves

- History: one completed job per G-code in `scripts/fake_moonraker_fixtures/gcodes`, newest first and paged by `limit`/`start`. While printing, the current job is listed `in_progress`.
- The fixtures: `Benchy…gcode` is single-filament green PLA. `Two+colour+coaster…gcode` uses white PETG and terracotta PLA. Both carry 96 and 300 px previews and Creality Print footers, so sync finds a thumbnail and spools for both. `.thumbs/` holds the same previews as PNG files.
- `printer/objects/query`: `print_stats`, `display_status` and `virtual_sdcard`, plus `box` with `--cfs`. The CFS has PETG #FFFFFF in T1A and PLA #BA552A in T1C.
- `/websocket`: when the print finishes it sends `notify_history_changed` with `{"action": "finished"}`, which `printer_watch` syncs on.
- `server/webcams/list` is empty, so the camera finder falls back to probing ports.

To test other files, pass `--fixtures <dir>` with a `gcodes/` folder in it. Keep the committed fixtures small.
