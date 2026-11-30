"""슬래셔 스프라이트 — 사용자 제공 원본(assets/slasher/슬래셔 앞뒤.png, 204x128: 왼쪽 앞모습 / 오른쪽 뒷모습)을 잘라 게임용으로
python tools/gen_slasher_sprites.py → assets/slasher/
  front.png / back.png  원본 해상도 그대로 잘라냄 (발 = 그림 맨 아래, 같은 높이). 게임에서 scale 0.44 → 약 56px
  portrait.png          얼굴 부분 64x64 (원본 해상도)
원본 파일은 수정하지 않음 (겐지·잭오랜턴과 같은 방식)"""
from PIL import Image
import numpy as np, os, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))) if len(sys.argv) < 2 else sys.argv[1]
DIR = os.path.join(ROOT, 'assets', 'slasher')
src = Image.open(os.path.join(DIR, '슬래셔 앞뒤.png')).convert('RGBA')
def crop_bbox(img):
    a = np.asarray(img)[..., 3] > 0; ys, xs = np.where(a)
    return img.crop((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1))
H = src.height
front = crop_bbox(src.crop((0, 0, 108, H)))
back = crop_bbox(src.crop((108, 0, src.width, H)))
def pad_h(img, h):
    o = Image.new('RGBA', (img.width, h), (0, 0, 0, 0)); o.alpha_composite(img, (0, h - img.height)); return o
hh = max(front.height, back.height); front = pad_h(front, hh); back = pad_h(back, hh)
front.save(os.path.join(DIR, 'front.png')); back.save(os.path.join(DIR, 'back.png'))
print('front', front.size, 'back', back.size)
# 초상화: 투구 뿔 아래 ~ 마스크·목 (정사각 64, 겐지와 같은 크기)
por = front.crop((4, 14, 68, 78)); por.save(os.path.join(DIR, 'portrait.png'))
print('portrait', por.size)

# ---------- 낫 칼날 (참고: 검붉은 거대한 낫 + 붉은 불꽃). 코드로 그린 도트 48x48, 회전 중심 = 그림 중심 ----------
import math
OUT = (22, 8, 12); D0 = (52, 14, 20); D1 = (84, 22, 28); D2 = (118, 30, 36); EDGE = (214, 48, 52); EDGE2 = (255, 120, 110)
F0 = (170, 16, 20); F1 = (226, 34, 30); F2 = (255, 86, 60); GEM = (255, 40, 50); GEMH = (255, 170, 160); HUB0 = (40, 30, 34); HUB1 = (92, 80, 86)
N = 48; C = (N - 1) / 2
img = np.zeros((N, N, 4), np.uint8)
def put(x, y, col, a=255):
    if 0 <= x < N and 0 <= y < N: img[y, x, :3] = col; img[y, x, 3] = a
def h(x, y):  # 결정적 잡음 (그림 생성용)
    v = math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return v - math.floor(v)
RA, RB, BX, BY = 19.5, 16.0, -9.0, 3.0       # 바깥 원(중심 0,0) 안 & 안쪽 원(중심 BX,BY) 밖 = 초승달 (볼록한 쪽이 오른쪽 위)
blade = np.zeros((N, N), bool)
for y in range(N):
    for x in range(N):
        dx, dy = x - C, y - C
        if math.hypot(dx, dy) <= RA and math.hypot(dx - BX, dy - BY) > RB: blade[y, x] = True
# 불꽃 (바깥 둘레를 따라 일렁이는 붉은 혀)
for y in range(N):
    for x in range(N):
        dx, dy = x - C, y - C; r = math.hypot(dx, dy); a = math.atan2(dy, dx)
        if blade[y, x] or r < RA or math.hypot(dx - BX, dy - BY) <= RB - 2: continue
        tongue = 2.2 + 2.6 * (0.5 + 0.5 * math.sin(a * 7 + 1.3)) + 1.2 * h(round(a * 9), 3)
        if r - RA < tongue and -1.75 < a < 1.55:
            k = (r - RA) / tongue
            put(x, y, F2 if k < 0.3 else F1 if k < 0.65 else F0, 255 if k < 0.8 else 170)
# 칼날 몸통: 바깥(등)쪽 어둡고, 안쪽 날 근처 밝아짐 + 날 선
for y in range(N):
    for x in range(N):
        if not blade[y, x]: continue
        dx, dy = x - C, y - C; dIn = math.hypot(dx - BX, dy - BY) - RB; dOut = RA - math.hypot(dx, dy)
        col = D0
        if dIn < 5: col = D1
        if dIn < 2.6: col = D2
        if dIn < 1.4: col = EDGE
        if dIn < 0.7 and (x + y) % 3 == 0: col = EDGE2
        if dOut < 1.0: col = OUT
        put(x, y, col)
# 등의 톱니 (참고 그림의 들쭉날쭉한 등): 바깥 둘레에 어두운 이빨 몇 개
for k in range(6):
    a = -2.2 + k * 0.62
    for t in range(3):
        rr = RA + t; xx = round(C + math.cos(a + t * 0.08) * rr); yy = round(C + math.sin(a + t * 0.08) * rr)
        put(xx, yy, OUT if t < 2 else D0)
# 홈 (붉은 보석 박힌 자루 끝): 초승달 뿌리 쪽
gx, gy = round(C + math.cos(-1.45) * 16), round(C + math.sin(-1.45) * 16)
for y in range(gy - 3, gy + 4):
    for x in range(gx - 3, gx + 4):
        d = math.hypot(x - gx, y - gy)
        if d <= 3.4: put(x, y, OUT if d > 2.6 else HUB1 if d > 1.6 else GEM)
put(gx - 1, gy - 1, GEMH)
# 외곽선 1px
a = img[..., 3] > 0; o = img.copy()
for y in range(N):
    for x in range(N):
        if a[y, x]: continue
        if any(0 <= x + ex < N and 0 <= y + ey < N and a[y + ey, x + ex] and tuple(img[y + ey, x + ex, :3]) not in (F0, F1, F2) for ex, ey in ((1, 0), (-1, 0), (0, 1), (0, -1))): o[y, x] = (*OUT, 255)
Image.fromarray(o, 'RGBA').save(os.path.join(DIR, 'blade.png'))
print('blade', (N, N))
