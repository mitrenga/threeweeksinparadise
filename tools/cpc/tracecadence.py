#!/usr/bin/env python3
"""Kadence hlavní smyčky verze CPC: kolik mikrosekund trvá průchod.

    tools/cpc/tracecadence.py [--seconds N]

Hlavní smyčka hry je `$3087`–`$30D5` (26 volání, na konci `JR $307D`).
★ Přerušení jsou zakázaná a program firmware nevolá. Kdyby na zpětný běh
čekal, četl by port B PPI (bit 0 = VSYNC) – kdo ho čte, říká výpis
(`čekání na snímek`); ★ nečte ho nikdo, smyčka na snímek nečeká. Úvodní
obrazovka jde smyčkou `$0119`.

Simulátor (`svision/tools/retro/cpc/cpcemu.py`) počítá instrukce v celých
mikrosekundách, takže čas je čas stroje. Skripty kláves jsou z
`playtrace.SCRIPTS`.
"""
import argparse, collections, os, statistics, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import playtrace as P                                             # noqa: E402
import simlib as S                                                # noqa: E402

MAIN_LOOP, TITLE_LOOP = 0x3087, 0x0119
FRAME_US = S.FRAME_US


def stats(name, stamps):
    d = [b - a for a, b in zip(stamps, stamps[1:])]
    if not d:
        print('%-22s žádný průchod' % name)
        return
    frames = collections.Counter(round(x / FRAME_US) for x in d)
    mean = statistics.mean(d)
    print('%-22s %5d průchodů: %d–%d µs, průměr %.0f µs = %.2f ms, medián %d µs; snímků na průchod: %s'
          % (name, len(d), min(d), max(d), mean, mean / 1000, statistics.median(d),
             ', '.join('%d× %d' % (n, f) for f, n in sorted(frames.items()))))


class Vsync:
    """Kdo čte port B PPI (VSYNC) a kolikrát za průchod."""

    def __init__(self, m):
        self.pcs = collections.Counter()
        inner = m.read_port

        def read_port(registers, port):
            if not port & 0x0800 and (port >> 8) & 3 == 1:
                self.pcs[m.r[S.PC]] += 1
            return inner(registers, port)
        m.sim.set_tracer(type('T', (), {'read_port': staticmethod(read_port),
                                        'write_port': staticmethod(m.write_port)})())


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--seconds', type=float, default=60)
    a = ap.parse_args()
    for script in ('title', 'idle', 'right', 'game', 'game2'):
        m = S.machine(track=False)
        stamps = {MAIN_LOOP: [], TITLE_LOOP: []}
        for pc in stamps:
            m.traps[pc] = lambda mm, pc=pc: stamps[pc].append(mm.us)
        v = Vsync(m)
        P.play(P.SCRIPTS[script], a.seconds, machine=m)
        stats('%s: úvod' % script, stamps[TITLE_LOOP])
        stats('%s: hra' % script, stamps[MAIN_LOOP])
        print('%-22s čekání na snímek (čtení portu B): %s' % ('', ', '.join(
            '$%04X %d×' % kv for kv in sorted(v.pcs.items())) or 'žádné'))


if __name__ == '__main__':
    main()
