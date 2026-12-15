#!/bin/sh
# Full visual sweep: type check, interactions, every preset at two sizes, one transition. Contact sheets: qa/out/s.png, qa/out/t.png
set -e
npx tsc --noEmit
node qa/interact.mjs | grep -v "^ok" || true
node qa/shoot.mjs --sizes 1440x900,1280x720 --tier mid --wait 7500 --transition | grep -E "warn|rror:" || true
python - <<'P'
from PIL import Image
import glob
W=Image.new('RGB',(1920,1600))
for k,p in enumerate('drain venturi twotanks pump siphon battery nozzle i'.split()):
    f=f'qa/out/{p}-1440x900.png' if p!='i' else 'qa/out/i-pins.png'
    W.paste(Image.open(f).convert('RGB').resize((960,600)).crop((0,0,960,400)),((k%2)*960,(k//2)*400))
W.save('qa/out/s.png')
T=Image.new('RGB',(1920,864))
for k,f in enumerate(sorted(glob.glob('qa/out/transition-1440x900-*.png'))[:9]): T.paste(Image.open(f).convert('RGB').resize((640,400)).crop((0,36,640,324)),((k%3)*640,(k//3)*288))
T.save('qa/out/t.png')
P
