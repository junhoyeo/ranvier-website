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
Keep the complete 1240 × 1240 dial frame: the interactive scale is aligned to its center.
The other renders trim their transparent borders. The final command produces the
1200 × 630 Autopilot share image and the fold artwork for the developer section.

```sh
env SAMPLES=18 SIZE=1240 OUTPUT_DIR=/tmp/ranvier-studio blender --background --factory-startup --threads 4 --python-exit-code 1 --python tools/studio/dial.py
python3 tools/studio/export_webp.py /tmp/ranvier-studio/dial.png --quality 93 --output-dir site/assets/3d
env SAMPLES=14 SIZE=1512 OUTPUT_DIR=/tmp/ranvier-studio blender --background --factory-startup --threads 4 --python-exit-code 1 --python tools/studio/ecosystem.py
python3 tools/studio/export_webp.py /tmp/ranvier-studio/ecosystem.png /tmp/ranvier-studio/lending.png --quality 94 --trim --output-dir site/assets/3d
python3 tools/studio/landing_assets.py
```

## Network page glass

The /network/ hero uses the Vector dial and wide orbits from `glass_dials.py`.
Keep its full transparent 2:1 frame. With Blender 5, Pillow and fontTools:

```sh
env DIAL=vector SIZE=2560 SAMPLES=112 OUTPUT_DIR=/tmp/ranvier-studio blender --background --factory-startup --python-exit-code 1 --python tools/studio/glass_dials.py
python3 tools/studio/network_assets.py /tmp/ranvier-studio/vector.png
```

The export writes 1024, 1600 and 2560 px WebP images and the 1200 × 630
share card. `DIAL=orbital` and `DIAL=halo` render the other two concepts.

### Original rings and mark

`glass.py` draws the iridescent glass for `/network/` on a transparent background, so the
page supplies the navy field. The thin-film thickness follows a noise texture, which gives
the soap-bubble spectra. A bright card the camera cannot see sits behind the subject for the
glass to refract. Cycles uses the Metal GPU when one is available, otherwise the CPU.

```sh
env SCENE=rings SAMPLES=160 SIZE=1400 OUTPUT_DIR=/tmp/ranvier-studio blender --background --factory-startup --python-exit-code 1 --python tools/studio/glass.py
env SCENE=mark SAMPLES=160 SIZE=1200 OUTPUT_DIR=/tmp/ranvier-studio blender --background --factory-startup --python-exit-code 1 --python tools/studio/glass.py
python3 tools/studio/export_webp.py /tmp/ranvier-studio/glass-rings.png --quality 90 --output-dir site/assets/3d
python3 tools/studio/export_webp.py /tmp/ranvier-studio/glass-mark.png --quality 90 --trim --output-dir site/assets/3d
```

The rings keep their full 1400 × 1400 frame. The mark is trimmed to its bounds.

### Older scenes in glass

`glass_vault.py` runs one of the older scene scripts unchanged and swaps in the glass
materials, the navy studio and the strip lights just before each render. Outputs get a
`glass-` prefix in `OUTPUT_DIR`, so they never overwrite the originals. `art.py` writes
`glass-vault.png`.

```sh
env SAMPLES=128 SIZE=1200 OUTPUT_DIR=/tmp/ranvier-studio blender --background --factory-startup --python-exit-code 1 --python tools/studio/glass_vault.py -- tools/studio/autopilot.py
env SAMPLES=64 OUTPUT_DIR=/tmp/ranvier-studio blender --background --factory-startup --python-exit-code 1 --python tools/studio/glass_vault.py -- tools/studio/icons.py
env SAMPLES=96 SIZE=1512 OUTPUT_DIR=/tmp/ranvier-studio blender --background --factory-startup --python-exit-code 1 --python tools/studio/glass_vault.py -- tools/studio/ecosystem.py
python3 tools/studio/export_webp.py /tmp/ranvier-studio/glass-{autopilot,btc,swap,wallet,lending,lock,receipt}.png --quality 90 --trim --output-dir site/assets/3d
```

`/network/` uses the glass agent over its vault, the coin, swap, wallet and lending icons in
the Agents section, and the lock and receipt in the feature cards. `ecosystem.py` is only
needed for the lending icon; its glass ecosystem render is not used.
