#!/usr/bin/env python3
"""Decal template in the front-plate shape traced from the reference image (units: mm).

Usage: python3 make_plate_template.py WIDTH_MM [OUT.svg]
Height follows the traced shape (height = 0.482 x width). Replace the size with your
measured width. CUT = magenta, BLEED = blue dashed, SAFE = green dashed (approximate inset).
"""
import base64, json, pathlib, sys
here = pathlib.Path(__file__).parent
W = float(sys.argv[1]) if len(sys.argv) > 1 else 100.0
shape = json.loads((here / "plate_shape.json").read_text())
H = W * shape["aspect_h_over_w"]
out = sys.argv[2] if len(sys.argv) > 2 else str(here / f"plate_template_{W:g}mm.svg")
BLEED, SAFE, M = 2.0, 3.0, 8

def poly(scale=1.0):
    rows = shape["rows"]
    cx, cy = W / 2, H / 2
    left = [(cx - a * W, b * W) for a, b in rows]
    right = [(cx + a * W, b * W) for a, b in reversed(rows)]
    pts = left + right
    return " ".join(f"{cx + (x - cx) * scale:.3f},{cy + (y - cy) * scale:.3f}" for x, y in pts)

logo = base64.b64encode((here.parent / "tebex-template/assets/aced-decals.png").read_bytes()).decode()
lw = W * 0.78; lh = lw / (1023 / 101); lx = (W - lw) / 2; ly = H * 0.56 - lh / 2
safe_scale = 1 - 2 * SAFE / H
svg = f'''<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="{W+2*M}mm" height="{H+2*M+9}mm" viewBox="{-M} {-M} {W+2*M} {H+2*M+9}">
<rect x="{-M}" y="{-M}" width="{W+2*M}" height="{H+2*M+9}" fill="#fff"/>
<polygon id="BLEED" points="{poly()}" fill="#cfe3ff" stroke="#9cc4ff" stroke-opacity="1" stroke-width="{2*BLEED}" stroke-linejoin="miter" stroke-dasharray="none" style="paint-order:stroke"/>
<polygon points="{poly()}" fill="#2b2f3a" id="ARTWORK"/>
<image x="{lx:.3f}" y="{ly:.3f}" width="{lw:.3f}" height="{lh:.3f}" xlink:href="data:image/png;base64,{logo}"/>
<polygon id="SAFE" points="{poly(safe_scale)}" fill="none" stroke="#00b050" stroke-width=".25" stroke-dasharray=".8 .8"/>
<polygon id="CUT" points="{poly()}" fill="none" stroke="#e0007a" stroke-width=".35"/>
<g font-family="Arial, sans-serif" font-size="3" fill="#333">
<text x="0" y="{H+BLEED+4.5}">CUT {W:g} x {H:.1f} mm  |  bleed {BLEED:g} mm  |  safe ~{SAFE:g} mm</text>
<text x="0" y="{H+BLEED+8}" font-size="2.2" fill="#c00">Magenta = cut line, blue = bleed (extend artwork to it), green dashed = safe area.</text>
<text x="0" y="{H+BLEED+11}" font-size="2.2" fill="#c00">Size is a placeholder: set the width to your measured part before printing.</text></g>
</svg>'''
pathlib.Path(out).write_text(svg); print("wrote", out, f"({W:g} x {H:.1f} mm)")
