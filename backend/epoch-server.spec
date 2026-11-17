# PyInstaller spec for the server the installed app runs, built as a folder
# (onefile would unpack to a temp folder on every start). Build the UI and run
# collectstatic first; `npm --prefix shell run build:server` does all three.
from pathlib import Path

from PyInstaller.utils.hooks import collect_data_files, collect_submodules

root = Path(SPECPATH)


def not_a_test(name):
    return ".test_" not in name


datas = [
    # UI assets, admin and DRF static files, served by WhiteNoise
    (str(root / "staticfiles"), "staticfiles"),
    # The SPA's page, served for every path the API doesn't match
    (str(root.parent / "frontend" / "dist" / "index.html"), "frontend"),
    *collect_data_files("rest_framework"),
]

hiddenimports = [
    *collect_submodules("epoch_project"),
    *collect_submodules("portfolio", filter=not_a_test),
    *collect_submodules("modules", filter=not_a_test),
    *collect_submodules("rest_framework_simplejwt"),
    *collect_submodules("corsheaders"),
    *collect_submodules("whitenoise"),
    *collect_submodules("waitress"),
]

a = Analysis(
    ["serve.py"],
    pathex=[str(root)],
    datas=datas,
    hiddenimports=hiddenimports,
    excludes=["gunicorn", "pytest", "tkinter"],
)
pyz = PYZ(a.pure)
exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="epoch-server",
    console=True,
    upx=False,
)
coll = COLLECT(exe, a.binaries, a.datas, name="epoch-server", upx=False)
