#!/usr/bin/env python3
"""Pokrytí kódu M2: které instrukce převedených rutin záznamy provedly.

    ./tools/tracerooms.py && ./tools/tracesprites.py && ./tools/tracepanel.py && ./tools/coverage.py [--verbose]

Rutiny, které převádí `app/zx/roomRenderer.js` (rozsahy `ROUTINES`), proti
adresám, které provedly záznamy `build/{rooms,sprites,panel}/pcs.json`.
Instrukce se berou z disassembly `sources/asm/threeweeks.skool`. Neprovedená
instrukce je místo, které `match*` nedrží – vypíše se.
"""
import json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import twiplib as L                                               # noqa: E402

# (začátek, konec) – konec je první adresa za rutinou
ROUTINES = [
    (0x6C00, 0x6C13, 'vektor znaku a slovo tabulky'),
    (0xA451, 0xA4B0, 'barvy předmětu $A451'),
    (0xA4C9, 0xA4E9, 'mazání obrazovky $A4C9'),
    (0xA4E9, 0xA612, 'tisková rutina $A4E9'),
    (0xA624, 0xA68A, 'sprite do videopaměti $A624'),
    (0xA68A, 0xA6CB, 'řada LDI $A68A'),
    (0xA795, 0xA7F1, 'znak 8 × 8 $A795'),
    (0xA85D, 0xA86C, 'adresa o linku níž $A85D'),
    (0xBD08, 0xBD14, 'první fáze Wallyho $BD08'),
    (0xC217, 0xC26A, 'barva Wallyho $C217'),
    (0xC2C4, 0xC2F3, 'hladina $C2C4'),
    (0xC2F9, 0xC35F, 'panel $C2F9'),
    (0xC579, 0xC60C, 'start hry $C579'),
    (0xCE73, 0xCEA5, 'rutiny místnosti $CE73, $CE83'),
    (0xD416, 0xD41F, 'mazání jmen $D416'),
    (0xD42D, 0xD4BE, 'nesené předměty $D42D, přeskok $D4B1'),
    (0xD4BE, 0xD5DD, 'stírání $D4BE, buffer na obrazovku $D50F, stavba místnosti $D53F'),
    (0xE0FE, 0xE526, 'zrcadlení, znak do bufferu, sprity, předměty $E0FE–$E525'),
]


def instructions():
    out = []
    for line in open(os.path.join(L.ROOT, 'sources', 'asm', 'threeweeks.skool')):
        m = re.match(r'^[ *a-z]\$([0-9A-F]{4}) (\S+)', line)
        if m and m.group(2) not in ('DEFB', 'DEFM', 'DEFS', 'DEFW'):
            out.append((int(m.group(1), 16), line[7:].split(';')[0].strip()))
    return out


def main():
    verbose = '--verbose' in sys.argv
    pcs = set()
    for name in ('rooms', 'sprites', 'panel'):
        pcs.update(json.load(open(os.path.join(L.BUILD, name, 'pcs.json'))))
    code = instructions()
    total = done = 0
    for lo, hi, what in ROUTINES:
        mine = [(a, text) for a, text in code if lo <= a < hi]
        missed = [(a, text) for a, text in mine if a not in pcs]
        total += len(mine)
        done += len(mine) - len(missed)
        print('$%04X-$%04X %-70s %4d z %4d' % (lo, hi - 1, what, len(mine) - len(missed), len(mine)))
        if verbose or len(missed) <= 12:
            for a, text in missed:
                print('    $%04X %s' % (a, text))
    print('pokryti kodu M2: %d z %d instrukci' % (done, total))


if __name__ == '__main__':
    main()
