"""Turn captured frames into README assets.

    python scripts/capture/assemble.py still <in.png> <out.jpg> [width height]
    python scripts/capture/assemble.py clip <frame-dir> <prefix> <out.webp> [width fps]

Stills are cover-cropped to the target aspect and Lanczos-downscaled from
the canvas's device-pixel buffer (a little supersampling for free). Clips
become a looping animated WebP, which GitHub renders inline at a fraction
of a GIF's size and without its 256-colour banding in the water gradients.
Needs Pillow.
"""
import sys
from pathlib import Path

from PIL import Image


def fit(im: Image.Image, width: int, height: int) -> Image.Image:
    """Centre-crop to width:height, then resize."""
    src_w, src_h = im.size
    target = width / height
    if src_w / src_h > target:
        crop_w = round(src_h * target)
        left = (src_w - crop_w) // 2
        im = im.crop((left, 0, left + crop_w, src_h))
    else:
        crop_h = round(src_w / target)
        top = (src_h - crop_h) // 2
        im = im.crop((0, top, src_w, top + crop_h))
    return im.resize((width, height), Image.LANCZOS)


def still(src: str, out: str, width: int = 1200, height: int = 630) -> None:
    im = fit(Image.open(src).convert("RGB"), width, height)
    im.save(out, quality=88, optimize=True, progressive=True)
    print(f"{out}: {width}x{height}, {Path(out).stat().st_size // 1024} KB")


def clip(frame_dir: str, prefix: str, out: str, width: int = 800, fps: int = 24) -> None:
    paths = sorted(Path(frame_dir).glob(f"{prefix}*.jpg"))
    if not paths:
        sys.exit(f"no {prefix}*.jpg frames in {frame_dir}")
    first = Image.open(paths[0])
    height = round(width * first.height / first.width / 2) * 2
    frames = [Image.open(p).convert("RGB").resize((width, height), Image.LANCZOS) for p in paths]
    frames[0].save(
        out,
        save_all=True,
        append_images=frames[1:],
        duration=round(1000 / fps),
        loop=0,
        quality=72,
        method=6,
    )
    size_kb = Path(out).stat().st_size // 1024
    print(f"{out}: {len(frames)} frames, {width}x{height} @ {fps} fps, {size_kb} KB")


if __name__ == "__main__":
    mode, *args = sys.argv[1:]
    if mode == "still":
        still(args[0], args[1], *map(int, args[2:4]))
    elif mode == "clip":
        clip(args[0], args[1], args[2], *map(int, args[3:5]))
    else:
        sys.exit(__doc__)
