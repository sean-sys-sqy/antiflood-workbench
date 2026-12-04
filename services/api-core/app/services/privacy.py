"""Local photo privacy sanitization: strip EXIF/GPS and blur likely faces / license plates."""

from __future__ import annotations

import io
from dataclasses import dataclass

from PIL import Image, ImageFilter

GRID = 32
MAX_BLUR_AREA_RATIO = 0.18


@dataclass
class PrivacyResult:
    sanitized_bytes: bytes
    exif_stripped: bool
    blurred_regions_count: int
    method: str = "pillow_local_v1"


def _is_skin(r: int, g: int, b: int) -> bool:
    return (
        r > 95 and g > 40 and b > 20
        and r > g > b
        and (r - b) > 25
        and abs(r - g) > 12
    )


def _is_plate_bright(r: int, g: int, b: int) -> bool:
    mx, mn = max(r, g, b), min(r, g, b)
    return mx > 205 and (mx - mn) < 40


def _components(cells: set[tuple[int, int]]) -> list[list[tuple[int, int]]]:
    seen: set[tuple[int, int]] = set()
    comps: list[list[tuple[int, int]]] = []
    for start in cells:
        if start in seen:
            continue
        stack = [start]
        comp = []
        seen.add(start)
        while stack:
            cx, cy = stack.pop()
            comp.append((cx, cy))
            for nx, ny in ((cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)):
                if (nx, ny) in cells and (nx, ny) not in seen:
                    seen.add((nx, ny))
                    stack.append((nx, ny))
        comps.append(comp)
    return comps


def sanitize_photo_privacy(image_bytes: bytes) -> PrivacyResult:
    with Image.open(io.BytesIO(image_bytes)) as src:
        rgb = src.convert("RGB")
    clean = Image.new("RGB", rgb.size)
    clean.paste(rgb)  # new image carries no EXIF / GPS metadata
    w, h = clean.size
    cw, ch = max(1, w // GRID), max(1, h // GRID)
    px = clean.load()

    skin_cells: set[tuple[int, int]] = set()
    plate_cells: set[tuple[int, int]] = set()
    for gy in range(GRID):
        for gx in range(GRID):
            x0, y0 = gx * cw, gy * ch
            if x0 >= w or y0 >= h:
                continue
            x1, y1 = min(w, x0 + cw), min(h, y0 + ch)
            total = skin = bright = 0
            for y in range(y0, y1, 2):
                for x in range(x0, x1, 2):
                    r, g, b = px[x, y]
                    total += 1
                    if _is_skin(r, g, b):
                        skin += 1
                    if _is_plate_bright(r, g, b):
                        bright += 1
            if not total:
                continue
            if gy < GRID * 0.6 and skin / total > 0.55:
                skin_cells.add((gx, gy))
            if gy >= GRID * 0.55 and bright / total > 0.7:
                plate_cells.add((gx, gy))

    boxes: list[tuple[int, int, int, int]] = []
    for comp in _components(skin_cells):
        if len(comp) >= 2:
            xs = [c[0] for c in comp]
            ys = [c[1] for c in comp]
            boxes.append((min(xs) * cw, min(ys) * ch, (max(xs) + 1) * cw, (max(ys) + 1) * ch))
    for comp in _components(plate_cells):
        xs = [c[0] for c in comp]
        ys = [c[1] for c in comp]
        bw, bh = max(xs) - min(xs) + 1, max(ys) - min(ys) + 1
        if len(comp) >= 2 and 1.8 <= bw / bh <= 7.0:
            boxes.append((min(xs) * cw, min(ys) * ch, (max(xs) + 1) * cw, (max(ys) + 1) * ch))

    boxes.sort(key=lambda b: (b[2] - b[0]) * (b[3] - b[1]))
    budget = w * h * MAX_BLUR_AREA_RATIO
    used = 0.0
    blurred = 0
    for x0, y0, x1, y1 in boxes:
        area = (x1 - x0) * (y1 - y0)
        if used + area > budget:
            continue
        region = clean.crop((x0, y0, min(w, x1), min(h, y1))).filter(
            ImageFilter.GaussianBlur(radius=14)
        )
        clean.paste(region, (x0, y0))
        used += area
        blurred += 1

    buf = io.BytesIO()
    clean.save(buf, format="JPEG", quality=88)
    return PrivacyResult(
        sanitized_bytes=buf.getvalue(), exif_stripped=True, blurred_regions_count=blurred
    )
