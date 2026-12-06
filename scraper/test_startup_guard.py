import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def main() -> None:
    env = os.environ.copy()
    env.pop("SCRAPER_API_TOKEN", None)
    env["SCRAPER_REQUIRE_AUTH"] = "1"

    result = subprocess.run(
        [sys.executable, "-c", "import api_server"],
        cwd=ROOT,
        env=env,
        capture_output=True,
        text=True,
        timeout=30,
    )

    assert result.returncode == 1, (
        f"expected exit 1, got {result.returncode}\nstdout:{result.stdout}\nstderr:{result.stderr}"
    )
    assert "SCRAPER_API_TOKEN" in result.stderr, result.stderr
    print("scraper startup guard: OK")


if __name__ == "__main__":
    main()