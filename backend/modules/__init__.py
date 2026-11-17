"""
Epoch's optional modules: features someone can switch off in Settings → Modules.

Each module is a Django app in this folder whose apps.py has a ModuleConfig subclass
(id, verbose_name, description, on_by_default). Its endpoints are mounted under /api/ and answer only
while it's on (see ModuleEnabled); the frontend asks /api/modules/ which ones are on.
Switching one off hides it and keeps its data.
"""
