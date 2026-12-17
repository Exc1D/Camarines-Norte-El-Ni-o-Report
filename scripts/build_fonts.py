"""Subset the three type families to what the atlas actually sets.

Source fonts (SIL OFL 1.1) come from github.com/google/fonts:
  ofl/fraunces/Fraunces[SOFT,WONK,opsz,wght].ttf and Fraunces-Italic[...].ttf
  ofl/archivo/Archivo[wdth,wght].ttf
  ofl/ibmplexmono/IBMPlexMono-Regular.ttf and -Medium.ttf

usage: python3 scripts/build_fonts.py <dir with the source .ttf files>

Unlike the stock Fontsource "latin" files, these keep the peso sign (U+20B1), so ₱ is set in the
same face as the figures, and the unused axes (SOFT, WONK, extreme widths) are pinned or trimmed.
"""
import sys, pathlib
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools import subset

SRC = pathlib.Path(sys.argv[1])
OUT = pathlib.Path(__file__).resolve().parent.parent / "src" / "fonts"
OUT.mkdir(exist_ok=True)

TEXT = (
    "U+0020-007E,U+00A0-00FF,U+0131,U+0152-0153,U+02C6,U+02DA,U+02DC,"
    "U+2009,U+200A,U+2010-2014,U+2018-201E,U+2022,U+2026,U+2032,U+2033,U+2039,U+203A,"
    "U+20B1,U+2190-2193,U+2212,U+2248,U+2264,U+2265"
)

def build(src, out, axes):
    f = TTFont(SRC / src)
    if axes and "fvar" in f:
        f = instancer.instantiateVariableFont(f, axes)
        # round-trip through bytes so the subsetter sees fully decompiled, consistent tables
        import io
        buf = io.BytesIO(); f.save(buf); buf.seek(0); f = TTFont(buf)
    opts = subset.Options()
    opts.flavor = "woff2"
    opts.layout_features = ["kern", "liga", "calt", "tnum", "lnum", "pnum", "case", "ss01", "rvrn"]
    opts.name_IDs = ["*"]
    opts.notdef_outline = True
    opts.hinting = False
    opts.desubroutinize = True
    s = subset.Subsetter(opts)
    s.populate(unicodes=subset.parse_unicodes(TEXT))
    s.subset(f)
    f.flavor = "woff2"
    f.save(OUT / out)
    print(out, (OUT / out).stat().st_size)

# Fraunces: keep optical size and weight; soft and wonky forms are pinned off.
frx = {"SOFT": 0, "WONK": 0, "wght": (300, 700), "opsz": (9, 144)}
build("Fraunces[SOFT,WONK,opsz,wght].ttf", "fraunces.woff2", frx)
build("Fraunces-Italic[SOFT,WONK,opsz,wght].ttf", "fraunces-italic.woff2", frx)
# Archivo: condensed widths only (the figures), regular to extra-bold.
build("Archivo[wdth,wght].ttf", "archivo.woff2", {"wdth": (62, 100), "wght": (400, 800)})
build("IBMPlexMono-Regular.ttf", "plex-mono-400.woff2", None)
build("IBMPlexMono-Medium.ttf", "plex-mono-500.woff2", None)
