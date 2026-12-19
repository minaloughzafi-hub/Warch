"""Creates the Android launcher icons from icon.png (run after `npx cap add android`)."""
import os
from PIL import Image, ImageDraw

SRC = "icon.png"
RES = "android/app/src/main/res"
BG = "#1D5C49"
LEGACY = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
FOREGROUND = {"mdpi": 108, "hdpi": 162, "xhdpi": 216, "xxhdpi": 324, "xxxhdpi": 432}

img = Image.open(SRC).convert("RGBA")


def masked(size, shape):
    im = img.resize((size, size), Image.LANCZOS)
    mask = Image.new("L", (size * 4, size * 4), 0)
    d = ImageDraw.Draw(mask)
    box = [0, 0, size * 4 - 1, size * 4 - 1]
    if shape == "round":
        d.ellipse(box, fill=255)
    else:
        d.rounded_rectangle(box, radius=size * 4 // 5, fill=255)
    im.putalpha(mask.resize((size, size), Image.LANCZOS))
    return im


for density, size in LEGACY.items():
    folder = f"{RES}/mipmap-{density}"
    os.makedirs(folder, exist_ok=True)
    masked(size, "square").save(f"{folder}/ic_launcher.png")
    masked(size, "round").save(f"{folder}/ic_launcher_round.png")
    fg = FOREGROUND[density]
    img.resize((fg, fg), Image.LANCZOS).save(f"{folder}/ic_launcher_foreground.png")

os.makedirs(f"{RES}/values", exist_ok=True)
with open(f"{RES}/values/ic_launcher_background.xml", "w", encoding="utf-8") as f:
    f.write(f'<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">{BG}</color>\n</resources>\n')
print("icons done")
