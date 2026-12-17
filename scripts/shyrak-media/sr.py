"""Learned 4x super-resolution of the owner's mascot pictures with the official Real-ESRGAN weights.

    python sr.py MODEL WEIGHTS IN_DIR OUT_DIR [--tile 256]

MODEL: x4plus (RRDBNet 23 blocks), x2plus (the same at 2x, for a second pass), anime6b (RRDBNet 6 blocks), general (SRVGGNetCompact, realesr-general-x4v3).
The two architectures are written out here (as in xinntao/Real-ESRGAN and BasicSR, BSD-3) so only torch is
needed. Tiled with overlap, CPU is fine. Writes OUT_DIR/<name>.png at 4x (2x for x2plus). A set may list its models in IN_DIR/models.txt.
"""
import argparse, os, glob
import numpy as np
import torch
from torch import nn
from torch.nn import functional as F
from PIL import Image


class RDB(nn.Module):
    def __init__(self, nf=64, gc=32):
        super().__init__()
        self.conv1 = nn.Conv2d(nf, gc, 3, 1, 1)
        self.conv2 = nn.Conv2d(nf + gc, gc, 3, 1, 1)
        self.conv3 = nn.Conv2d(nf + 2 * gc, gc, 3, 1, 1)
        self.conv4 = nn.Conv2d(nf + 3 * gc, gc, 3, 1, 1)
        self.conv5 = nn.Conv2d(nf + 4 * gc, nf, 3, 1, 1)
        self.lrelu = nn.LeakyReLU(0.2, True)

    def forward(self, x):
        x1 = self.lrelu(self.conv1(x))
        x2 = self.lrelu(self.conv2(torch.cat((x, x1), 1)))
        x3 = self.lrelu(self.conv3(torch.cat((x, x1, x2), 1)))
        x4 = self.lrelu(self.conv4(torch.cat((x, x1, x2, x3), 1)))
        x5 = self.conv5(torch.cat((x, x1, x2, x3, x4), 1))
        return x5 * 0.2 + x


class RRDB(nn.Module):
    def __init__(self, nf, gc=32):
        super().__init__()
        self.rdb1, self.rdb2, self.rdb3 = RDB(nf, gc), RDB(nf, gc), RDB(nf, gc)

    def forward(self, x):
        return self.rdb3(self.rdb2(self.rdb1(x))) * 0.2 + x


class RRDBNet(nn.Module):
    def __init__(self, nb, nf=64, scale=4):
        super().__init__()
        self.scale = scale
        self.conv_first = nn.Conv2d(3 * (4 // scale) ** 2, nf, 3, 1, 1)
        self.body = nn.Sequential(*[RRDB(nf) for _ in range(nb)])
        self.conv_body = nn.Conv2d(nf, nf, 3, 1, 1)
        self.conv_up1 = nn.Conv2d(nf, nf, 3, 1, 1)
        self.conv_up2 = nn.Conv2d(nf, nf, 3, 1, 1)
        self.conv_hr = nn.Conv2d(nf, nf, 3, 1, 1)
        self.conv_last = nn.Conv2d(nf, 3, 3, 1, 1)
        self.lrelu = nn.LeakyReLU(0.2, True)

    def forward(self, x):
        if self.scale == 2:   # x2plus: the input is pixel-unshuffled, the body still upsamples x4
            x = F.pixel_unshuffle(x, 2)
        feat = self.conv_first(x)
        feat = feat + self.conv_body(self.body(feat))
        feat = self.lrelu(self.conv_up1(F.interpolate(feat, scale_factor=2, mode="nearest")))
        feat = self.lrelu(self.conv_up2(F.interpolate(feat, scale_factor=2, mode="nearest")))
        return self.conv_last(self.lrelu(self.conv_hr(feat)))


class SRVGGNetCompact(nn.Module):
    def __init__(self, nf=64, nc=32, up=4):
        super().__init__()
        self.up = up
        body = [nn.Conv2d(3, nf, 3, 1, 1), nn.PReLU(num_parameters=nf)]
        for _ in range(nc):
            body += [nn.Conv2d(nf, nf, 3, 1, 1), nn.PReLU(num_parameters=nf)]
        body += [nn.Conv2d(nf, 3 * up * up, 3, 1, 1)]
        self.body = nn.ModuleList(body)
        self.upsampler = nn.PixelShuffle(up)

    def forward(self, x):
        out = x
        for layer in self.body:
            out = layer(out)
        return self.upsampler(out) + F.interpolate(x, scale_factor=self.up, mode="nearest")


def load(model, weights):
    net = {"x4plus": lambda: RRDBNet(23), "x2plus": lambda: RRDBNet(23, scale=2), "anime6b": lambda: RRDBNet(6),
           "general": lambda: SRVGGNetCompact()}[model]()
    state = torch.load(weights, map_location="cpu", weights_only=True)
    state = state.get("params_ema", state.get("params", state))
    net.load_state_dict(state, strict=True)
    return net.eval()


@torch.no_grad()
def upscale(net, img, tile=256, pad=12):
    x = torch.from_numpy(img.astype(np.float32) / 255).permute(2, 0, 1)[None]
    _, _, h, w = x.shape
    S = getattr(net, "scale", 4)
    out = torch.zeros(1, 3, h * S, w * S)
    for y0 in range(0, h, tile):
        for x0 in range(0, w, tile):
            y1, x1 = min(y0 + tile, h), min(x0 + tile, w)
            ya, xa, yb, xb = max(y0 - pad, 0), max(x0 - pad, 0), min(y1 + pad, h), min(x1 + pad, w)
            o = net(x[:, :, ya:yb, xa:xb])
            out[:, :, y0 * S:y1 * S, x0 * S:x1 * S] = o[:, :, (y0 - ya) * S:(y0 - ya + y1 - y0) * S, (x0 - xa) * S:(x0 - xa + x1 - x0) * S]
    return (out[0].clamp(0, 1).permute(1, 2, 0).numpy() * 255 + 0.5).astype(np.uint8)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("model"); ap.add_argument("weights"); ap.add_argument("src"); ap.add_argument("out")
    ap.add_argument("--tile", type=int, default=256)
    a = ap.parse_args()
    torch.set_num_threads(os.cpu_count() or 4)
    net = load(a.model, a.weights)
    os.makedirs(a.out, exist_ok=True)
    for f in sorted(glob.glob(os.path.join(a.src, "*.png"))):
        name = os.path.basename(f)
        target = os.path.join(a.out, name)
        if os.path.exists(target):
            continue
        img = np.array(Image.open(f).convert("RGB"))
        Image.fromarray(upscale(net, img, a.tile)).save(target, optimize=True)
        print(a.model, name, img.shape, flush=True)
