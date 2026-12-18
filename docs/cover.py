"""Draws the gallery cover, preview.png (1280 x 800), from the screenshots in docs/cover/.

    python3 docs/cover.py

Herdr's mod gallery (herdr.dev/mods) shows the preview.png beside RECIPE.md. Same idea as the
covers of Herdr Power Tools (docs/gallery.py there): the name and what it does on the left, real
screenshots on the right. Needs Pillow and the Ubuntu Sans font (Ubuntu Font Licence; the
fonts-ubuntu package on Debian and Ubuntu, or https://design.ubuntu.com/font).
"""

from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[1]
SHOTS = ROOT / "docs" / "cover"
SIZE = (1280, 800)

# Night blue, with a coral and an amber for what moves, and a teal for what arrives.
INK_TOP, INK_BOTTOM = (10, 16, 30), (17, 28, 46)
CORAL, AMBER, TEAL = (255, 122, 89), (255, 196, 92), (45, 212, 191)
WHITE, MUTED, FAINT = (246, 248, 252), (176, 189, 210), (112, 128, 154)

FONT_DIRS = [Path("/usr/share/fonts/truetype/ubuntu"), Path.home() / ".local/share/fonts", Path.home() / "Library/Fonts", Path("/Library/Fonts")]


def font(file, size, weight):
    for folder in FONT_DIRS:
        path = folder / file
        if path.is_file():
            face = ImageFont.truetype(str(path), size)
            try:
                face.set_variation_by_axes([100, weight] if "Mono" not in file else [weight])
            except (OSError, ValueError):
                pass
            return face
    raise SystemExit(f"Install the Ubuntu Sans font ({file}) first")


def sans(size, weight=400):
    return font("UbuntuSans[wdth,wght].ttf", size, weight)


def mono(size, weight=400):
    return font("UbuntuSansMono[wght].ttf", size, weight)


def glow(canvas, center, radius, color, strength):
    """A soft round light, added onto the canvas."""
    layer = Image.new("RGB", SIZE, (0, 0, 0))
    ImageDraw.Draw(layer).ellipse((center[0] - radius, center[1] - radius, center[0] + radius, center[1] + radius),
                                  fill=tuple(int(c * strength) for c in color))
    return ImageChops.add(canvas, layer.filter(ImageFilter.GaussianBlur(radius * 0.55)))


def background():
    ramp = Image.linear_gradient("L").resize(SIZE)
    canvas = Image.composite(Image.new("RGB", SIZE, INK_BOTTOM), Image.new("RGB", SIZE, INK_TOP), ramp)
    canvas = glow(canvas, (1120, 90), 380, CORAL, 0.20)
    canvas = glow(canvas, (160, 760), 360, TEAL, 0.13)
    canvas = glow(canvas, (760, 470), 260, AMBER, 0.05)
    # A fine dot grid, fading toward the left, where the words are.
    dots = Image.new("L", SIZE, 0)
    d = ImageDraw.Draw(dots)
    for y in range(20, SIZE[1], 28):
        for x in range(20, SIZE[0], 28):
            d.point((x, y), fill=int(46 * min(1, max(0, (x - 360) / 600))))
    return Image.composite(Image.new("RGB", SIZE, (150, 170, 205)), canvas, dots)


