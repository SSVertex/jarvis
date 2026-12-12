#!/usr/bin/env python3
"""Create the Windows Jarvis icon from the existing project logo."""

from __future__ import annotations

import argparse
from pathlib import Path

from PIL import Image


ROOT = Path(__file__).resolve().parents[1]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, default=ROOT / "assets" / "jarvis.ico")
    args = parser.parse_args()

    source = ROOT / "web" / "public" / "icon-512.png"
    if not source.is_file():
        parser.error(f"Existing Jarvis logo not found: {source}")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with Image.open(source) as image:
        image.convert("RGBA").save(
            args.output,
            format="ICO",
            sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
        )
    print(f"Created {args.output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
