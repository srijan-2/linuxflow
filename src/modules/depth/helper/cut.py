#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-2.0-or-later
"""Turns one picture into depth assets for Spaces. Everything stays on this computer.

  cut.py --model FILE --screen 1920x1080 [--key NAME] [--cache DIR] [--limit MB] PICTURE

Prints one JSON line: {"dir": "..."} or {"error": "..."}. With --key, links/NAME leads to the folder afterwards. The files are described in docs/DEPTH.md.
"""
import argparse
import hashlib
import json
import os
import re
import shutil
import sys
import tempfile

VERSION = 1  # change it whenever the files change; old folders are then ignored and evicted
MAX_BYTES = 200 << 20
MAX_PIXELS = 120_000_000
MAX_SIDE = 2880  # assets are never larger; bigger screens scale them up
MODEL_SIDE = 518
CLOCK = (1 / 3, 0.10, 2 / 3, 0.34)  # upper middle third of the screen, where a lock screen clock goes


def cover(width, height, screen_width, screen_height):
    """Size that just covers the screen the way GNOME's "zoom" does, never enlarged. Same as cover() in maths.js."""
    scale = min(1, max(screen_width / width, screen_height / height))
    size = [round(width * scale), round(height * scale)]
    # an even difference, so that a centred picture lands on whole pixels
    return [v + (v - s) % 2 if v > s else v for v, s in zip(size, (screen_width, screen_height))]


def box(a, r):
    """Mean over a (2r+1) square, edges repeated."""
    import numpy as np
    for axis in (0, 1):
        pad = [(0, 0), (0, 0)]
        pad[axis] = (r + 1, r)
        c = np.cumsum(np.pad(a, pad, mode='edge'), axis=axis, dtype=np.float64)
        n = a.shape[axis]
        a = ((c.take(range(2 * r + 1, 2 * r + 1 + n), axis) - c.take(range(n), axis)) / (2 * r + 1)).astype(np.float32)
    return a


def snap(values, guide, r, eps):
    """Guided filter: moves the soft edges of `values` onto the edges of the picture."""
    mg, mv = box(guide, r), box(values, r)
    a = (box(guide * values, r) - mg * mv) / (box(guide * guide, r) - mg * mg + eps)
    b = mv - a * mg
    return box(a, r) * guide + box(b, r)


def smoothstep(low, high, x):
    t = ((x - low) / (high - low)).clip(0, 1)
    return t * t * (3 - 2 * t)


def estimate(model, picture):
    """Relative nearness 0..1 from the network, at its own small size."""
    import numpy as np
    import onnxruntime as ort
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    options.inter_op_num_threads = 1
    session = ort.InferenceSession(model, options, providers=['CPUExecutionProvider'])
    scale = MODEL_SIDE / min(picture.size)
    size = [min(1540, max(14, round(v * scale / 14) * 14)) for v in picture.size]
    x = np.asarray(picture.resize(size), dtype=np.float32) / 255
    x = ((x - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]).transpose(2, 0, 1)[None].astype(np.float32)
    d = session.run(None, {session.get_inputs()[0].name: x})[0].squeeze().astype(np.float32)
    return (d - d.min()) / max(1e-6, float(d.max() - d.min()))


def threshold(depth, clock):
    """Where to cut foreground from background, or None if the picture has no clear layers.

    A good cut follows a real edge: the depth jumps there. Among good cuts the one that covers a part of the clock
    but not most of it wins.
    """
    import numpy as np
    gy, gx = np.gradient(depth)
    slope = np.hypot(gx, gy)
    x1, y1, x2, y2 = clock
    best, best_score = None, 0.0
    for t in np.linspace(0.06, 0.8, 38):
        mask = depth > t
        area = float(mask.mean())
        if not 0.02 < area < 0.92:
            continue
        edge = np.zeros_like(mask)
        edge[:, 1:] |= mask[:, 1:] != mask[:, :-1]
        edge[1:, :] |= mask[1:, :] != mask[:-1, :]
        sharp = float(np.median(slope[edge])) if edge.any() else 0.0
        covered = float(mask[y1:y2, x1:x2].mean())
        if covered > 0.45:
            continue
        fit = 1.0 if 0.06 <= covered <= 0.35 else 0.6
        if sharp * fit > best_score:
            best, best_score = float(t), sharp * fit
    return best if best_score > 0.004 else None


