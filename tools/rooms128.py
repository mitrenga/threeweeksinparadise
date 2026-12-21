#!/usr/bin/env python3
"""Obrázky místností varianty ZX 128K → `build/rooms128/`.

    ./tools/rooms128.py [místnost …]        # bez argumentů 24 a 31–36

Originál 128K (`tools/tw128lib.py`, kód bez záplat, stránkování portem
`$7FFD`) běží v simulátoru od startu hry `$8EE8`; po startu a panelu
(zastávka `$8EFA` před stavbou místnosti) se zápisem do dat přepíše místnost `($6CD8)`
a hlavní smyčka `$8DD4` udělá `PASSES` průchodů bez kláves – s rutinami
místností, tedy i se zvířaty a zařízeními. Obraz je videopaměť po posledním
průchodu.

`--wally x,y` postaví Wallyho jinam (`$6CB6` / `$6CB7` po startu `$58B8`), `--48`
udělá totéž nad variantou 48K (místnosti 0–30) pro srovnání.

Jen ohledání: nic se neporovnává, remake z toho nic nebere.
"""
import os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import tw128lib as W                                               # noqa: E402

W.L.skoolkit_path()
sys.path.insert(0, W.L.RETRO)
from skoolkit.simulator import Simulator                           # noqa: E402
from skoolkit.simutils import PC, SP                               # noqa: E402
from scr2png import scr_to_rgb, write_png                          # noqa: E402

OUT = os.path.join(W.L.BUILD, 'rooms128')
PASSES = 3
RETURN = 0x0000
V128 = dict(start=0x8EE8, placed=0x8EFA, loop=0x8DD4, loop_end=0x8E25, room=0x6CD8,
            wally=0x6CB6, stack=0x6CAE, rooms=37)
V48 = dict(start=0xBCCF, placed=0xBCE1, loop=0xBBBA, loop_end=0xBC0B, room=0xF6CD,
           wally=0xF6AB, stack=0x10000, rooms=31)


class Machine:
    """64K + stránky RAM; port `$7FFD` mění stránku nahoře. Klávesy žádné."""

    def __init__(self, v128):
        if v128:
            self.pages = W.pages()
            self.top = 0
            self.mem = bytearray(W.rom1()) + self.pages[5] + self.pages[2] + self.pages[0]
        else:
            self.pages = None
            self.mem = bytearray(W.L.memory_image())
        self.sim = Simulator(self.mem, {'PC': RETURN, 'SP': 0})
        self.sim.set_tracer(self)
        self.keys = {}              # řada klávesnice (horní bajt portu) → stisknuté bity

    def read_port(self, registers, port, *rest):
        if port & 1:
            return 0x00
        value = 0xFF
        for row, bits in self.keys.items():
            if not (port >> 8) & ~row & 0xFF:
                value &= ~bits
        return value & 0xFF

    def write_port(self, registers, port, value, *rest):
        if self.pages is not None and port & 0x8002 == 0:
            self.pages[self.top][:] = self.mem[0xC000:]
            self.top = value & 7
            self.mem[0xC000:] = self.pages[self.top]

    def run(self, address, until, stops=None, limit=20_000_000):
        r = self.sim.registers
        r[PC] = address
        n = 0
        while r[PC] != until:
            if stops and r[PC] in stops:
                stops[r[PC]]()
            self.sim.run()
            n += 1
            assert n < limit, 'od $%04X nedoslo na $%04X (PC $%04X)' % (address, until, r[PC])


def game(room, v128=True, wally=None):
    """Stroj po startu hry v místnosti `room` (Wally na `wally` = (x, y))."""
    v = V128 if v128 else V48
    m = Machine(v128)
    r, mem = m.sim.registers, m.mem
    sp = (v['stack'] - 2) & 0xFFFF
    r[SP] = sp
    mem[sp], mem[sp + 1] = RETURN & 255, RETURN >> 8

    def placed():
        mem[v['room']] = room
        if wally:
            mem[v['wally']], mem[v['wally'] + 1] = wally

    m.run(v['start'], RETURN, {v['placed']: placed})
    m.v = v
    return m


def picture(room, v128=True, wally=None, passes=PASSES):
    m = game(room, v128, wally)
    for _ in range(passes):
        m.run(m.v['loop'], m.v['loop_end'])
    return bytes(m.mem[0x4000:0x5B00])


def main():
    args = sys.argv[1:]
    v128 = '--48' not in args
    wally = None
    if '--wally' in args:
        wally = tuple(int(n, 0) for n in args[args.index('--wally') + 1].split(','))
        del args[args.index('--wally'):args.index('--wally') + 2]
    rooms = [int(a) for a in args if not a.startswith('--')] or [24, 31, 32, 33, 34, 35, 36]
    os.makedirs(OUT, exist_ok=True)
    for room in rooms:
        scr = picture(room, v128, wally)
        path = os.path.join(OUT, 'room%02d-%s.png' % (room, '128k' if v128 else '48k'))
        write_png(path, scr_to_rgb(scr), 256, 3)
        print(os.path.relpath(path, W.L.ROOT))


if __name__ == '__main__':
    main()
