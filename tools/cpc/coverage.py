#!/usr/bin/env python3
"""Pokrytí kódu CPC-M2: které instrukce převedených rutin záznamy provedly.

    ./tools/cpc/tracerooms.py && ./tools/cpc/tracesprites.py && ./tools/cpc/tracepanel.py && ./tools/cpc/coverage.py [--verbose]

Rutiny, které převádí `app/cpc/roomRenderer.js` (rozsahy `ROUTINES`), proti
adresám, které provedly záznamy `build/cpc/{rooms,sprites,panel}/pcs.json`.
Instrukce se berou z disassembly `sources/asm/cpc/threeweeks.asm`.
Neprovedená instrukce je místo, které `match*` nedrží – vypíše se.

Tisk 16 × 16 (`$600F`, `$2DD4`) hra v CPC-M2 nevolá; převod ho má a drží ho
`matchrooms` na umělých proudech z CPC-M1 (`traceprint.py`) – tady není.
"""
import json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402

# (začátek, konec) – konec je první adresa za rutinou
ROUTINES = [
    (0x04D6, 0x04FA, 'linka níž $04D6, vektor znaku $04E7, slovo tabulky $04EA'),
    (0x31BD, 0x3211, 'osm řádků bufferu s vyměněnými pery $31BD'),
    (0x3211, 0x3236, 'zpoždění $3211'),
    (0x3258, 0x32B5, 'tisk do bufferu $3258, fronta tisků $326C, $3285'),
    (0x3344, 0x335A, 'start hry na obrazovce $3344'),
    (0x3905, 0x3934, 'hladina $3905'),
    (0x393A, 0x3993, 'panel $393A'),
    (0x3BF0, 0x3C68, 'start hry $3BF0'),
    (0x4AA5, 0x4AAE, 'mazání jmen $4AA5'),
    (0x4AB6, 0x4C02, 'nesené předměty $4AB6, přeskok $4B20, stavba místnosti $4B3B, buffer na obrazovku $4BE6'),
    (0x5880, 0x58C9, 'zrcadlení Wallyho $5880, $589F'),
    (0x58CE, 0x594B, 'Wally $58CE, předměty $58F7, $58FE, $5919'),
    (0x5E90, 0x5EA4, 'tabulka tisků $5E90'),
    (0x5ED3, 0x5F03, 'mazání obrazovky $5ED3'),
    (0x5F11, 0x600F, 'tisková rutina $5F11'),
    (0x6021, 0x605D, 'sprity do bufferu $6021, $603F'),
    (0x6153, 0x6199, 'znak 8 × 8 $6153'),
    (0x6239, 0x6507, 'ukládání pozadí $6239, sprity $628A, $62A8, $62DC, $6392, $63A7, $6457'),
    (0x6D09, 0x6D8A, 'mazání spritů $6D09, znak do bufferu $6D43'),
    (0x6DAB, 0x6E7B, 'fronta tisků do bufferu $6DAB, $6DCD, špinavé obdélníky $6E0C'),
    (0x6F4F, 0x6F7A, 'seznam špinavých obdélníků $6F4F, $6F67'),
]


def instructions():
    out = []
    for line in open(S.ASM):
        m = re.match(r'^\$([0-9A-F]{4})  ([0-9a-f]+) +(.*)$', line)
        if m and m.group(3).split()[0] not in ('DEFB', 'DEFM', 'DEFS', 'DEFW'):
            out.append((int(m.group(1), 16), m.group(3).split(';')[0].strip()))
    return out


def main():
    verbose = '--verbose' in sys.argv
    pcs = set()
    for name in ('rooms', 'sprites', 'panel'):
        pcs.update(json.load(open(os.path.join(S.L.BUILD, name, 'pcs.json'))))
    code = instructions()
    total = done = 0
    for lo, hi, what in ROUTINES:
        mine = [(a, text) for a, text in code if lo <= a < hi]
        missed = [(a, text) for a, text in mine if a not in pcs]
        total += len(mine)
        done += len(mine) - len(missed)
        print('$%04X-$%04X %-88s %4d z %4d' % (lo, hi - 1, what, len(mine) - len(missed), len(mine)))
        if verbose or len(missed) <= 16:
            for a, text in missed:
                print('    $%04X %s' % (a, text))
    print('pokrytí kódu CPC-M2: %d z %d instrukcí' % (done, total))


if __name__ == '__main__':
    main()