def describe(rgb, depth, alpha, clock):
    """Numbers a clock or a camera move can be placed by."""
    import numpy as np
    from PIL import Image
    luma = rgb @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    x1, y1, x2, y2 = clock
    area = luma[y1:y2, x1:x2]
    small = Image.fromarray((rgb * 255).astype('uint8')).resize((64, 64)).quantize(5)
    palette = small.getpalette()
    colours = ['#%02x%02x%02x' % tuple(palette[i * 3:i * 3 + 3]) for _, i in sorted(small.getcolors(), reverse=True)]
    # the middle of what is in front, pulled down where everything is front (ground)
    weight = alpha if alpha is not None else depth
    h, w = weight.shape
    detail = np.abs(np.gradient(luma)[0]) + np.abs(np.gradient(luma)[1]) + 0.01
    weight = weight * detail
    total = float(weight.sum()) or 1.0
    return {
        'clock': {
            'rect': [round(v, 4) for v in (x1 / w, y1 / h, x2 / w, y2 / h)],
            'covered': round(float(alpha[y1:y2, x1:x2].mean()), 3) if alpha is not None else 0,
            'brightness': round(float(area.mean()), 3),
            'contrast': round(float(area.std()), 3),
        },
        'colours': colours,
        'focal': [round(float((weight.sum(0) * np.arange(w)).sum() / total / w), 3),
                  round(float((weight.sum(1) * np.arange(h)).sum() / total / h), 3)],
    }


