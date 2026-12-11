#!/usr/bin/env python3
"""Chroma-key, green-despill, crop, and manifest Nano Banana sprites into RGBA PNGs."""

import json
import math
import os
import sys
from PIL import Image


def chroma_key_and_despill(img: Image.Image, max_dim: int) -> Image.Image:
    """Remove #00FF00 chroma-key green screen, despill edges, crop tightly with 0px bottom gap."""
    rgb = img.convert("RGB")
    w, h = rgb.size
    src = rgb.tobytes()

    # Auto-check corner sample just for diagnostic verification
    corners = [
        (0, 0),
        (w - 1, 0),
        (0, h - 1),
        (w - 1, h - 1),
    ]
    corner_g = sum(src[(cy * w + cx) * 3 + 1] for cx, cy in corners) // 4

    out = bytearray(w * h * 4)
    low_excess = 14.0
    high_excess = 42.0
    min_bg_green = max(72, int(corner_g * 0.35))

    for i in range(w * h):
        si = i * 3
        di = i * 4
        r = src[si]
        g = src[si + 1]
        b = src[si + 2]

        max_rb = r if r > b else b
        g_excess = g - max_rb

        if g_excess >= high_excess and g >= min_bg_green:
            out[di] = 0
            out[di + 1] = 0
            out[di + 2] = 0
            out[di + 3] = 0
            continue

        if g_excess <= low_excess or g < min_bg_green:
            alpha = 255
        else:
            t = 1.0 - (g_excess - low_excess) / (high_excess - low_excess)
            s = t * t * (3.0 - 2.0 * t)
            alpha = int(round(s * 255.0))

        # Despill pass: remove green bounce/halo along semi-transparent and rim pixels
        if g > max_rb:
            if alpha < 250:
                g = min(g, max_rb)
            elif g_excess > 6:
                g = int(max_rb + (g - max_rb) * 0.25)

        out[di] = r
        out[di + 1] = g
        out[di + 2] = b
        out[di + 3] = alpha

    rgba = Image.frombytes("RGBA", (w, h), bytes(out))

    # Find tight bounding box using alpha > 24 so faint specs don't expand bounds
    alpha_band = rgba.getchannel("A")
    mask_bin = alpha_band.point(lambda a: 255 if a > 24 else 0)
    bbox = mask_bin.getbbox()
    if bbox:
        left, top, right, bottom = bbox
        pad_side = 8
        pad_top = 8
        crop_box = (
            max(0, left - pad_side),
            max(0, top - pad_top),
            min(w, right + pad_side),
            bottom,  # 0px bottom gap so shoes/tripod/brooms sit flush at y=0
        )
        rgba = rgba.crop(crop_box)

    # Resize cleanly keeping aspect ratio
    cw, ch = rgba.size
    if max(cw, ch) > max_dim:
        scale = max_dim / float(max(cw, ch))
        nw = max(1, int(round(cw * scale)))
        nh = max(1, int(round(ch * scale)))
        rgba = rgba.resize((nw, nh), resample=Image.Resampling.LANCZOS)

    return rgba


def process_frost_sprite(img: Image.Image, size: int = 256) -> Image.Image:
    """Convert black-background crystalline frost burst into radial-faded RGBA sprite."""
    rgb = img.convert("RGB").resize((size, size), resample=Image.Resampling.LANCZOS)
    src = rgb.tobytes()
    out = bytearray(size * size * 4)
    half = size * 0.5

    for y in range(size):
        ny = (y - half) / half
        for x in range(size):
            nx = (x - half) / half
            r_dist = math.hypot(nx, ny)
            if r_dist >= 0.98:
                radial = 0.0
            elif r_dist <= 0.65:
                radial = 1.0
            else:
                t = 1.0 - (r_dist - 0.65) / 0.33
                radial = t * t * (3.0 - 2.0 * t)

            i = y * size + x
            si = i * 3
            di = i * 4
            r = src[si]
            g = src[si + 1]
            b = src[si + 2]
            lum = max(r, g, b)
            a_raw = max(0.0, min(1.0, (lum - 16.0) / 195.0))
            alpha = int(round(a_raw * radial * 255.0))

            # Boost color slightly so additive/alpha spray stays crisp icy white-blue
            out[di] = min(255, int(r * 1.1 + 20)) if alpha > 0 else 0
            out[di + 1] = min(255, int(g * 1.1 + 28)) if alpha > 0 else 0
            out[di + 2] = min(255, int(b * 1.12 + 36)) if alpha > 0 else 0
            out[di + 3] = alpha

    return Image.frombytes("RGBA", (size, size), bytes(out))


