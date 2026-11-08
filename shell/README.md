# Epoch shell

The installable app: a Tauri 2 window around the same UI as the browser, plus a
tray icon and widget. It starts the bundled server (`backend/serve.py`, frozen
with PyInstaller) on `127.0.0.1` and stops it on quit. Only things a browser
can't do live here; features go in `backend/` and `frontend/`.

## What it does

- **Start:** runs `epoch-server.exe` with no console on port 47613 (the one in
  `shell.json`; it never moves, since sign-in is kept per address), shows a
  starting-up page while it polls `/api/health/`, then loads the UI. If the
  port stays taken for 10 s, or the server doesn't answer within 30 s, it
  shows an error with a button to the log folder.
- **Data:** `%APPDATA%\Epoch` (database, uploads, `secret_key`, `shell.json`,
  `logs\server.log`).
- **Stop:** on quit the app sets a named event the server waits on, and the
  server also stops when the app's process ends (a crash). It gives its
  requests up to 5 s and stops. (On Linux and macOS the app holds the server's
  stdin open instead; on Windows a pipe read stalls the server's requests.)
  A server that hasn't stopped after 6 s is killed, and on Windows a job
  object also ends it if the app crashes.
- **One instance:** opening Epoch again brings up the running one.
- **Tray:** a click toggles the widget (the UI's `/widget` page, 360×480, by the
  tray, hidden when it loses focus). The menu has Open Epoch, Show Widget,
  Open at Login (starts in the tray, without the window), Keep Running When
  Closed (on by default: closing the window hides it) and Quit.
- **Installer:** NSIS, per user (no admin prompt). Uninstalling leaves
  `%APPDATA%\Epoch` unless "Delete the application data" is ticked.

## Toolchain (Windows)

- [Rust](https://rustup.rs) with the MSVC toolchain, and the Visual Studio
  Build Tools' "Desktop development with C++" workload
- Node 22+ and [uv](https://docs.astral.sh/uv/)
- WebView2 (built into Windows 10/11)

## Commands

Install once with `npm --prefix shell install`, then:

```bash
npm --prefix shell run build:installer
```

Builds the frontend, collects static files, freezes the server
(`backend/dist/epoch-server`), then builds the installer into
`shell/src-tauri/target/release/bundle/nsis/`.

```bash
npm --prefix shell run dev
```

Opens the app against the dev servers (`npm --prefix frontend run dev`, and
Django on port 8000) instead of starting its own.
