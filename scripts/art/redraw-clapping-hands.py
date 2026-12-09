"""
What are you doing? (African Storybook 0008, illustrations Wiehan de Jager, CC BY 3.0), page «Я хлопаю»:
in the original the boy holds both arms up, so it did not read as clapping. This paints the raised arms
out and draws them bent forward with the palms together, plus three small clap marks, in the same flat
style (brown arm, dashed stitch). Input: the original page from the ASP image bank (medium/0008/04.jpg).
Usage: python3 redraw-clapping-hands.py original.jpg out.webp
"""
import sys
from PIL import Image, ImageDraw
import numpy as np
src, out = sys.argv[1], sys.argv[2]
im = Image.open(src).convert("RGB")
W,H = im.size
d = ImageDraw.Draw(im)
WHITE=(255,255,255)
# 1. Erase the raised arms (outside the face and the shirt).
d.polygon([(85,110),(142,110),(150,140),(166,165),(178,172),(176,212),(85,212)], fill=WHITE)
d.polygon([(329,152),(350,148),(350,176),(331,176)], fill=WHITE)
d.polygon([(349,60),(410,60),(410,195),(336,195),(334,168),(349,150)], fill=WHITE)
# 2. Draw new arms bent forward, hands together in front of the chest (4x supersampled layer).
S=4
layer = Image.new("RGBA",(W*S,H*S),(0,0,0,0))
L = ImageDraw.Draw(layer)
ARM=(122,78,46,255); EDGE=(92,56,30,255); STITCH=(214,170,120,255); PALM=(140,94,60,255)
def arm(points, width):
    pts=[(x*S,y*S) for x,y in points]
    L.line(pts, fill=EDGE, width=(width+3)*S, joint="curve")
    for x,y in pts: L.ellipse([x-(width+3)*S/2,y-(width+3)*S/2,x+(width+3)*S/2,y+(width+3)*S/2], fill=EDGE)
    L.line(pts, fill=ARM, width=width*S, joint="curve")
    for x,y in pts: L.ellipse([x-width*S/2,y-width*S/2,x+width*S/2,y+width*S/2], fill=ARM)
def stitch(points):
    import math
    for (x1,y1),(x2,y2) in zip(points,points[1:]):
        n=int(math.hypot(x2-x1,y2-y1)//7)
        for k in range(n):
            if k%2: continue
            t1,t2=k/n,(k+0.6)/n
            L.line([((x1+(x2-x1)*t1)*S,(y1+(y2-y1)*t1)*S),((x1+(x2-x1)*t2)*S,(y1+(y2-y1)*t2)*S)], fill=STITCH, width=int(1.6*S))
left=[(184,186),(168,232),(234,214)]
right=[(328,178),(346,230),(262,212)]
arm(left,13); arm(right,13)
stitch([(181,195),(170,228),(226,213)]); stitch([(331,188),(344,226),(270,211)])
# Palms pressed together, fingers up.
for cx in (243,253):
    L.ellipse([(cx-8)*S,(196)*S,(cx+8)*S,(222)*S], fill=EDGE)
    L.ellipse([(cx-6.5)*S,(197.5)*S,(cx+6.5)*S,(220.5)*S], fill=PALM)
L.line([(248*S,198*S),(248*S,220*S)], fill=EDGE, width=int(1.5*S))
# Clap marks
for (x1,y1,x2,y2) in [(232,188,226,178),(248,184,248,172),(264,188,270,178)]:
    L.line([(x1*S,y1*S),(x2*S,y2*S)], fill=(70,60,50,255), width=int(2.4*S))
layer = layer.resize((W,H), Image.LANCZOS)
im = im.convert("RGBA"); im.alpha_composite(layer)
im.convert("RGB").save(out, "WEBP", quality=90, method=6)
