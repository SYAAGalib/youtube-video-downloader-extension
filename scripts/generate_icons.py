#!/usr/bin/env python3
"""Generate placeholder PNG icons for the extension."""
import os
import struct
import zlib

ROOT = os.path.dirname(os.path.dirname(__file__))
ICON_DIR = os.path.join(ROOT, "assets", "icons")
SIZES = [16, 32, 48, 128]
COLOR = (229, 57, 53, 255)  # Vibrant red


def ensure_dir(path: str) -> None:
    os.makedirs(path, exist_ok=True)


def png_chunk(chunk_type: bytes, data: bytes) -> bytes:
    return (
        struct.pack(">I", len(data))
        + chunk_type
        + data
        + struct.pack(">I", zlib.crc32(chunk_type + data) & 0xFFFFFFFF)
    )


def write_icon(size: int) -> None:
    width = height = size
    bit_depth = 8
    color_type = 6  # RGBA
    compression = 0
    filter_method = 0
    interlace = 0

    header = struct.pack(
        ">IIBBBBB",
        width,
        height,
        bit_depth,
        color_type,
        compression,
        filter_method,
        interlace,
    )

    row = bytes([0]) + bytes(COLOR) * width
    raw_image = row * height
    compressed = zlib.compress(raw_image, level=9)

    png_signature = b"\x89PNG\r\n\x1a\n"
    chunks = [
        png_chunk(b"IHDR", header),
        png_chunk(b"IDAT", compressed),
        png_chunk(b"IEND", b""),
    ]

    icon_path = os.path.join(ICON_DIR, f"icon-{size}.png")
    with open(icon_path, "wb") as fp:
        fp.write(png_signature)
        for chunk in chunks:
            fp.write(chunk)
    print(f"Wrote {icon_path}")


def main() -> None:
    ensure_dir(ICON_DIR)
    for size in SIZES:
        write_icon(size)


if __name__ == "__main__":
    main()
