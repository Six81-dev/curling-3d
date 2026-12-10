#!/usr/bin/env python3
"""Process Nano Banana generated images into seamless PBR textures for Grand Slam Curling 3D."""

import os
import sys
from collections import deque
from PIL import Image, ImageChops, ImageEnhance, ImageFilter, ImageOps


def make_horizontal_seamless(img: Image.Image, blend_ratio: float = 0.14) -> Image.Image:
    """Blend left and right edges seamlessly for 360-degree / panoramic wrapping."""
    w, h = img.size
    shifted = ImageChops.offset(img, w // 2, 0)
    blend_w = max(8, int(w * blend_ratio))

    # Build a 1D horizontal mask (255 = keep original, 0 = use shifted across seam)
    # Near x = 0 and x = w - 1, mask smoothly approaches 0 so both edges come from
    # the continuous center of `shifted`.
    mask_row = bytearray(w)
    for x in range(w):
        dist_edge = min(x, w - 1 - x)
        if dist_edge >= blend_w:
            mask_row[x] = 255
        else:
            t = dist_edge / float(blend_w)
            # Smoothstep
            s = t * t * (3.0 - 2.0 * t)
            mask_row[x] = int(round(s * 255.0))

    mask_1d = Image.frombytes("L", (w, 1), bytes(mask_row))
    mask = mask_1d.resize((w, h), resample=Image.Resampling.NEAREST)
    return Image.composite(img, shifted, mask)


def make_tile_seamless(img: Image.Image) -> Image.Image:
    """Apply smooth 2D diamond-feathered offset blend so X and Y wrap with zero seams."""
    w, h = img.size
    shifted = ImageChops.offset(img, w // 2, h // 2)

    # Distance from center: 1.0 in center (keep original), 0.0 near borders (use shifted)
    half_w = w * 0.5
    half_h = h * 0.5
    buf = bytearray(w * h)
    idx = 0
    for y in range(h):
        ny = abs(y - half_h) / half_h
        for x in range(w):
            nx = abs(x - half_w) / half_w
            d = max(nx, ny)
            # Feather outer 28% smoothly to 0
            if d <= 0.68:
                val = 255
            elif d >= 0.98:
                val = 0
            else:
                t = 1.0 - (d - 0.68) / 0.30
                s = t * t * (3.0 - 2.0 * t)
                val = int(round(s * 255.0))
            buf[idx] = val
            idx += 1

    mask = Image.frombytes("L", (w, h), bytes(buf))
    return Image.composite(img, shifted, mask)


def generate_normal_map(albedo: Image.Image, strength: float = 2.0, blur_radius: float = 0.35) -> Image.Image:
    """Derive a crisp tangent-space normal map from grayscale luminance via Sobel kernels."""
    gray = ImageOps.grayscale(albedo)
    if blur_radius > 0:
        gray = gray.filter(ImageFilter.GaussianBlur(radius=blur_radius))

    # Scale controls gradient steepness (smaller divisor => stronger normals)
    scale = max(1.0, 4.0 / strength)
    # Note: OpenGL tangent-space: +X right, +Y up (flip Sobel Y for +Y up)
    sobel_x = [-1, 0, 1, -2, 0, 2, -1, 0, 1]
    sobel_y = [1, 2, 1, 0, 0, 0, -1, -2, -1]

    nx = gray.filter(ImageFilter.Kernel((3, 3), sobel_x, scale=scale, offset=128))
    ny = gray.filter(ImageFilter.Kernel((3, 3), sobel_y, scale=scale, offset=128))
    nz = Image.new("L", albedo.size, 245)
    return Image.merge("RGB", (nx, ny, nz))


def generate_roughness_map(
    albedo: Image.Image, min_val: int, max_val: int, invert: bool = False
) -> Image.Image:
    """Normalize luminance into a calibrated PBR roughness map."""
    gray = ImageOps.grayscale(albedo)
    gray = ImageOps.autocontrast(gray, cutoff=2)
    if invert:
        gray = ImageOps.invert(gray)
    lut = [int(round(min_val + (max_val - min_val) * (i / 255.0))) for i in range(256)]
    return gray.point(lut)


def remove_outer_white_background(img: Image.Image, threshold: int = 232) -> Image.Image:
    """Flood-fill near-white background connected to image border into smooth alpha."""
    rgba = img.convert("RGBA")
    w, h = rgba.size
    px = rgba.load()
    visited = bytearray(w * h)
    q = deque()

    def is_bg(r: int, g: int, b: int) -> bool:
        return r >= threshold and g >= threshold and b >= threshold

    for x in range(w):
        for y in (0, h - 1):
            r, g, b, _ = px[x, y]
            if is_bg(r, g, b):
                idx = y * w + x
                if not visited[idx]:
                    visited[idx] = 1
                    q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            r, g, b, _ = px[x, y]
            if is_bg(r, g, b):
                idx = y * w + x
                if not visited[idx]:
                    visited[idx] = 1
                    q.append((x, y))

    while q:
        cx, cy = q.popleft()
        px[cx, cy] = (255, 255, 255, 0)
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = cx + dx, cy + dy
            if 0 <= nx < w and 0 <= ny < h:
                idx = ny * w + nx
                if not visited[idx]:
                    r, g, b, _ = px[nx, ny]
                    if is_bg(r, g, b):
                        visited[idx] = 1
                        q.append((nx, ny))

    # Feather 1px border around transparent area for clean anti-aliased edge
    alpha = rgba.getchannel("A")
    soft_alpha = alpha.filter(ImageFilter.GaussianBlur(radius=0.6))
    # Only soften pixels touching transparency
    a_px = alpha.load()
    sa_px = soft_alpha.load()
    for y in range(h):
        for x in range(w):
            if a_px[x, y] > 0 and sa_px[x, y] < 250:
                r, g, b, _ = px[x, y]
                px[x, y] = (r, g, b, min(a_px[x, y], sa_px[x, y]))

    return rgba


def main() -> None:
    if len(sys.argv) != 7:
        print(
            "Usage: process_textures.py <key_art> <env_refl> <granite> <pebbled_ice> <crowd> <crest>",
            file=sys.stderr,
        )
        sys.exit(1)

    key_art_src, env_src, granite_src, ice_src, crowd_src, crest_src = sys.argv[1:7]
    out_dir = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "public", "textures")
    os.makedirs(out_dir, exist_ok=True)

    # 1. Title screen key art (1920x1080)
    with Image.open(key_art_src) as im:
        key_art = ImageOps.fit(im.convert("RGB"), (1920, 1080), method=Image.Resampling.LANCZOS)
        key_art.save(os.path.join(out_dir, "curling_key_art.jpg"), quality=92, optimize=True)

    # 2. Equirectangular arena environment reflection (2048x1024, horizontal seamless)
    with Image.open(env_src) as im:
        env_img = ImageOps.fit(im.convert("RGB"), (2048, 1024), method=Image.Resampling.LANCZOS)
        env_img = make_horizontal_seamless(env_img, blend_ratio=0.12)
        env_img.save(os.path.join(out_dir, "arena_env_reflection.jpg"), quality=92, optimize=True)

    # 3. Scottish Ailsa Craig granite albedo + normal + roughness (1024x1024)
    with Image.open(granite_src) as im:
        granite = ImageOps.fit(im.convert("RGB"), (1024, 1024), method=Image.Resampling.LANCZOS)
        granite = make_tile_seamless(granite)
        granite.save(os.path.join(out_dir, "ailsa_craig_granite.jpg"), quality=92, optimize=True)

        granite_normal = generate_normal_map(granite, strength=2.4, blur_radius=0.25)
        granite_normal.save(os.path.join(out_dir, "granite_normal.png"), optimize=True)

        granite_roughness = generate_roughness_map(granite, min_val=58, max_val=152, invert=True)
        granite_roughness.save(os.path.join(out_dir, "granite_roughness.png"), optimize=True)

    # 4. Pebbled Olympic curling ice albedo + normal + roughness (1024x1024)
    with Image.open(ice_src) as im:
        ice = ImageOps.fit(im.convert("RGB"), (1024, 1024), method=Image.Resampling.LANCZOS)
        ice = make_tile_seamless(ice)
        # Subtle lift so translucent top coat never dulls painted house colors
        ice_bright = ImageEnhance.Brightness(ice).enhance(1.06)
        ice_bright.save(os.path.join(out_dir, "pebbled_ice_surface.jpg"), quality=92, optimize=True)

        ice_normal = generate_normal_map(ice, strength=2.1, blur_radius=0.45)
        ice_normal.save(os.path.join(out_dir, "ice_pebble_normal.png"), optimize=True)

        ice_roughness = generate_roughness_map(ice, min_val=26, max_val=96, invert=True)
        ice_roughness.save(os.path.join(out_dir, "ice_pebble_roughness.png"), optimize=True)

    # 5. Arena crowd stands panorama (2048x512, crop tiered stands above bottom barrier)
    with Image.open(crowd_src) as im:
        rgb = im.convert("RGB")
        cw, ch = rgb.size
        # Crop vertical band [8% .. 86%] to exclude bottom rink border & focus on tiered grandstands
        crop_top = int(ch * 0.08)
        crop_bottom = int(ch * 0.86)
        cropped = rgb.crop((0, crop_top, cw, crop_bottom))
        crowd = ImageOps.fit(cropped, (2048, 512), method=Image.Resampling.LANCZOS)
        crowd = make_horizontal_seamless(crowd, blend_ratio=0.12)
        crowd.save(os.path.join(out_dir, "arena_crowd_stands.jpg"), quality=90, optimize=True)

    # 6. Under-ice tournament crest PNG with clean transparent border (512x512)
    with Image.open(crest_src) as im:
        crest = ImageOps.fit(im.convert("RGB"), (512, 512), method=Image.Resampling.LANCZOS)
        crest_rgba = remove_outer_white_background(crest, threshold=230)
        crest_rgba.save(os.path.join(out_dir, "tournament_ice_crest.png"), optimize=True)

    print("Generated textures in:", out_dir)
    for fname in sorted(os.listdir(out_dir)):
        fpath = os.path.join(out_dir, fname)
        with Image.open(fpath) as chk:
            print(f"  {fname}: {chk.size} {chk.mode} ({os.path.getsize(fpath) // 1024} KB)")


if __name__ == "__main__":
    main()
