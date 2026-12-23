#!/usr/bin/env python3
"""js/animals.js 의 이미지마다 두 파일을 만듭니다.

- js/colliders.js  외곽선을 따서 만든 볼록 다각형 묶음(충돌체)
- js/sprites.js    이미지 원본을 그대로 담은 데이터. index.html 을 파일로 직접 열면
                   브라우저가 이미지 파일로 그린 캔버스의 저장을 막기 때문에, 공유 이미지를 만들려면 필요합니다.

사용법: python3 tools/build_assets.py   (Pillow 필요: pip install pillow)
원본 이미지는 읽기만 하고 바꾸지 않습니다.
"""
import base64
import json
import re
from pathlib import Path

from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
ALPHA = 128        # 이보다 투명한 픽셀은 빈 곳으로 봅니다
TOLERANCE = 1.1    # 외곽선 단순화 허용 오차(px)
SLACK = 1          # 볼록 조각이 그림 밖으로 나가도 되는 폭(px)
MIN_PART = 0.006   # 전체 면적 대비 이보다 작은 조각은 버립니다


def cross(o, a, b):
    return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])


def area(poly):
    return sum(poly[i - 1][0] * p[1] - p[0] * poly[i - 1][1] for i, p in enumerate(poly)) / 2


def solid_pixels(alpha):
    """수염처럼 가는 1~2px 돌기를 없앤 뒤 가장 큰 덩어리만 남깁니다."""
    mask = alpha.point(lambda a: 255 if a >= ALPHA else 0)
    w, h = mask.size
    padded = Image.new("L", (w + 4, h + 4), 0)
    padded.paste(mask, (2, 2))
    opened = padded.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MaxFilter(3))
    px = opened.load()
    left = {(x - 2, y - 2) for y in range(h + 4) for x in range(w + 4) if px[x, y]}
    best = set()
    while left:
        stack = [left.pop()]
        blob = set(stack)
        while stack:
            x, y = stack.pop()
            for n in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                if n in left:
                    left.remove(n)
                    blob.add(n)
                    stack.append(n)
        if len(blob) > len(best):
            best = blob
    return best


def outline(px):
    """픽셀 덩어리의 바깥 경계를 꼭짓점 목록으로 따라갑니다(진행 방향의 오른쪽이 안쪽)."""
    x, y = min(px, key=lambda p: (p[1], p[0]))
    start, d = (x, y), (1, 0)
    pos, points = start, []
    while True:
        points.append(pos)
        pos = (pos[0] + d[0], pos[1] + d[1])
        if pos == start:
            return points
        r = (-d[1], d[0])

        def filled(side):
            cx = pos[0] + (d[0] + side * r[0] - 1) // 2
            cy = pos[1] + (d[1] + side * r[1] - 1) // 2
            return (cx, cy) in px

        if not filled(1):
            d = r
        elif filled(-1):
            d = (-r[0], -r[1])


def simplify(points):
    def rdp(seg):
        a, b = seg[0], seg[-1]
        length = ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2) ** 0.5
        far, k = 0, 0
        for i in range(1, len(seg) - 1):
            dist = abs(cross(a, b, seg[i])) / length
            if dist > far:
                far, k = dist, i
        return [a, b] if far <= TOLERANCE else rdp(seg[: k + 1])[:-1] + rdp(seg[k:])

    far = max(range(len(points)), key=lambda i: (points[i][0] - points[0][0]) ** 2 + (points[i][1] - points[0][1]) ** 2)
    return rdp(points[: far + 1])[:-1] + rdp(points[far:] + points[:1])[:-1]


def triangulate(poly):
    """귀 자르기. 매번 가장 통통한 삼각형부터 잘라 바늘 모양 조각을 줄입니다."""
    idx, tris = list(range(len(poly))), []
    while len(idx) > 3:
        best = None
        for k in range(len(idx)):
            a, b, c = idx[k - 1], idx[k], idx[(k + 1) % len(idx)]
            A, B, C = poly[a], poly[b], poly[c]
            turn = cross(A, B, C)
            if turn < 0 or (turn > 0 and any(
                cross(A, B, poly[p]) >= 0 and cross(B, C, poly[p]) >= 0 and cross(C, A, poly[p]) >= 0
                for p in idx if p not in (a, b, c) and poly[p] not in (A, B, C)
            )):
                continue
            longest = max((U[0] - V[0]) ** 2 + (U[1] - V[1]) ** 2 for U, V in ((A, B), (B, C), (C, A)))
            if best is None or turn / longest > best[0]:
                best = (turn / longest, k, [a, b, c])
        if best is None:
            raise ValueError("외곽선이 스스로 교차합니다")
        idx.pop(best[1])
        if best[0] > 0:
            tris.append(best[2])
    return tris + [idx]


