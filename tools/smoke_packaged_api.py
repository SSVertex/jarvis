"""Run the packaged Jarvis API smoke test without opening the desktop UI."""

from __future__ import annotations

import argparse
import os
import shutil
import socket
import subprocess
import sys
import tempfile
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
EXE = ROOT / "dist" / "J.A.R.V.I.S.exe"
PORT = 8787


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--app-data",
        action="store_true",
        help="use dist/JarvisData and refresh its jarvis.log instead of a temporary isolated directory",
    )
    args = parser.parse_args()

    if not EXE.is_file():
        print(f"Packaged executable not found: {EXE}", file=sys.stderr)
        return 2

    # Avoid conflicting with another app or a user's active Jarvis instance.
    with socket.socket() as listener:
        try:
            listener.bind(("127.0.0.1", PORT))
        except OSError:
            print(f"Port {PORT} is already occupied; smoke test was not started.", file=sys.stderr)
            return 2

    if args.app_data:
        data_dir = (ROOT / "dist" / "JarvisData").resolve()
        data_dir.mkdir(parents=True, exist_ok=True)
        temporary_data = False
    else:
        smoke_root = ROOT / "build" / "api-smoke"
        smoke_root.mkdir(parents=True, exist_ok=True)
        data_dir = Path(tempfile.mkdtemp(prefix="jarvis-", dir=smoke_root)).resolve()
        temporary_data = True
    log_file = data_dir / "logs" / "jarvis.log"
    try:
        log_offset = log_file.stat().st_size if log_file.is_file() else 0
    except OSError:
        log_offset = 0
    env = os.environ.copy()
    env["JARVIS_DATA_DIR"] = str(data_dir)

    try:
        result = subprocess.run(
            [str(EXE), "--smoke-test-api"],
            cwd=ROOT,
            env=env,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=90,
            check=False,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        if result.stdout.strip():
            print(result.stdout.rstrip())

        try:
            with log_file.open("rb") as stream:
                stream.seek(min(log_offset, log_file.stat().st_size))
                log = stream.read().decode("utf-8", errors="replace")
        except OSError:
            log = ""
        if result.returncode != 0:
            print(f"Packaged API smoke test exited with code {result.returncode}.", file=sys.stderr)
            if log:
                print("--- jarvis.log (tail) ---", file=sys.stderr)
                print("\n".join(log.splitlines()[-60:]), file=sys.stderr)
            return result.returncode or 1
        if "ERR_MODULE_NOT_FOUND" in log and "web/src/data/world" in log:
            print("jarvis.log still contains the world module resolution error.", file=sys.stderr)
            return 1
        if f"Jarvis sunucusu: http://127.0.0.1:{PORT}" not in log:
            print(f"jarvis.log does not confirm startup on port {PORT}.", file=sys.stderr)
            if log:
                print("--- jarvis.log (tail) ---", file=sys.stderr)
                print("\n".join(log.splitlines()[-60:]), file=sys.stderr)
            return 1

        print(f"PASS: packaged Jarvis API returned HTTP 200 on 127.0.0.1:{PORT}.")
        print("PASS: fresh jarvis.log confirms startup and has no world import error.")
        if log_offset:
            print("Previous jarvis.log history was retained; validation covered only this new run.")
        return 0
    except subprocess.TimeoutExpired as error:
        print(f"Packaged API smoke test timed out after {error.timeout} seconds.", file=sys.stderr)
        return 1
    finally:
        if temporary_data:
            # The output directory was created under this repository's build
            # folder; remove only this unique, resolved temporary test folder.
            resolved = data_dir.resolve()
            allowed = (ROOT / "build" / "api-smoke").resolve()
            if resolved.parent == allowed and resolved.name.startswith("jarvis-"):
                shutil.rmtree(resolved, ignore_errors=True)


if __name__ == "__main__":
    raise SystemExit(main())
