"""Audit read-only catalog image responses and export local quality evidence."""

import argparse
import hashlib
import io
import json
import math
from collections import Counter, defaultdict
from html import escape
from pathlib import Path
from urllib.parse import quote, urljoin
from urllib.request import urlopen

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageOps, ImageStat

DEMO_SLUG = "real-mizuno-monarcida-neo-iii-select"
ANGLE_LABELS = ("Má ngoài", "Má trong", "Mặt trên", "Mặt đế", "Gót", "Chính diện")


def fetch(url):
    with urlopen(url, timeout=15) as response:
        return response.read()


def inspect_image(raw):
    with Image.open(io.BytesIO(raw)) as original:
        original.load()
        rgb = original.convert("RGB")
        preview = ImageOps.contain(rgb, (512, 512))
        w, h = preview.size
        corners = [
            preview.getpixel((x, y))
            for x, y in [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)]
        ]
        bg = tuple(round(sum(c[channel] for c in corners) / 4) for channel in range(3))
        delta = ImageChops.difference(preview, Image.new("RGB", preview.size, bg))
        r, g, b = delta.split()
        mask = ImageChops.lighter(ImageChops.lighter(r, g), b)
        alpha = original.convert("RGBA").getchannel("A")
        has_alpha = alpha.getextrema()[0] < 255
        if has_alpha:
            mask = alpha.resize(preview.size)
        bounds = mask.point(lambda value: 255 if value > 20 else 0).getbbox()
        target = preview.crop(bounds) if bounds else preview
        edges = target.convert("L").filter(
            ImageFilter.Kernel(
                (3, 3), (0, 1, 0, 1, -4, 1, 0, 1, 0), scale=1, offset=128
            )
        )
        if edges.width > 2 and edges.height > 2:
            edges = edges.crop((1, 1, edges.width - 1, edges.height - 1))
        score = round(ImageStat.Stat(edges).var[0], 2)
        flags = []
        if min(original.size) < 800:
            flags.append("low resolution")
        if score < 35:
            flags.append("possible blur")
        if not bounds:
            flags.append("undetected foreground")
        return {
            "width": original.width,
            "height": original.height,
            "aspect_ratio": round(original.width / original.height, 5),
            "bytes": len(raw),
            "format": original.format,
            "edge_variance": score,
            "alpha": has_alpha,
            "background_corners_rgb": corners,
            "foreground_box_normalized": (
                [round(value / size, 3) for value, size in zip(bounds, (w, h, w, h))]
                if bounds
                else None
            ),
            "sha256": hashlib.sha256(raw).hexdigest(),
            "pixel_sha256": hashlib.sha256(
                f"{original.width}x{original.height}:".encode()
                + original.convert("RGBA").tobytes()
            ).hexdigest(),
            "flags": flags,
        }


def audit_sequence(manifest, product, color, records):
    errors = []
    frames = manifest.get("frames", [])
    if manifest.get("product_id") != product["id"] or manifest.get("color") != color:
        errors.append("manifest product/color mismatch")
    if not 36 <= len(frames) <= 72:
        errors.append("need 36–72 original frames")
    actual = {row["id"]: row for row in records if row["color"] == color}
    used = set()
    for index, frame in enumerate(frames):
        angle = frame.get("angle")
        if (
            frame.get("frame_index") != index
            or not isinstance(angle, (int, float))
            or not math.isfinite(angle)
            or abs(angle - index * 360 / len(frames)) > 0.05
        ):
            errors.append(f"frame {index}: angle or index out of order")
        row = actual.get(frame.get("image_id"))
        if not row or row["variant_id"] != frame.get("variant_id"):
            errors.append(f"frame {index}: missing image or wrong variant")
        elif "pixel_sha256" not in row or row["flags"] or row["pixel_sha256"] in used:
            errors.append(f"frame {index}: duplicate, unavailable or flagged photo")
        else:
            used.add(row["pixel_sha256"])
    return errors


def annotate_layout(records):
    by_color = defaultdict(list)
    for row in records:
        if "aspect_ratio" in row:
            by_color[row["color"]].append(row)
    for group in by_color.values():
        if len(group) < 2:
            continue
        common_ratio = Counter(row["aspect_ratio"] for row in group).most_common(1)[0][
            0
        ]
        for row in group:
            if abs(row["aspect_ratio"] / common_ratio - 1) > 0.05:
                row["flags"].append("canvas aspect ratio outlier")
            bounds = row["foreground_box_normalized"]
            # Use a separate diagnostic for dramatic framing differences.
            # Side, heel and sole have naturally different projected dimensions.
            if bounds and max(bounds[2] - bounds[0], bounds[3] - bounds[1]) < 0.55:
                row["flags"].append("foreground unusually small")
            if bounds and (min(bounds[:2]) < 0.01 or max(bounds[2:]) > 0.99):
                row["flags"].append("foreground touches canvas edge")


