#!/bin/sh
set -e

python manage.py migrate --noinput
python manage.py collectstatic --noinput

# A slice by the Slicing module can take minutes (modules/slicing/orca.py TIMEOUT_SECONDS)
exec gunicorn epoch_project.wsgi:application --bind 0.0.0.0:8000 --workers 3 --timeout 660
