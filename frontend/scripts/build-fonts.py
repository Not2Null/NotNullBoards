"""Rebuilds public/fonts/v1 from the official Google Fonts repository. Only needed to change or update a face.

    python -m venv .venv && .venv/bin/pip install "fonttools==4.69.1" brotli
    .venv/bin/python scripts/build-fonts.py

Source Sans and Source Serif reserve the name "Source" (see their OFL texts), and a subset is a changed version,
so those two are renamed to "Tickln Sans" and "Tickln Serif" inside the files and in CSS. Copyright, trademark and
licence records stay as they were. The Noto families reserve no name.

Every source file is taken at one fixed commit. The script writes the woff2 subsets, the licence of each family and
SOURCES.md, and prints the metric overrides that app/fonts.css uses for the fallback faces.
"""
import hashlib
import io
import os
import pathlib
import urllib.parse
import urllib.request

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

COMMIT = "ba5b6e57f9ba58c967fbe54dafb5eaa12fcc77c9"
BASE = f"https://raw.githubusercontent.com/google/fonts/{COMMIT}/ofl"
OUT = pathlib.Path(__file__).resolve().parent.parent / "public" / "fonts" / "v1"  # a new number whenever a file changes: they are cached for good

# The ranges of Google Fonts. app/fonts.css declares the same ones.
LATIN = (
    "0000-00FF,0131,0152-0153,02BB-02BC,02C6,02DA,02DC,0304,0308,0329,2000-206F,20AC,2122,"
    "2190-2193,2212,2215,FEFF,FFFD"
)
LATIN_EXT = (
    "0100-02BA,02BD-02C5,02C7-02CC,02CE-02D7,02DD-02FF,1D00-1DBF,1E00-1E9F,1EF2-1EFF,2020,"
    "20A0-20AB,20AD-20C0,2113,2C60-2C7F,A720-A7FF"
)
ARABIC = "0600-06FF,0750-077F,0870-08FF,200C-200E,2010-2011,204F,2E41,FB50-FDFF,FE70-FEFF"

FAMILIES = [
    # folder, source file, name of the output, axes to fix or narrow, subsets
    ("sourcesans3", "SourceSans3[wght].ttf", "source-sans-3", {"wght": (400, 700)}, {"latin": LATIN, "latin-ext": LATIN_EXT}),
    ("sourceserif4", "SourceSerif4[opsz,wght].ttf", "source-serif-4", {"wght": (400, 700), "opsz": 24}, {"latin": LATIN, "latin-ext": LATIN_EXT}),
    ("notosansarabic", "NotoSansArabic[wdth,wght].ttf", "noto-sans-arabic", {"wght": (400, 700), "wdth": 100}, {"arabic": ARABIC}),
    ("notonaskharabic", "NotoNaskhArabic[wght].ttf", "noto-naskh-arabic", {"wght": (400, 700)}, {"arabic": ARABIC}),
]


def fetch(folder: str, name: str) -> bytes:
    request = urllib.request.Request(f"{BASE}/{folder}/{urllib.parse.quote(name)}", headers={"User-Agent": "font-build"})
    with urllib.request.urlopen(request) as answer:
        return answer.read()


# What a reserved family is called here. The longest spelling comes first.
RENAMED = {
    "source-sans-3": [("Source Sans 3", "Tickln Sans"), ("SourceSans3", "TicklnSans"), ("Source Sans", "Tickln Sans"), ("SourceSans", "TicklnSans")],
    "source-serif-4": [("Source Serif 4", "Tickln Serif"), ("SourceSerif4", "TicklnSerif"), ("Source Serif", "Tickln Serif"), ("SourceSerif", "TicklnSerif")],
}
NOTICES = {0, 7, 8, 9, 10, 11, 12, 13, 14}  # copyright, trademark, people and licence: never changed


def rename(font: TTFont, name: str) -> None:
    for record in font["name"].names:
        if record.nameID in NOTICES:
            continue
        text = record.toUnicode()
        for old, new in RENAMED.get(name, []):
            text = text.replace(old, new)
        record.string = text


def code_points(ranges: str) -> list[int]:
    points: list[int] = []
    for part in ranges.split(","):
        first, _, last = part.partition("-")
        points.extend(range(int(first, 16), int(last or first, 16) + 1))
    return points


def average_width(font: TTFont, sample: str) -> float:
    """Mean advance of the letters of a typical sentence, in units of the em."""
    cmap, widths = font.getBestCmap(), font["hmtx"]
    found = [widths[cmap[ord(c)]][0] for c in sample if ord(c) in cmap]
    return sum(found) / len(found) / font["head"].unitsPerEm


LATIN_SAMPLE = "the quick work of a small team moves from to do into done and every change reaches the others on the board"
ARABIC_SAMPLE = "يمكن لأي شخص لديه هذا الرابط الانضمام إلى مساحة العمل خلال سبعة أيام وتظهر التعديلات على اللوحة فور حدوثها"
# What the browser shows while a face loads: (name in CSS, file in the Windows font folder, sample)
FALLBACKS = {
    "source-sans-3": ("Arial", "arial.ttf", LATIN_SAMPLE),
    "source-serif-4": ("Georgia", "georgia.ttf", LATIN_SAMPLE),
    "noto-sans-arabic": ("Arial", "arial.ttf", ARABIC_SAMPLE),
    "noto-naskh-arabic": ("Times New Roman", "times.ttf", ARABIC_SAMPLE),
}


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    lines = ["# Where these files come from", "", f"Built by `scripts/build-fonts.py` from github.com/google/fonts at commit `{COMMIT}`.",
             "All four families are under the SIL Open Font License 1.1; each licence is beside them.",
             "The two Source families are subsets under another name (\"Tickln Sans\", \"Tickln Serif\"), as their reserved name requires.", "",
             "| File | Source in `ofl/` | SHA-256 of the file |", "|---|---|---|"]
    for folder, source, name, axes, subsets in FAMILIES:
        data = fetch(folder, source)
        (OUT / f"OFL-{name}.txt").write_bytes(fetch(folder, "OFL.txt"))
        whole = TTFont(io.BytesIO(data))
        narrowed = instantiateVariableFont(whole, axes)
        buffer = io.BytesIO()
        narrowed.save(buffer)
        for subset, ranges in subsets.items():
            font = TTFont(io.BytesIO(buffer.getvalue()))
            rename(font, name)
            options = Options()
            options.flavor = "woff2"
            options.layout_features = ["*"]
            options.name_IDs = ["*"]  # keeps the copyright and licence notices inside the file
            options.hinting = False
            subsetter = Subsetter(options)
            subsetter.populate(unicodes=code_points(ranges))
            subsetter.subset(font)
            target = OUT / f"{name}-{subset}.woff2"
            font.flavor = "woff2"
            font.save(target)
            lines.append(f"| `{target.name}` | `{folder}/{source}` | `{hashlib.sha256(target.read_bytes()).hexdigest()}` |")
            print(target.name, target.stat().st_size)

        css_name, system_file, sample = FALLBACKS[name]
        system = pathlib.Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts" / system_file
        if system.exists():
            face, other = TTFont(io.BytesIO(data)), TTFont(system)
            adjust = average_width(face, sample) / average_width(other, sample)
            em = face["head"].unitsPerEm
            hhea = face["hhea"]
            print(f"  fallback local('{css_name}'): size-adjust {adjust:.2%}; ascent-override {hhea.ascent / em / adjust:.2%}; "
                  f"descent-override {-hhea.descent / em / adjust:.2%}; line-gap-override {hhea.lineGap / em / adjust:.2%}")
    (OUT / "SOURCES.md").write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
