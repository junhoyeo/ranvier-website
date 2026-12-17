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

## Ecosystem landing

Run the following in the website checkout with Blender 5, Pillow and fontTools.
The three WebP files preserve the alpha channel and trim only the transparent border.
The last command also exports a lighter copy of the original December fold artwork
for the developer section and the 1200 × 630 Autopilot social card using the bundled fonts.

```sh
env SAMPLES=16 SIZE=1350 OUTPUT_DIR=/tmp/ranvier-studio blender --background --factory-startup --threads 4 --python-exit-code 1 --python tools/studio/autopilot.py
python3 tools/studio/export_webp.py /tmp/ranvier-studio/autopilot.png --quality 94 --trim --output-dir site/assets/3d
env SAMPLES=14 SIZE=1512 OUTPUT_DIR=/tmp/ranvier-studio blender --background --factory-startup --threads 4 --python-exit-code 1 --python tools/studio/ecosystem.py
python3 tools/studio/export_webp.py /tmp/ranvier-studio/ecosystem.png /tmp/ranvier-studio/lending.png --quality 94 --trim --output-dir site/assets/3d
python3 tools/studio/landing_assets.py
```
