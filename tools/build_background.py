#!/usr/bin/env python3
"""assets/background 의 타일에서 발판과 바다 그림을 만들어 js/background.js 에 담습니다.

사용법: python3 tools/build_background.py   (Pillow 필요: pip install pillow)
원본 타일은 읽기만 하고 바꾸지 않습니다. 만든 그림은 원본의 2배 크기로 그립니다.
"""
import base64
import io
import random
from pathlib import Path

from PIL import Image, ImageChops, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
TILES = ROOT / "assets/background"
OUTLINE = (74, 46, 36, 255)
SIZE = (140, 200)              # 발판 그림 크기(px). 2배로 그리면 윗면이 physics.js 의 platformHalf * 2 와 같습니다
GRASS = (1184, 728, 1216, 760)
ROCK = (1184, 791, 1216, 807)
FRAMES, FRAME_STEP = 32, 96    # 물 타일은 96px 간격으로 32장이 이어집니다


def edge(y):
    """발판 옆면이 안으로 들어간 정도(px). 깊이 30px 까지는 충돌체와 같은 기울기입니다."""
    return 15 * y / 30 if y < 30 else 15 + (y - 30) * 0.05


def island():
    sheet = Image.open(TILES / "NatureRMXP.png").convert("RGBA")
    grass, rock = sheet.crop(GRASS), sheet.crop(ROCK)
    w, h = SIZE
    image = Image.new("RGBA", SIZE)
    y = row = 0
    while y < h:
        tile = rock if row else grass
        for x in range(-(row * 9 % tile.width), w, tile.width):
            image.paste(tile, (x, y))
        y += tile.height
        row += 1

    mask = Image.new("L", SIZE)
    dice, rough = random.Random(4), 0
    for y in range(h):
        if y % 3 == 0:
            rough = dice.choice([0, 0, 1, 1, 2]) if y > 6 else 0
        start = int(edge(y)) + rough
        mask.paste(255, (start, y, w - start, y + 1))
    border = ImageChops.subtract(mask, mask.filter(ImageFilter.MinFilter(3)))
    border.paste(0, (2, 0, w - 2, 2))   # 풀이 난 윗면에는 테두리를 넣지 않습니다
    image.paste(OUTLINE, (0, 0), border)
    image.putalpha(mask)
    return image


def frames(name, x, y):
    """물 타일의 애니메이션 32장을 한 줄로 모읍니다."""
    sheet = Image.open(TILES / name).convert("RGBA")
    strip = Image.new("RGBA", (32 * FRAMES, 32))
    for i in range(FRAMES):
        left = x + i * FRAME_STEP
        strip.paste(sheet.crop((left, y, left + 32, y + 32)), (i * 32, 0))
    return strip


def data_uri(image):
    buffer = io.BytesIO()
    image.save(buffer, "PNG", optimize=True)
    return "data:image/png;base64," + base64.b64encode(buffer.getvalue()).decode()


def main():
    images = {"island": island(), "sea": frames("HGSS Sea.png", 0, 0), "foam": frames("HGSS Waves.png", 32, 32)}
    text = (
        "/* tools/build_background.py 가 만든 파일입니다. 직접 고치지 마세요. */\n"
        "window.BACKGROUND = {\n" + "".join(f"  {k}: '{data_uri(v)}',\n" for k, v in images.items()) + "};\n"
    )
    (ROOT / "js/background.js").write_text(text, encoding="utf-8")


if __name__ == "__main__":
    main()
