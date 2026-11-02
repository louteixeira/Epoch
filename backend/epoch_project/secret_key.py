import secrets
from pathlib import Path


def load_secret_key(data_dir: Path) -> str:
    """The key saved in data_dir, created on first run, so installs need no setup step.

    Created exclusively: when several processes start at once, the first one's key wins.
    """
    path = data_dir / "secret_key"
    data_dir.mkdir(parents=True, exist_ok=True)
    try:
        with open(path, "x") as f:
            f.write(secrets.token_urlsafe(50))
    except FileExistsError:
        pass
    return path.read_text().strip()