def make(picture_file, model, screen, folder):
    """Writes the assets of one picture into `folder`."""
    import numpy as np
    from PIL import Image, ImageFilter, ImageOps
    Image.MAX_IMAGE_PIXELS = MAX_PIXELS
    with Image.open(picture_file) as opened:
        if opened.width * opened.height > MAX_PIXELS or min(opened.size) < 64:
            raise ValueError('the picture is too large or too small')
        opened.draft('RGB', tuple(2 * v for v in screen))  # cheaper decoding of big JPEGs
        picture = ImageOps.exif_transpose(opened)
    if picture.has_transparency_data:  # on black, as GNOME shows it
        picture = Image.alpha_composite(Image.new('RGBA', picture.size, 'black'), picture.convert('RGBA'))
    picture = picture.convert('RGB')
    screen = [min(v, MAX_SIDE) for v in screen]
    size = cover(*picture.size, *screen)
    picture = picture.resize(size, Image.LANCZOS)
    rgb = np.asarray(picture, dtype=np.float32) / 255
    luma = rgb.mean(2)
    small = estimate(model, picture)

    depth = np.asarray(Image.fromarray(small).resize(size, Image.BICUBIC)).clip(0, 1)
    depth = snap(depth, luma, max(2, size[0] // 320), 1e-3).clip(0, 1)

    # the part of the picture that is on the screen
    left, top = (max(0, (s - v) // 2) for s, v in zip(size, screen))
    seen = [min(size[0], screen[0]), min(size[1], screen[1])]
    clock = [int(left + CLOCK[0] * seen[0]), int(top + CLOCK[1] * seen[1]),
             int(left + CLOCK[2] * seen[0]), int(top + CLOCK[3] * seen[1])]
    k = small.shape[1] / size[0]
    cut = threshold(small, [int(v * k) for v in clock])
    alpha = None
    if cut is not None:
        soft = smoothstep(cut - 0.02, cut + 0.02, depth)
        alpha = smoothstep(0.1, 0.9, snap(soft, luma, 3, 1e-4).clip(0, 1))
        cutout = np.dstack([rgb, alpha])
        Image.fromarray((cutout * 255 + 0.5).astype('uint8'), 'RGBA').save(f'{folder}/foreground.png', compress_level=4)

    # For parallax: near edges reach a little into the background, so that what is stretched when they move is
    # background and never the subject; the square root gives distant subjects their share of the movement.
    near = Image.fromarray((np.sqrt(depth) * 255 + 0.5).astype('uint8'), 'L').filter(ImageFilter.MaxFilter(5))
    near = near.resize([v // 2 for v in size], Image.BOX).filter(ImageFilter.GaussianBlur(0.7))  # no stairs along edges
    near.save(f'{folder}/depth.png')
    meta = {'version': VERSION, 'size': list(size), 'screen': screen, 'threshold': cut and round(cut, 3),
            **describe(rgb, depth, alpha, clock)}
    with open(f'{folder}/meta.json', 'w', encoding='utf-8') as f:
        json.dump(meta, f, indent=1)


def folder_size(path):
    return sum(e.stat().st_size for e in os.scandir(path) if e.is_file())


def evict(cache, keep, limit):
    """Oldest use first, until everything fits; leftovers of an interrupted run go too."""
    folders = [e for e in os.scandir(cache) if e.is_dir(follow_symlinks=False) and e.name != 'links']
    for e in [e for e in folders if e.name.startswith('.new-') and e.path != keep]:
        shutil.rmtree(e.path, ignore_errors=True)
    folders = sorted((e for e in folders if not e.name.startswith('.')), key=lambda e: e.stat().st_mtime, reverse=True)
    total = 0
    for e in folders:
        total += folder_size(e.path)
        if total > limit and e.path != keep:
            shutil.rmtree(e.path, ignore_errors=True)
    for e in os.scandir(os.path.join(cache, 'links')):
        if not os.path.exists(e.path):
            os.unlink(e.path)


def link(cache, name, folder):
    new = os.path.join(cache, 'links', f'.{name}')
    if os.path.lexists(new):
        os.unlink(new)
    os.symlink(os.path.join('..', os.path.basename(folder)), new)
    os.replace(new, os.path.join(cache, 'links', name))


def digest(path, screen):
    if os.path.getsize(path) > MAX_BYTES:
        raise ValueError('the file is too large')
    h = hashlib.sha256(f'{VERSION} {screen[0]}x{screen[1]} '.encode())
    with open(path, 'rb') as f:
        while block := f.read(1 << 20):
            h.update(block)
    return h.hexdigest()[:32]


def main():
    default = os.path.join(os.environ.get('XDG_CACHE_HOME') or os.path.expanduser('~/.cache'), 'spaces', 'depth')
    parser = argparse.ArgumentParser()
    parser.add_argument('picture')
    parser.add_argument('--model', required=True)
    parser.add_argument('--screen', required=True)
    parser.add_argument('--key')
    parser.add_argument('--cache', default=default)
    parser.add_argument('--limit', type=int, default=300)
    args = parser.parse_args()
    os.umask(0o077)
    try:
        screen = [int(v) for v in args.screen.split('x')]
        if len(screen) != 2 or not all(64 <= v <= 16384 for v in screen):
            raise ValueError('bad screen size')
        if args.key and not re.fullmatch('[0-9a-f]{8,64}', args.key):
            raise ValueError('bad key')
        os.makedirs(os.path.join(args.cache, 'links'), exist_ok=True)
        done = os.path.join(args.cache, digest(args.picture, screen))
        if os.path.exists(f'{done}/meta.json'):
            os.utime(done)
        else:
            shutil.rmtree(done, ignore_errors=True)
            new = tempfile.mkdtemp(prefix='.new-', dir=args.cache)
            try:
                make(args.picture, args.model, screen, new)
                os.rename(new, done)
            finally:
                shutil.rmtree(new, ignore_errors=True)
        if args.key:
            link(args.cache, args.key, done)
        evict(args.cache, done, args.limit << 20)
        print(json.dumps({'dir': done}))
    except Exception as e:  # a broken picture must end in a sentence, not in a traceback in the user's log
        # only our own sentences: others may contain the file's name
        print(json.dumps({'error': str(e) if type(e) is ValueError else type(e).__name__}))
        sys.exit(1)


if __name__ == '__main__':
    main()
