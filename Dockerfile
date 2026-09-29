# Builds the React frontend, then packages it with the Django backend behind
# gunicorn. Run from the repo root: docker build -t epoch .

# ---- frontend ----
FROM node:22-alpine AS frontend-build
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json* ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# ---- backend ----
FROM python:3.12-slim AS backend
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/app/backend/.venv/bin:$PATH"

RUN pip install --no-cache-dir uv

WORKDIR /app/backend
COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

COPY backend/ ./
# Windows checkouts can't record the executable bit git needs here.
RUN chmod +x docker-entrypoint.sh
COPY --from=frontend-build /app/frontend/dist /app/frontend/dist

# User data (sqlite db, uploaded photos, the generated secret key)
ENV DATA_DIR=/data
VOLUME ["/data"]

EXPOSE 8000
ENTRYPOINT ["./docker-entrypoint.sh"]
