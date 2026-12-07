"""python tools/gen_simyoung_sprites.py → assets/simyoung/sy_*.png (sy_run1~4 = 원본 Sim_Run1~4 달리기)
심영 원본(assets/simyoung/연설.png·병원에서 쉬기.png: 50칸 도트를 5.4배 키운 270px)은 칸 가운데 표본으로 1칸=1px 로 되돌림 (nearest).
뒷모습·전위대·의사양반은 생성 그림(tools/simyoung_src/*_gen.png, 배경 제거됨)을 목표 키에 맞춰 칸 최빈색으로 축소
(뒷모습은 앞모습 팔레트로 맞추고 앞모습과 같은 높이 49px, 발 아래 정렬). 원본 파일은 읽기만 함"""
import os
import numpy as np
from PIL import Image
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
A = os.path.join(ROOT, 'assets', 'simyoung'); G = os.path.join(ROOT, 'tools', 'simyoung_src')

def native(p, n=50):
    a = np.array(Image.open(p).convert('RGBA')); s = a.shape[0] / n
    idx = (np.arange(n) * s + s / 2).astype(int); m = a[idx][:, idx].copy(); m[m[..., 3] < 128] = 0; m[m[..., 3] >= 128, 3] = 255
    im = Image.fromarray(m); return im.crop(im.getbbox())

def shrink(p, H, pal=None):
    g = np.array(Image.open(p).convert('RGBA')); bb = Image.fromarray(g).getbbox(); g = g[bb[1]:bb[3], bb[0]:bb[2]]
    k = g.shape[0] / H; W = max(1, round(g.shape[1] / k)); o = np.zeros((H, W, 4), np.uint8)
    for y in range(H):
        for x in range(W):
            c = g[int(y * k):max(int(y * k) + 1, int((y + 1) * k)), int(x * k):max(int(x * k) + 1, int((x + 1) * k))].reshape(-1, 4)
            op = c[c[:, 3] >= 128]
            if len(op) < len(c) * 0.45: continue
            if pal is not None:
                q = ((op[:, :3].astype(int)[:, None, :] - pal[None]) ** 2).sum(2).argmin(1); o[y, x, :3] = pal[np.bincount(q).argmax()]
            else:
                q = (op[:, :3] // 24).astype(int); key = q[:, 0] * 10000 + q[:, 1] * 100 + q[:, 2]
                v, n = np.unique(key, return_counts=True); o[y, x, :3] = op[key == v[n.argmax()], :3].mean(0).astype(np.uint8)
            o[y, x, 3] = 255
    im = Image.fromarray(o); return im.crop(im.getbbox())

front = native(os.path.join(A, '연설.png'))
pal = np.array(sorted({tuple(c) for c in np.array(front).reshape(-1, 4) if c[3] == 255}))[:, :3].astype(int)
back = shrink(os.path.join(G, 'back_gen.png'), front.height, pal)
H = max(front.height, back.height)
def pad(im): c = Image.new('RGBA', (im.width, H)); c.paste(im, (0, H - im.height)); return c
pad(front).save(os.path.join(A, 'sy_front.png')); pad(back).save(os.path.join(A, 'sy_back.png'))
P = min(front.width, 30); x0 = (front.width - P) // 2; front.crop((x0, 0, x0 + P, P)).save(os.path.join(A, 'sy_portrait.png'))
native(os.path.join(A, '병원에서 쉬기.png')).save(os.path.join(A, 'sy_rest.png'))
shrink(os.path.join(G, 'guard_gen.png'), 34).save(os.path.join(A, 'sy_guard.png'))
shrink(os.path.join(G, 'doctor_gen.png'), 42).save(os.path.join(A, 'sy_doctor.png'))
# 달리기 프레임: 원본 Sim_Run1~4.png 를 같은 방식(50칸 → 1칸=1px)으로 되돌리고, 네 장의 합친 영역으로 같은 크기·같은 발 위치(아래)로 자름
def native_full(p, n=50):
    a = np.array(Image.open(p).convert('RGBA')); s = a.shape[0] / n
    idx = (np.arange(n) * s + s / 2).astype(int); m = a[idx][:, idx].copy(); m[m[..., 3] < 128] = 0; m[m[..., 3] >= 128, 3] = 255
    return Image.fromarray(m)
runs = [native_full(os.path.join(A, 'Sim_Run%d.png' % i)) for i in range(1, 5)]
x0 = min(r.getbbox()[0] for r in runs); y0 = min(r.getbbox()[1] for r in runs); x1 = max(r.getbbox()[2] for r in runs); y1 = max(r.getbbox()[3] for r in runs)
for i, r in enumerate(runs, 1): r.crop((x0, y0, x1, y1)).save(os.path.join(A, 'sy_run%d.png' % i))
print('ok', front.size, back.size, 'run', (x1 - x0, y1 - y0))

# 달리기 뒷모습(위로 달릴 때): 생성 그림 tools/simyoung_src/runback1~4_gen.png (Sim_Run1~4 와 같은 동작을 뒤에서 본 것, 배경 제거됨).
# 네 장이 같은 크기가 되도록 같은 배율(네 장 평균 높이 = 기존 뒷모습 높이 49px)로 줄이고, 앞모습 팔레트로 맞춤,
# 발(맨 아래) 정렬·몸통(남색) 가운데 정렬로 같은 캔버스에 담음
def shrink_k(g, k, pal):
    H = max(1, round(g.shape[0] / k)); W = max(1, round(g.shape[1] / k)); o = np.zeros((H, W, 4), np.uint8)
    for y in range(H):
        for x in range(W):
            c = g[int(y * k):max(int(y * k) + 1, int((y + 1) * k)), int(x * k):max(int(x * k) + 1, int((x + 1) * k))].reshape(-1, 4)
            op = c[c[:, 3] >= 128]
            if len(op) < len(c) * 0.45: continue
            q = ((op[:, :3].astype(int)[:, None, :] - pal[None]) ** 2).sum(2).argmin(1); o[y, x, :3] = pal[np.bincount(q).argmax()]; o[y, x, 3] = 255
    im = Image.fromarray(o); return im.crop(im.getbbox())
rbg = []
for i in range(1, 5):
    g = np.array(Image.open(os.path.join(G, 'runback%d_gen.png' % i)).convert('RGBA')); bb = Image.fromarray(g).getbbox(); rbg.append(g[bb[1]:bb[3], bb[0]:bb[2]])
kk = float(np.mean([g.shape[0] for g in rbg])) / back.height
rb = [shrink_k(g, kk, pal) for g in rbg]
def navy_cx(im):
    a = np.array(im); m = (np.abs(a[..., :3].astype(int) - np.array((24, 41, 111))).sum(2) < 40) & (a[..., 3] == 255); xs = np.where(m.any(0))[0]; return (xs.min() + xs.max()) / 2 if len(xs) else im.width / 2
cx = [navy_cx(im) for im in rb]; L = max(cx); R = max(im.width - c for im, c in zip(rb, cx)); CW = int(np.ceil(L + R)); CH = max(im.height for im in rb)
for i, (im, c) in enumerate(zip(rb, cx), 1):
    cv = Image.new('RGBA', (CW, CH)); cv.paste(im, (int(round(L - c)), CH - im.height)); cv.save(os.path.join(A, 'sy_runback%d.png' % i))
print('runback', CW, CH, 'k', round(kk, 2))
