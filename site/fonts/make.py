"""Makes the small web fonts of this folder. They are done: run this only to add a character.

  pip install fonttools brotli      (in an environment of its own)
  python make.py Barlow-SemiBold.ttf "GeistMono[wght].ttf"

The sources: https://github.com/jpt/barlow and https://github.com/vercel/geist-font. Both are under the SIL Open Font
License, see OFL.txt, and neither has a reserved font name.
"""
import sys
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

CHARACTERS = [*range(0x20, 0x7F), *map(ord, "\u00a0·×–—‘’“”…")]


def make(font, features, target):
    options = subset.Options()
    options.layout_features = features
    options.hinting = False
    options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]
    options.drop_tables += ["DSIG", "meta", "STAT"]
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=CHARACTERS)
    subsetter.subset(font)
    font.flavor = "woff2"
    font.save(target)


barlow, geist = sys.argv[1:]
make(TTFont(barlow), ["kern", "mark", "ccmp"], "barlow-600.woff2")
for weight in (500, 700):
    make(instancer.instantiateVariableFont(TTFont(geist), {"wght": weight}), ["ccmp"], f"geist-mono-{weight}.woff2")