def build_contact_sheet(sprites: dict[str, Image.Image], out_path: str) -> None:
    """Render all RGBA cutouts onto a high-contrast checkerboard sheet for visual QA."""
    cols = 4
    cell_w, cell_h = 340, 320
    rows = math.ceil(len(sprites) / cols)
    sheet = Image.new("RGBA", (cols * cell_w, rows * cell_h), (28, 34, 44, 255))

    # Draw subtle checkerboard pattern
    px = sheet.load()
    for y in range(sheet.height):
        cy = (y // 16) & 1
        for x in range(sheet.width):
            cx = (x // 16) & 1
            if (cx ^ cy) == 0:
                px[x, y] = (38, 46, 58, 255)
            else:
                px[x, y] = (26, 32, 42, 255)

    for idx, (name, sp) in enumerate(sprites.items()):
        c = idx % cols
        r = idx // cols
        x0 = c * cell_w
        y0 = r * cell_h
        sw, sh = sp.size
        scale = min((cell_w - 24) / float(sw), (cell_h - 24) / float(sh))
        tw = max(1, int(round(sw * scale)))
        th = max(1, int(round(sh * scale)))
        thumb = sp.resize((tw, th), resample=Image.Resampling.LANCZOS)
        sheet.alpha_composite(thumb, (x0 + (cell_w - tw) // 2, y0 + cell_h - th - 12))

    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    sheet.convert("RGB").save(out_path, quality=92)


def main() -> None:
    if len(sys.argv) != 13:
        print(
            "Usage: process_sprites.py <contact_sheet_out> <skip_red> <skip_gold> "
            "<deliv_red> <deliv_gold> <sweep_red> <sweep_gold> <crowd_a> <crowd_b> "
            "<tv_crew> <official> <frost>",
            file=sys.stderr,
        )
        sys.exit(1)

    contact_out = sys.argv[1]
    sources = {
        "skip_red": (sys.argv[2], 768),
        "skip_gold": (sys.argv[3], 768),
        "deliverer_red": (sys.argv[4], 768),
        "deliverer_gold": (sys.argv[5], 768),
        "sweeper_red": (sys.argv[6], 768),
        "sweeper_gold": (sys.argv[7], 768),
        "crowd_fans_a": (sys.argv[8], 1024),
        "crowd_fans_b": (sys.argv[9], 1024),
        "tv_camera_crew": (sys.argv[10], 768),
        "curling_official": (sys.argv[11], 768),
    }
    frost_src = sys.argv[12]

    repo_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    out_dir = os.path.join(repo_root, "public", "textures", "sprites")
    os.makedirs(out_dir, exist_ok=True)

    processed: dict[str, Image.Image] = {}
    manifest: dict[str, dict[str, float | int | str]] = {}

    for name, (src_path, max_dim) in sources.items():
        with Image.open(src_path) as im:
            rgba = chroma_key_and_despill(im, max_dim)
            fname = f"{name}.png"
            rgba.save(os.path.join(out_dir, fname), optimize=True)
            processed[name] = rgba
            manifest[name] = {
                "file": fname,
                "width": rgba.width,
                "height": rgba.height,
                "aspect": round(rgba.width / float(rgba.height), 5),
            }

    with Image.open(frost_src) as im:
        frost_rgba = process_frost_sprite(im, 256)
        frost_rgba.save(os.path.join(out_dir, "frost_spray.png"), optimize=True)
        processed["frost_spray"] = frost_rgba
        manifest["frost_spray"] = {
            "file": "frost_spray.png",
            "width": frost_rgba.width,
            "height": frost_rgba.height,
            "aspect": 1.0,
        }

    manifest_path = os.path.join(out_dir, "manifest.json")
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)

    build_contact_sheet(processed, contact_out)

    print("Processed sprites in:", out_dir)
    for k, meta in manifest.items():
        size_kb = os.path.getsize(os.path.join(out_dir, str(meta["file"]))) // 1024
        print(f"  {k}: {meta['width']}x{meta['height']} aspect={meta['aspect']} ({size_kb} KB)")


if __name__ == "__main__":
    main()
