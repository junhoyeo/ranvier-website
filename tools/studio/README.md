# Ranvier Studio

Local Blender sources for reproducible 3D marketing art. They are source tools only;
renders are ignored and must be copied into the website deliberately after review.

From `ranvier-website`:

```sh
mkdir -p /tmp/ranvier-studio
SAMPLES=8 SIZE=730 OUTPUT_DIR=/tmp/ranvier-studio blender --background --python tools/studio/art.py
SAMPLES=11 blender --background --python tools/studio/icons.py
SAMPLES=14 blender --background --python tools/studio/split.py
python3 tools/studio/export_webp.py /tmp/ranvier-studio/core.png --quality 92
```

`SAMPLES`, `SIZE`, and `OUTPUT_DIR` make the hero render deterministic in location and
resource budget. `art.py` and `icons.py` use installed macOS fonts when available and
otherwise retain Blender's bundled font, so missing local fonts never stop a render.

`split.py` creates top/mid/base layers in its current working directory. Run it from a
disposable output directory if you do not want those PNGs alongside the script.

`export_webp.py` uses the project’s existing Pillow installation only; it does not resize
or strip alpha. Quality 100 writes lossless WebP; the default 92 is a compact lossy export.
