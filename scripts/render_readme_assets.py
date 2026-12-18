"""Bake consistent rounded frames for the current README screenshot gallery.

Capture scripts write unframed PNGs to ``brand/readme/raw`` from the running app
using synthetic data. This script crops/scales them, adds a soft border and shadow
that survive GitHub's sanitized Markdown, and writes the committed gallery.
"""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "brand" / "readme" / "raw"
OUT = ROOT / "brand" / "readme" / "gallery"
OUT.mkdir(parents=True, exist_ok=True)

# Final gallery name -> raw capture name.
ASSETS: dict[str, str] = {
    "landing-light": "landing-light",
    "landing-dark": "landing-dark",
    "landing-mobile": "landing-mobile",
    "join-mobile": "join-mobile",
    "professor-home": "professor-home",
    "course": "course",
    "professor-live": "professor-live",
    "presentation": "presentation",
    "student-mobile": "student-mobile",
    "student-ended-mobile": "student-ended-mobile",
    "summary": "summary",
    "brief": "brief",
    "replay": "replay-evidence",
    "gapcards": "gapcards-evidence",
    "cohort": "cohort",
    "autonomy": "autonomy",
    "privacy": "privacy",
}

MAX_WIDTH = 1160
MOBILE_WIDTH = 440
MINT = (234, 242, 239, 255)


def prepared(source: Path, *, mobile: bool) -> Image.Image:
    image = Image.open(source).convert("RGBA")
    limit = MOBILE_WIDTH if mobile else MAX_WIDTH
    if image.width > limit:
        height = round(image.height * limit / image.width)
        image = image.resize((limit, height), Image.Resampling.LANCZOS)
    return image


def frame(source: Path, *, radius: int, padding: int, mobile: bool) -> Image.Image:
    image = prepared(source, mobile=mobile)
    shadow_margin = 28
    width = image.width + padding * 2 + shadow_margin * 2
    height = image.height + padding * 2 + shadow_margin * 2
    canvas = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    shadow = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle(
        (shadow_margin, shadow_margin + 10, width - shadow_margin, height - shadow_margin + 10),
        radius=radius + padding,
        fill=(18, 44, 52, 70),
    )
    canvas.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(18)))
    mask = Image.new("L", image.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, image.width, image.height), radius=radius, fill=255)
    panel = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    panel.paste(image, (shadow_margin + padding, shadow_margin + padding), mask)
    ImageDraw.Draw(panel).rounded_rectangle(
        (
            shadow_margin + padding - 1,
            shadow_margin + padding - 1,
            width - shadow_margin - padding,
            height - shadow_margin - padding,
        ),
        radius=radius + 1,
        outline=(18, 44, 52, 36),
        width=1,
    )
    canvas.alpha_composite(panel)
    return canvas


def composite() -> None:
    professor = Image.open(OUT / "professor-live.png").convert("RGBA")
    student = Image.open(OUT / "student-mobile.png").convert("RGBA")
    canvas = Image.new("RGBA", (1600, 1080), MINT)
    decoration = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(decoration)
    for radius in range(500, 0, -20):
        draw.ellipse(
            (1040 - radius, 90 - radius, 1600 + radius, 650 + radius),
            fill=(255, 112, 166, max(0, 11 - radius // 50)),
        )
    canvas = Image.alpha_composite(canvas, decoration)
    professor.thumbnail((1110, 820), Image.Resampling.LANCZOS)
    student.thumbnail((330, 760), Image.Resampling.LANCZOS)
    canvas.alpha_composite(professor, (42, 155))
    canvas.alpha_composite(student, (1220, 145))
    canvas.convert("RGB").save(OUT / "experience-composite.png", optimize=True)


def build() -> None:
    missing: list[str] = []
    for final_name, raw_name in ASSETS.items():
        source = RAW / f"{raw_name}.png"
        if not source.exists():
            missing.append(str(source))
            continue
        mobile = final_name in {"landing-mobile", "join-mobile", "student-mobile", "student-ended-mobile"}
        result = frame(
            source,
            radius=28 if mobile else 22,
            padding=18 if mobile else 24,
            mobile=mobile,
        )
        result.save(OUT / f"{final_name}.png", optimize=True)
        print(f"framed {final_name}: {result.width}x{result.height}")
    if missing:
        raise SystemExit("Missing raw captures (run the capture scripts first):\n" + "\n".join(missing))
    composite()
    print(f"composite: {(OUT / 'experience-composite.png').stat().st_size} bytes")


if __name__ == "__main__":
    build()
