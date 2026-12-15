"""Contact sheet: python qa/sheet.py out.png a.png b.png ..."""
import sys
from PIL import Image
ims=[Image.open(p).convert('RGB') for p in sys.argv[2:]]
w,h=ims[0].size; c=2; r=(len(ims)+1)//2
W=Image.new('RGB',(w*c,h*r))
for i,m in enumerate(ims): W.paste(m,((i%c)*w,(i//c)*h))
s=min(1,1920/(w*c)); W.resize((int(w*c*s),int(h*r*s))).save(sys.argv[1])
