"""달타냥 스프라이트 — 사용자 제공 원본(assets/d'Artagnan/달타냥.png, 201x178: 왼쪽 앞모습 / 오른쪽 뒷모습)을 잘라 게임용으로
python tools/gen_dartagnan_sprites.py → assets/dartagnan/
  front.png / back.png  원본 해상도 그대로 잘라냄 (발 = 그림 맨 아래, 같은 높이). 게임에서 scale 0.33 → 약 58px
  portrait.png          얼굴(모자 챙 포함) 부분 정사각 (원본 해상도)
원본 파일은 수정하지 않음. 레이피어·화승총은 그림 파일 없이 js/game.js 의 WEAPONS 에 코드로 그린 도트 (같은 방식)
폴더 이름에 홑따옴표가 있는 원본은 여기서만 읽고, 게임은 assets/dartagnan/ (따옴표 없음) 만 씀"""
from PIL import Image
import numpy as np, os, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))) if len(sys.argv) < 2 else sys.argv[1]
SRC = os.path.join(ROOT, 'assets', "d'Artagnan", '달타냥.png')
OUT = os.path.join(ROOT, 'assets', 'dartagnan'); os.makedirs(OUT, exist_ok=True)
src = Image.open(SRC).convert('RGBA')
def crop_bbox(img):
    a = np.asarray(img)[..., 3] > 0; ys, xs = np.where(a)
    return img.crop((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1))
H = src.height
front = crop_bbox(src.crop((0, 0, 102, H)))      # 앞모습: x 0~97
back = crop_bbox(src.crop((102, 0, src.width, H)))  # 뒷모습: x 107~200
def pad_h(img, h):
    o = Image.new('RGBA', (img.width, h), (0, 0, 0, 0)); o.alpha_composite(img, (0, h - img.height)); return o
hh = max(front.height, back.height); front = pad_h(front, hh); back = pad_h(back, hh)
front.save(os.path.join(OUT, 'front.png')); back.save(os.path.join(OUT, 'back.png'))
print('front', front.size, 'back', back.size)
PX, PY, PS = 12, 20, 72   # 초상화 상자: 모자 챙·얼굴이 보이는 정사각
por = front.crop((PX, PY, PX + PS, PY + PS)); por.save(os.path.join(OUT, 'portrait.png'))
print('portrait', por.size)
