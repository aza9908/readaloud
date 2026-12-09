"""
Counting animals (African Storybook 0327, illustrations Rob Owen, CC BY 3.0), page «Восемь лягушек
и девять рыб»: the fish were grey-green and merged with the green frogs and the water. This turns the
nine fish orange; frogs and water stay as drawn. The fish are located by hand-placed ellipses, frog
colours are excluded inside them. Input: the original page from the ASP image bank (medium/0327/07.jpg).
Usage: python3 recolor-counting-fish.py original.jpg out.webp debug.png
"""
import sys, colorsys
from PIL import Image, ImageDraw
import numpy as np
from scipy import ndimage
src, out, debug = sys.argv[1], sys.argv[2], sys.argv[3]
im = Image.open(src).convert("RGB")
W,Hh = im.size
# Fish as rotated ellipses on the 480x480 picture: cx, cy, rx, ry, angle (degrees)
FISH = [(85,45,64,36,-8),(205,62,30,54,35),(410,42,64,34,10),(410,155,64,36,10),(245,238,64,36,8),
        (378,290,64,34,8),(160,300,30,56,-20),(58,415,60,36,8),(148,412,32,60,20)]
EXCLUDE = [(272,214,18),(290,220,12),(318,82,22),(240,330,20)]
mask = np.zeros((Hh,W),bool)
yy,xx = np.mgrid[0:Hh,0:W]
for cx,cy,rx,ry,ang in FISH:
    t = np.radians(ang); dx, dy = xx-cx, yy-cy
    u = dx*np.cos(t)+dy*np.sin(t); v = -dx*np.sin(t)+dy*np.cos(t)
    mask |= (u/rx)**2+(v/ry)**2 <= 1
for cx,cy,r in EXCLUDE:
    mask &= (xx-cx)**2+(yy-cy)**2 > r*r
hsv = np.asarray(im.convert("HSV")).astype(float)
H,S,V = hsv[...,0]*360/255, hsv[...,1]/255, hsv[...,2]/255
bg = (V>0.78)&(S<0.24)&(H>185)&(H<235)
white = (V>0.9)&(S<0.12)
frog = ((H>55)&(H<150)&(S>0.2)) | ((H>20)&(H<70)&(S>0.28))
fish = mask & ~bg & ~white & ~frog
fish = ndimage.binary_opening(fish, iterations=1)
fish = ndimage.binary_closing(fish, iterations=2) & mask & ~frog
# Keep only components of reasonable size
lab,n = ndimage.label(fish)
sizes = ndimage.sum(fish, lab, range(1,n+1))
keep = np.isin(lab, [i+1 for i,s in enumerate(sizes) if s>60])
a = np.asarray(im).astype(float)/255
out_a = a.copy()
# Orange: hue 26°, saturation raised, value kept (dark outlines stay dark)
ys,xs = np.nonzero(keep)
for y,x in zip(ys,xs):
    h,s,v = H[y,x]/360, S[y,x], V[y,x]
    nh = 26/360 + (0.02 if v>0.75 else 0)
    ns = min(1, 0.55 + s*1.5) if v>0.35 else s
    nv = min(1, v*1.08+0.04)
    out_a[y,x] = colorsys.hsv_to_rgb(nh, ns, nv)
res = Image.fromarray((out_a*255).round().astype(np.uint8))
res.save(out, "WEBP", quality=88, method=6)
dbg = a.copy(); dbg[keep] = [1,0,1]
Image.fromarray((dbg*255).astype(np.uint8)).save(debug)
print("fish pixels", keep.sum())
