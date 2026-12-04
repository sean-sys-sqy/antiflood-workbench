"""Local image forensics: EXIF metadata, brightness/size checks, and 64-bit dHash dedup."""

from __future__ import annotations

import io
from dataclasses import dataclass
from typing import Any

from PIL import ExifTags, Image, ImageStat


@dataclass
class ForensicsResult:
    valid_image: bool
    width: int
    height: int
    file_size_bytes: int
    mean_brightness: float
    exif_present: bool
    camera_model: str | None
    captured_at: str | None
    exif_gps_present: bool
    dhash: str | None
    duplicate_poi_id: str | None
    duplicate_hamming_distance: int | None

    def to_dict(self) -> dict[str, Any]:
        return {
            "valid_image": self.valid_image,
            "width": self.width,
            "height": self.height,
            "file_size_bytes": self.file_size_bytes,
            "mean_brightness": self.mean_brightness,
            "exif_present": self.exif_present,
            "camera_model": self.camera_model,
            "captured_at": self.captured_at,
            "exif_gps_present": self.exif_gps_present,
            "dhash": self.dhash,
            "duplicate_poi_id": self.duplicate_poi_id,
            "duplicate_hamming_distance": self.duplicate_hamming_distance,
        }


def compute_dhash(image: Image.Image) -> str:
    """Compute a 64-bit difference hash (dHash) returned as a 16-char hex string."""
    gray = image.convert("L").resize((9, 8), Image.Resampling.LANCZOS)
    pixels = list(gray.getdata())
    bits = 0
    for row in range(8):
        row_offset = row * 9
        for col in range(8):
            left = pixels[row_offset + col]
            right = pixels[row_offset + col + 1]
            bits = (bits << 1) | (1 if left > right else 0)
    return f"{bits:016x}"


def hamming_distance_hex(hash_a: str, hash_b: str) -> int:
    return (int(hash_a, 16) ^ int(hash_b, 16)).bit_count()


def analyze_image_bytes(
    image_bytes: bytes | None,
    existing_hashes: list[tuple[str, str]],
    max_duplicate_distance: int = 8,
) -> ForensicsResult:
    """Run local forensic checks without rejecting browser-stripped EXIF photos."""
    if not image_bytes:
        return ForensicsResult(
            valid_image=False,
            width=0,
            height=0,
            file_size_bytes=0,
            mean_brightness=0.0,
            exif_present=False,
            camera_model=None,
            captured_at=None,
            exif_gps_present=False,
            dhash=None,
            duplicate_poi_id=None,
            duplicate_hamming_distance=None,
        )

    try:
        with Image.open(io.BytesIO(image_bytes)) as img:
            width, height = img.size
            rgb = img.convert("RGB")
            stat = ImageStat.Stat(rgb.convert("L"))
            mean_brightness = round(float(stat.mean[0]), 1)
            dhash = compute_dhash(img)

            exif = img.getexif()
            exif_dict = (
                {ExifTags.TAGS.get(k, k): v for k, v in exif.items()} if exif else {}
            )
            exif_present = len(exif_dict) > 0
            camera_model = (
                str(exif_dict.get("Model") or exif_dict.get("Make") or "").strip() or None
            )
            captured_at = (
                str(
                    exif_dict.get("DateTimeOriginal") or exif_dict.get("DateTime") or ""
                ).strip()
                or None
            )
            exif_gps_present = "GPSInfo" in exif_dict

        dup_id: str | None = None
        dup_dist: int | None = None
        for poi_id, existing_hash in existing_hashes:
            if not existing_hash:
                continue
            dist = hamming_distance_hex(dhash, existing_hash)
            if dist <= max_duplicate_distance and (dup_dist is None or dist < dup_dist):
                dup_id = poi_id
                dup_dist = dist

        return ForensicsResult(
            valid_image=True,
            width=width,
            height=height,
            file_size_bytes=len(image_bytes),
            mean_brightness=mean_brightness,
            exif_present=exif_present,
            camera_model=camera_model,
            captured_at=captured_at,
            exif_gps_present=exif_gps_present,
            dhash=dhash,
            duplicate_poi_id=dup_id,
            duplicate_hamming_distance=dup_dist,
        )
    except Exception:
        return ForensicsResult(
            valid_image=False,
            width=0,
            height=0,
            file_size_bytes=len(image_bytes),
            mean_brightness=0.0,
            exif_present=False,
            camera_model=None,
            captured_at=None,
            exif_gps_present=False,
            dhash=None,
            duplicate_poi_id=None,
            duplicate_hamming_distance=None,
        )
