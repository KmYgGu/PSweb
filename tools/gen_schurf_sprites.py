"""슈르프 스프라이트 — 사용자 제공 원본(assets/Schurf/슈르프2.png, 163x105: 왼쪽 앞모습 / 오른쪽 뒷모습)을 잘라 게임용으로
python tools/gen_schurf_sprites.py → assets/Schurf/
  front.png / back.png  원본 해상도 그대로 잘라냄 (발 = 그림 맨 아래, 같은 높이). 게임에서 scale 0.517 → 예전 73×118×0.46 과 같은 약 54px
  portrait.png          얼굴 부분 정사각 (원본 해상도)
원본 파일은 수정하지 않음. 변신 그림 assets/Schurf/forms/ 은 이 스크립트가 건드리지 않음 (새 원본에 변신 그림이 없음)."""
from PIL import Image
import numpy as np, os, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))) if len(sys.argv) < 2 else sys.argv[1]
DIR = os.path.join(ROOT, 'assets', 'Schurf')
src = Image.open(os.path.join(DIR, '슈르프2.png')).convert('RGBA')
def crop_bbox(img):
    a = np.asarray(img)[..., 3] > 0; ys, xs = np.where(a)
    return img.crop((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1))
H = src.height
front = crop_bbox(src.crop((0, 0, 82, H)))
back = crop_bbox(src.crop((82, 0, src.width, H)))
def pad_h(img, h):
    o = Image.new('RGBA', (img.width, h), (0, 0, 0, 0)); o.alpha_composite(img, (0, h - img.height)); return o
hh = max(front.height, back.height); front = pad_h(front, hh); back = pad_h(back, hh)
front.save(os.path.join(DIR, 'front.png')); back.save(os.path.join(DIR, 'back.png'))
print('front', front.size, 'back', back.size)
PX, PY, PS = 6, 4, 64
por = front.crop((PX, PY, PX + PS, PY + PS)); por.save(os.path.join(DIR, 'portrait.png'))
print('portrait', por.size)
