#!/usr/bin/env python3
"""Přehraje nahrávku RZX a po snímcích ukládá RAM a obrazovku.

    ./tools/playrzx.py [--every N] [--shots 100,5000,…] [--out DIR] [--map FILE]
                       [--watch $F6F6,…] [--loop $BBBA] [--image]

Nahrávka `sources/rzx/threeweeks48k.rzx` (SPIN 0.5, 75 688 snímků = 25,2 min)
je snapshot 48K v úvodní hudbě a vstupy jedné partie **až do konce hry**
(`CONGRATULATIONS! YOU SOLVED 100%`). ★ Její snapshot je z kazety **Erbe**
(`tools/matchimage.py`, kontrola 5), ne z předlohy; vydání se liší jen ve
zbytcích systémových proměnných a BASICu ze stroje, na kterém se kazeta
ukládala (`sources/docs/tape_layout.md` §5).

`--image` to doloží: v snapshotu nahrávky nahradí všechny bajty, ve kterých
se Erbe liší od předlohy, bajty **předlohy**, přehraje nahrávku nad ní a na
konci porovná RAM obou přehrání – mimo zaměněné bajty musí být stejná
(přehrávač navíc sám spadne, když program přečte port jindy než v nahrávce).

Přehrává SkoolKit (`skoolkit.rzxplay`): každý snímek proběhne přesně tolik
instrukcí, kolik zaznamenal emulátor, a čtení portů vrací zaznamenané
hodnoty. ★ Hra běží se zakázaným přerušením a na snímek nečeká, takže snímky
nahrávky nejsou průchody hlavní smyčky – ty dává `--loop`.
"""
import argparse, os, sys, types

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import twiplib as L          # noqa: E402

L.skoolkit_path()
sys.path.insert(0, L.RETRO)
from scr2png import scr_to_rgb, write_png      # noqa: E402
from skoolkit import rzxplay                   # noqa: E402

RZX = L.RZX


def ram48(memory):
    """RAM `$4000`–`$FFFF` z paměti simulátoru."""
    return bytes(memory[0x4000:0x10000])


class Recorder:
    """Místo okna SkoolKitu: `draw()` se volá po každém snímku."""

    def __init__(self, out, every, shots, context_ref, watch=(), loop=None):
        self.out, self.every, self.shots = out, every, set(shots)
        self.context_ref = context_ref
        self.saved = []
        self.watch = {a: None for a in watch}
        self.changes = []
        self.loop, self.passes = loop, []

    def draw(self, scr, frame, border):
        ctx = self.context_ref[0]
        if getattr(self, 'on_frame', None):
            self.on_frame(frame, scr, ctx)
        if self.loop is not None:
            # mapa provedených adres za tenhle snímek (CSimulator ji plní
            # v exec_frame); začátek smyčky v ní = průchod začal v tomto snímku
            if self.loop in ctx.exec_map:
                self.passes.append(frame)
            ctx.exec_map.clear()
        for a, old in self.watch.items():
            v = ctx.simulator.memory[a]
            if v != old:
                self.changes.append((frame, a, old, v))
                self.watch[a] = v
        if self.every and frame % self.every == 0:
            ram = ram48(ctx.simulator.memory)
            path = os.path.join(self.out, 'ram%06d.bin' % frame)
            open(path, 'wb').write(ram)
            self.saved.append(path)
        if frame in self.shots:
            write_png(os.path.join(self.out, 'frame%06d.png' % frame),
                      scr_to_rgb(bytes(scr)), 256, 2)
            open(os.path.join(self.out, 'frame%06d.scr' % frame), 'wb').write(bytes(scr))
        return True


def with_snapshot(rzx, snapshot, out):
    """Kopie nahrávky `rzx` s vloženým snapshotem nahrazeným souborem
    `snapshot` (blok `$30`, nekomprimovaně). ★ Volba `snapshot` přehrávače
    SkoolKitu nestačí: snapshot vložený v nahrávce ji přebije."""
    raw = open(rzx, 'rb').read()
    data = open(snapshot, 'rb').read()
    ext = os.path.splitext(snapshot)[1][1:].lower().encode().ljust(4, b'\0')
    res, i, done = bytearray(raw[:10]), 10, False
    while i < len(raw):
        bid = raw[i]
        length = int.from_bytes(raw[i + 1:i + 5], 'little')
        if bid == 0x30 and not done:
            body = (0).to_bytes(4, 'little') + ext + len(data).to_bytes(4, 'little') + data
            res += bytes([0x30]) + (len(body) + 5).to_bytes(4, 'little') + body
            done = True
        else:
            res += raw[i:i + length]
        i += length
    assert done, 'v nahravce neni snapshot'
    open(out, 'wb').write(res)
    return out


