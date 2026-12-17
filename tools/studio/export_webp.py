#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Convert Studio PNG renders to lossless or quality-controlled WebP using Pillow."""

import argparse
from pathlib import Path

from PIL import Image


def convert(source, destination, quality, trim=False):
    with Image.open(source) as image:
        if trim:
            image = image.crop(image.getbbox())
        image.save(destination, "WEBP", quality=quality, method=6, lossless=quality >= 100)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, nargs="+")
    parser.add_argument("--output-dir", type=Path)
    parser.add_argument("--trim", action="store_true", help="Crop fully transparent margins")
    parser.add_argument("--quality", type=int, default=92, choices=range(1, 101))
    args = parser.parse_args()
    for source in args.source:
        if source.suffix.lower() != ".png":
            parser.error(f"Expected PNG input: {source}")
        destination = (args.output_dir / source.with_suffix(".webp").name) if args.output_dir else source.with_suffix(".webp")
        destination.parent.mkdir(parents=True, exist_ok=True)
        convert(source, destination, args.quality, args.trim)


if __name__ == "__main__":
    main()
