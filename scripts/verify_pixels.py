#!/usr/bin/env python3 -I
"""Usage: verify_pixels.py A B — decode both images with Pillow and compare
size, mode and raw pixel data (no EXIF orientation applied)."""
import sys
from PIL import Image


def load(path):
    with Image.open(path) as im:
        im.load()
        return im.size, im.mode, im.tobytes()


def main(argv):
    if len(argv) != 3:
        print("usage: verify_pixels.py A B", file=sys.stderr)
        return 2
    a, b = load(argv[1]), load(argv[2])
    if a[0] != b[0] or a[1] != b[1]:
        print(f"MISMATCH size/mode: {a[0]} {a[1]} vs {b[0]} {b[1]}")
        return 1
    if a[2] != b[2]:
        print("MISMATCH pixel data")
        return 1
    print("PIXELS IDENTICAL")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
