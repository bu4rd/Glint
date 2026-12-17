#!/usr/bin/env python3
"""Make a print-ready decal template SVG (units: mm).

Usage: python3 make_template.py WIDTH_MM HEIGHT_MM [CORNER_RADIUS_MM] [OUT.svg]
Layers: CUT (magenta, the real decal edge), BLEED (dashed, extend artwork to here),
SAFE (green, keep text inside), plus the Aced Decals logo. Add cut-outs for screws,
lens or buttons in the CUTOUTS list below once you've measured them (x, y, w, h, radius).
"""
import base64, pathlib, sys
here = pathlib.Path(__file__).parent
W = float(sys.argv[1]) if len(sys.argv) > 1 else 100.0
H = float(sys.argv[2]) if len(sys.argv) > 2 else 50.0
R = float(sys.argv[3]) if len(sys.argv) > 3 else 4.0
out = sys.argv[4] if len(sys.argv) > 4 else str(here / f"template_{W:g}x{H:g}mm.svg")
BLEED, SAFE = 2.0, 3.0
CUTOUTS = []  # e.g. [(10, 20, 6, 6, 3)]  -> x, y, w, h, corner radius in mm (from top-left of decal)
logo = base64.b64encode((here.parent / "tebex-template/assets/aced-decals.png").read_bytes()).decode()
LOGO_AR = 1023 / 101
lw = W - 2 * SAFE; lh = lw / LOGO_AR
if lh > H - 2 * SAFE: lh = H - 2 * SAFE; lw = lh * LOGO_AR
lx, ly = (W - lw) / 2, (H - lh) / 2
M = 8  # margin around the sheet for labels
cut = "".join(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="#fff" stroke="#e0007a" stroke-width=".3"/>' for x, y, w, h, r in CUTOUTS)
svg = f'''<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="{W+2*M}mm" height="{H+2*M+9}mm" viewBox="{-M} {-M} {W+2*M} {H+2*M+9}">
<rect x="{-M}" y="{-M}" width="{W+2*M}" height="{H+2*M+9}" fill="#fff"/>
<g id="BLEED"><rect x="{-BLEED}" y="{-BLEED}" width="{W+2*BLEED}" height="{H+2*BLEED}" rx="{R+BLEED}" fill="#101010" fill-opacity=".08" stroke="#0080ff" stroke-width=".25" stroke-dasharray="1.2 .8"/></g>
<g id="ARTWORK"><rect x="0" y="0" width="{W}" height="{H}" rx="{R}" fill="#2b2f3a"/>
<image x="{lx:.3f}" y="{ly:.3f}" width="{lw:.3f}" height="{lh:.3f}" xlink:href="data:image/png;base64,{logo}"/></g>
<g id="SAFE"><rect x="{SAFE}" y="{SAFE}" width="{W-2*SAFE}" height="{H-2*SAFE}" rx="{max(R-SAFE,0)}" fill="none" stroke="#00b050" stroke-width=".25" stroke-dasharray=".8 .8"/></g>
<g id="CUTOUTS">{cut}</g>
<g id="CUT"><rect x="0" y="0" width="{W}" height="{H}" rx="{R}" fill="none" stroke="#e0007a" stroke-width=".35"/></g>
<g font-family="Arial, sans-serif" font-size="3" fill="#333">
<text x="0" y="{H+BLEED+4.5}">CUT {W:g} x {H:g} mm  |  corner radius {R:g} mm  |  bleed {BLEED:g} mm  |  safe {SAFE:g} mm</text>
<text x="0" y="{H+BLEED+8}" font-size="2.2" fill="#c00">Magenta = cut line, blue dashed = bleed, green dashed = safe area.</text>
<text x="0" y="{H+BLEED+11}" font-size="2.2" fill="#c00">Size is a placeholder: check it against your part before printing.</text></g>
</svg>'''
pathlib.Path(out).write_text(svg); print("wrote", out)