def make_comparison(output, files):
    panels = [(label, path) for label, path in files if path.exists()]
    if not panels:
        return
    sheet = Image.new("RGB", (len(panels) * 480, 520), "#ffffff")
    draw = ImageDraw.Draw(sheet)
    for index, (label, path) in enumerate(panels):
        with Image.open(path) as photo:
            photo = ImageOps.contain(photo.convert("RGB"), (470, 470))
            sheet.paste(photo, (index * 480 + (480 - photo.width) // 2, 38))
            draw.text((index * 480 + 12, 12), label, fill="#222222")
    sheet.save(output / "before-after-comparison.png")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", default="http://127.0.0.1:8000/")
    parser.add_argument("--slug", default=DEMO_SLUG)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument(
        "--sequence", type=Path, help="Optional ordered capture manifest"
    )
    args = parser.parse_args()
    output = args.output
    originals = output / "originals"
    originals.mkdir(parents=True, exist_ok=True)
    base_url = args.base_url.rstrip("/") + "/"
    product = json.loads(
        fetch(urljoin(base_url, f"products/{quote(args.slug, safe='')}"))
    )
    variants = {variant["id"]: variant["color"] for variant in product["variants"]}
    seen = {}
    records = []
    for image in product["images"]:
        color = variants.get(image["variant_id"])
        suffix = image["alt_text"].rsplit(" - ", 1)[-1]
        row = {
            "id": image["id"],
            "product_id": product["id"],
            "variant_id": image["variant_id"],
            "color": color,
            "angle_label": suffix if suffix in ANGLE_LABELS else None,
            "sort_order": image["sort_order"],
            "url": image["url"],
        }
        try:
            raw = fetch(urljoin(base_url, row["url"]))
            row.update(inspect_image(raw))
            filename = f"{row['id']}.{row['format'].lower()}"
            path = originals / filename
            # Write byte-identical copies to the report directory, never the source.
            path.write_bytes(raw)
            row["original"] = f"originals/{filename}"
            duplicate = seen.get(row["pixel_sha256"])
            if duplicate:
                row["flags"].append(f"duplicate pixels: {duplicate}")
            seen[row["pixel_sha256"]] = row["id"]
        except (OSError, ValueError, Image.DecompressionBombError) as error:
            row["flags"] = [f"unavailable or invalid image: {error}"]
        if row["variant_id"] and color is None:
            row["flags"].append("variant not present in the public detail response")
        records.append(row)
    annotate_layout(records)
    colors = sorted(set(variants.values()))
    modes = {
        color: (
            "multi-angle"
            if sum(
                "original" in row
                and row["color"] in (color, None)
                and (row["color"] is not None or row["variant_id"] is None)
                for row in records
            )
            > 1
            else "single-image or unavailable"
        )
        for color in colors
    }
    sequence_errors = None
    if args.sequence:
        manifest = json.loads(args.sequence.read_text(encoding="utf-8-sig"))
        sequence_errors = audit_sequence(manifest, product, manifest["color"], records)
    report = {
        "slug": args.slug,
        "product_id": product["id"],
        "gallery_modes": modes,
        "sequence_errors": sequence_errors,
        "records": records,
    }
    (output / "quality-report.json").write_text(
        json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    blocks = []
    for row in records:
        link = row.get("original")
        thumb = f'<img src="{escape(link)}" loading="lazy" alt="">' if link else ""
        details = escape(json.dumps(row, indent=2, ensure_ascii=False))
        blocks.append(f"<article>{thumb}<pre>{details}</pre></article>")
    (output / "quality-report.html").write_text(
        "<!doctype html><html lang='vi'><meta charset='utf-8'>"
        "<title>Product Viewer</title><style>body{font:16px system-ui;padding:1rem}"
        "article{display:flex;flex-wrap:wrap;"
        "gap:1rem;border-bottom:1px solid #ccc}img{width:240px;object-fit:contain}"
        "pre{white-space:pre-wrap;overflow-wrap:anywhere}</style>"
        f"<h1>{escape(product['name'])}</h1>"
        f"<p>{escape(str(modes))}</p>"
        + (
            f"<p>{escape(str(sequence_errors))}</p>"
            if sequence_errors is not None
            else ""
        )
        + "".join(blocks)
        + "</html>",
        encoding="utf-8",
    )
    make_comparison(
        output,
        [
            ("Original", output / "before-original.png"),
            ("Previous GLB viewer", output / "before-viewer.png"),
            ("New photo viewer", output / "after-white-pink-side.png"),
        ],
    )
    print(
        json.dumps(
            {
                "images": len(records),
                "flagged": sum(bool(row["flags"]) for row in records),
                "modes": modes,
                "sequence_errors": sequence_errors,
            },
            ensure_ascii=True,
        )
    )
    return int(any("original" not in row for row in records) or bool(sequence_errors))


if __name__ == "__main__":
    raise SystemExit(main())