def play(rzx=RZX, out=None, every=1000, shots=(), map_path=None, stop=0, watch=(),
         loop=None, snapshot=None, on_frame=None):
    out = out or os.path.join(L.BUILD, 'rzx')
    os.makedirs(out, exist_ok=True)
    if snapshot:
        rzx = with_snapshot(rzx, snapshot, os.path.join(out, 'with-snapshot.rzx'))
    ref = [None]
    rec = Recorder(out, every, shots, ref, watch, loop)
    rec.on_frame = on_frame
    rzxplay.get_screen = lambda *a: rec
    real_context = rzxplay.RZXContext

    def context(screen):
        ctx = real_context(screen)
        if loop is not None:
            ctx.exec_map = set()
        ref[0] = ctx
        return ctx
    rzxplay.RZXContext = context
    options = types.SimpleNamespace(
        cmio=False, flags='0', force=False, fps=0, map=map_path, screen=True,
        python=False, quiet=True, scale=1, snapshot=None, stop=stop, trace=None,
        dump=None)
    rzxplay.run(rzx, options)
    return rec, ref[0]


def image_snapshot(path):
    """Snapshot nahrávky s bajty předlohy všude, kde se od ní liší vydání
    Erbe → soubor `.z80`; vrátí seznam zaměněných adres."""
    L.skoolkit_path()
    ext, data = L.rzx_snapshot()
    tmp = path + '.orig.' + ext.lower()
    open(tmp, 'wb').write(data)
    snap = L.snapshot_info(tmp)
    ram = list(snap.ram(-1))
    erbe, ref = L.memory_image(L.TAPE_ERBE), L.memory_image(L.TAPE)
    swapped = [a for a in range(L.BLOCK, L.BLOCK_END) if erbe[a] != ref[a]]
    for a in swapped:
        assert ram[a - 0x4000] == erbe[a], 'snapshot uz bajt $%04X prepsal' % a
        ram[a - 0x4000] = ref[a]
    snap.set_ram(ram)
    snap.write(path)
    return swapped


def out_dir(args):
    return args.out or os.path.join(L.BUILD, 'rzx')


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--every', type=int, default=1000)
    ap.add_argument('--shots', default='')
    ap.add_argument('--out')
    ap.add_argument('--map')
    ap.add_argument('--stop', type=int, default=0)
    ap.add_argument('--watch', default='')
    ap.add_argument('--loop')
    ap.add_argument('--snapshot')
    ap.add_argument('--image', action='store_true',
                    help='prehrat nad obrazem predlohy a porovnat s prehranim nad Erbe')
    args = ap.parse_args()
    shots = [int(x) for x in args.shots.split(',') if x]
    watch = [int(x.lstrip('$'), 16) for x in args.watch.split(',') if x]
    loop = int(args.loop.lstrip('$'), 16) if args.loop else None
    if args.image:
        out = out_dir(args)
        os.makedirs(out, exist_ok=True)
        snap = os.path.join(out, 'image.z80')
        swapped = set(image_snapshot(snap))
        rec, ctx = play(out=out, every=0)
        erbe = ram48(ctx.simulator.memory)
        rec, ctx = play(out=out, every=0, snapshot=snap)
        ref = ram48(ctx.simulator.memory)
        d = [a for a in range(0x4000, 0x10000) if erbe[a - 0x4000] != ref[a - 0x4000]]
        rest = [a for a in d if a not in swapped]
        print('nad predlohou prehrano %d snimku; zamenenych bajtu %d, z nich na konci '
              'stale jinych %d (program je neprepsal)' % (ctx.frame_count, len(swapped),
                                                          len(d) - len(rest)))
        print('playrzx --image: %d kontrol, %d rozdilu'
              % (0xC000 - len(swapped), len(rest)))
        sys.exit(1 if rest else 0)
    rec, ctx = play(out=args.out, every=args.every, shots=shots,
                    map_path=args.map, stop=args.stop, watch=watch, loop=loop,
                    snapshot=args.snapshot)
    print('prehrano %d snimku, ulozeno %d vypisu RAM do %s' % (
        ctx.frame_count, len(rec.saved),
        os.path.dirname(rec.saved[-1]) if rec.saved else '-'))
    if loop is not None and len(rec.passes) > 1:
        p = rec.passes
        gaps = [b - a for a, b in zip(p, p[1:])]
        print('$%04X: %d pruchodu ve snimcich %d-%d, prumer %.3f snimku na pruchod'
              % (loop, len(p), p[0], p[-1], (p[-1] - p[0]) / (len(p) - 1)))
        import collections
        print('  mezery (snimky): ' + ', '.join(
            '%d x%d' % kv for kv in sorted(collections.Counter(gaps).items())))
        open(os.path.join(out_dir(args), 'passes.txt'), 'w').write(
            '\n'.join(str(f) for f in p) + '\n')
    for frame, a, old, v in rec.changes:
        print('snimek %6d  $%04X: %s -> $%02X' % (
            frame, a, '--' if old is None else '$%02X' % old, v))


if __name__ == '__main__':
    main()