def window(canvas, name, at, width, radius=14):
    """A screenshot as a floating window: rounded, with a hairline edge and a long soft shadow."""
    with Image.open(SHOTS / f"{name}.webp") as shot:
        shot = shot.convert("RGB")
        panel = shot.resize((width, round(shot.height * width / shot.width)), Image.Resampling.LANCZOS)
    mask = Image.new("L", panel.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, panel.width - 1, panel.height - 1), radius, fill=255)
    x, y = at
    shadow = Image.new("L", SIZE, 0)
    shadow.paste(mask.point(lambda v: v * 150 // 255), (x, y + 22))
    canvas.paste((2, 5, 12), (0, 0), shadow.filter(ImageFilter.GaussianBlur(26)))
    canvas.paste(panel, (x, y), mask)
    ImageDraw.Draw(canvas, "RGBA").rounded_rectangle((x, y, x + panel.width - 1, y + panel.height - 1), radius,
                                                     outline=(255, 255, 255, 34), width=1)


def arc(draw, start, end, lift):
    """A dashed curve from start to end, rising by `lift`, with a gradient from coral to teal."""
    points = []
    for i in range(121):
        t = i / 120
        mx, my = (start[0] + end[0]) / 2, min(start[1], end[1]) - lift
        x = (1 - t) ** 2 * start[0] + 2 * (1 - t) * t * mx + t ** 2 * end[0]
        y = (1 - t) ** 2 * start[1] + 2 * (1 - t) * t * my + t ** 2 * end[1]
        points.append((x, y, t))
    for i in range(0, len(points) - 1, 4):
        (x1, y1, t), (x2, y2, _) = points[i], points[min(i + 2, len(points) - 1)]
        c = tuple(int(CORAL[k] + (TEAL[k] - CORAL[k]) * t) for k in range(3))
        draw.line((x1, y1, x2, y2), fill=c, width=3)
    return points


def node(draw, center, label, sub, color):
    x, y = center
    draw.rounded_rectangle((x - 30, y - 30, x + 30, y + 30), 16, fill=(24, 36, 58), outline=color, width=2)
    return x, y


def laptop(draw, center, color):
    x, y = center
    draw.rounded_rectangle((x - 15, y - 11, x + 15, y + 8), 3, outline=color, width=3)
    draw.line((x - 21, y + 13, x + 21, y + 13), fill=color, width=3)


def server(draw, center, color):
    x, y = center
    for dy in (-12, 2):
        draw.rounded_rectangle((x - 16, y + dy, x + 16, y + dy + 11), 3, outline=color, width=3)
        draw.ellipse((x + 7, y + dy + 4, x + 10, y + dy + 7), fill=color)


def chip(draw, xy, text, color):
    face = mono(16, 500)
    x, y = xy
    w = face.getlength(text) + 30
    draw.rounded_rectangle((x, y, x + w, y + 34), 17, fill=(color[0], color[1], color[2], 26), outline=(color[0], color[1], color[2], 120), width=1)
    draw.ellipse((x + 13, y + 14, x + 19, y + 20), fill=color)
    draw.text((x + 26, y + 17), text, font=face, fill=WHITE, anchor="lm")
    return x + w + 10


def cover():
    canvas = background()

    # Right: the editor at the back, the tree in front of it, the menu on top.
    window(canvas, "editor", (686, 92), 560)
    window(canvas, "trees", (596, 214), 300)
    window(canvas, "menu", (872, 352), 214, radius=12)

    draw = ImageDraw.Draw(canvas, "RGBA")
    # The label.
    draw.rounded_rectangle((64, 70, 64 + 164, 70 + 34), 17, fill=(255, 122, 89, 34), outline=(255, 122, 89, 150), width=1)
    draw.ellipse((78, 83, 86, 91), fill=CORAL)
    draw.text((96, 87), "HERDR MOD", font=mono(17, 600), fill=(255, 214, 200), anchor="lm")

    # The name, the second word in the accent's gradient.
    title = sans(104, 750)
    draw.text((60, 166), "File", font=title, fill=WHITE, anchor="lt")
    word = Image.new("L", SIZE, 0)
    ImageDraw.Draw(word).text((60, 270), "Transfer", font=title, fill=255, anchor="lt")
    # Coral on the left to amber at the end of the word (about 60 to 480 px).
    ramp = Image.linear_gradient("L").rotate(90).resize((420, SIZE[1]))
    full = Image.new("L", SIZE, 255)
    full.paste(Image.new("L", (60, SIZE[1]), 0), (0, 0))
    full.paste(ramp.transpose(Image.Transpose.FLIP_LEFT_RIGHT), (60, 0))
    shade = Image.composite(Image.new("RGB", SIZE, AMBER), Image.new("RGB", SIZE, CORAL), full)
    canvas.paste(shade, (0, 0), word)

    draw = ImageDraw.Draw(canvas, "RGBA")
    body = sans(30, 400)
    lines = ["Move files between your computer", "and every machine you reach. Edit", "and preview them in the panel."]
    for i, line in enumerate(lines):
        draw.text((64, 410 + i * 42), line, font=body, fill=MUTED, anchor="lt")

    # This computer ⇄ any machine.
    a, b = (98, 620), (452, 620)
    arc(draw, (a[0] + 34, a[1] - 8), (b[0] - 34, b[1] - 8), 58)
    node(draw, a, "", "", CORAL)
    laptop(draw, a, CORAL)
    node(draw, b, "", "", TEAL)
    server(draw, b, TEAL)
    small = sans(17, 500)
    draw.text((a[0], a[1] + 46), "this computer", font=small, fill=FAINT, anchor="mt")
    draw.text((b[0], b[1] + 46), "ssh · Coder · herdr-core", font=small, fill=FAINT, anchor="mt")
    draw.text(((a[0] + b[0]) / 2, a[1] - 50), "rsync · tar · gzip · 4 streams", font=mono(15, 500), fill=(255, 196, 160), anchor="mm")

    # What else it does.
    x = 64
    for text, color in (("editor + previews", AMBER), ("two trees", TEAL), ("@ add to chat", CORAL)):
        x = chip(draw, (x, 718), text, color)
    return canvas


if __name__ == "__main__":
    out = ROOT / "preview.png"
    cover().save(out, optimize=True)
    print(f"wrote {out.relative_to(ROOT)}")
