# Epoch

Tracks 3D printers' print history, filament spools and print costs.

| Folder | What |
|---|---|
| `backend/` | Django REST API; also serves the built frontend |
| `frontend/` | React UI, used in the browser and the installed app |
| `shell/` | Installable Windows app: window, tray, widget ([README](shell/README.md)) |

## Development

```bash
uv --directory backend run python manage.py runserver 8000
```

```bash
npm --prefix frontend run dev
```

Tests: `uv --directory backend run pytest`.

## Running

With Docker: `docker compose up --build`.

Without Docker, after building the frontend and running `collectstatic`:

```bash
uv --directory backend run python serve.py --port 8000 --data-dir data
```