def hull(points):
    points = sorted(set(points))
    if len(points) < 3:
        return points

    def half(seq):
        out = []
        for p in seq:
            while len(out) > 1 and cross(out[-2], out[-1], p) <= 0:
                out.pop()
            out.append(p)
        return out[:-1]

    return half(points) + half(points[::-1])


def covers(poly, x, y):
    return all(cross(poly[i - 1], poly[i], (x, y)) > 0 for i in range(len(poly)))


def convex_parts(poly, solid):
    """삼각형으로 나눈 뒤, 그림 밖으로 SLACK 픽셀 넘게 튀어나오지 않는 한 이웃 조각을 합칩니다."""
    near = {(x + i, y + j) for x, y in solid for i in range(-SLACK, SLACK + 1) for j in range(-SLACK, SLACK + 1)}

    def fits(h):
        xs, ys = [p[0] for p in h], [p[1] for p in h]
        return not any(
            (x, y) not in near and covers(h, x + 0.5, y + 0.5)
            for y in range(min(ys), max(ys)) for x in range(min(xs), max(xs))
        )

    parts = [set(t) for t in triangulate(poly)]
    shape = lambda ids: hull([poly[v] for v in ids])
    refused = set()
    while True:
        parts.sort(key=lambda p: area(shape(p)))   # 작은 조각부터 이웃에 흡수
        found = None
        for i, p in enumerate(parts):
            options = []
            for j, q in enumerate(parts):
                key = frozenset((frozenset(p), frozenset(q)))
                if i == j or len(p & q) < 2 or key in refused:
                    continue
                waste = area(shape(p | q)) - area(shape(p)) - area(shape(q))
                options.append((waste, j, key))
            for _, j, key in sorted(options, key=lambda o: o[0]):
                if fits(shape(p | parts[j])):
                    found = (i, j)
                    break
                refused.add(key)
            if found:
                break
        if not found:
            return [shape(p) for p in parts]
        i, j = found
        joined = parts[i] | parts[j]
        parts = [p for k, p in enumerate(parts) if k not in found] + [joined]


def main():
    source = (ROOT / "js/animals.js").read_text(encoding="utf-8")
    rows = re.findall(r"id: '(\w+)'.*?file: '([^']+)'.*?frame: (\d+)", source)
    out, sprites = [], []
    for key, file, frame in rows:
        frame = int(frame)
        raw = (ROOT / "assets/animals" / file).read_bytes()
        sprites.append(f"  {key}: 'data:image/png;base64,{base64.b64encode(raw).decode()}',")
        image = Image.open(ROOT / "assets/animals" / file).convert("RGBA")
        alpha = image.crop((0, 0, frame, frame)).getchannel("A")
        box = alpha.getbbox()
        solid = solid_pixels(alpha)
        poly = simplify(outline(solid))
        total = area(poly)
        parts = [p for p in convex_parts(poly, solid) if area(p) >= total * MIN_PART]
        data = {"box": box, "parts": [[c for pt in p for c in pt] for p in parts]}
        out.append(f"  {key}: {json.dumps(data, separators=(',', ':'))},")
        print(f"{key:12} 꼭짓점 {len(poly):3}  조각 {len(parts):2}")
    text = (
        "/* tools/build_assets.py 가 만든 파일입니다. 직접 고치지 마세요.\n"
        " * box: 첫 프레임에서 그림이 차지하는 범위 [왼쪽, 위, 오른쪽, 아래]\n"
        " * parts: 볼록 다각형 목록, 각각 [x0, y0, x1, y1, ...] (원본 px) */\n"
        "window.COLLIDERS = {\n" + "\n".join(out) + "\n};\n"
    )
    (ROOT / "js/colliders.js").write_text(text, encoding="utf-8")
    text = (
        "/* tools/build_assets.py 가 만든 파일입니다. assets/animals 의 원본을 그대로 담았습니다. */\n"
        "window.SPRITES = {\n" + "\n".join(sprites) + "\n};\n"
    )
    (ROOT / "js/sprites.js").write_text(text, encoding="utf-8")


if __name__ == "__main__":
    main()
