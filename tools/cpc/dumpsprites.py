#!/usr/bin/env python3
"""Sprity z programu CPC → `data/cpc/sprites.json`.

    ./tools/cpc/tracerooms.py && ./tools/cpc/tracesprites.py && ./tools/cpc/tracepanel.py && ./tools/cpc/dumpsprites.py [--dir data/cpc]

Celé tabulky, průchodem dat (`sources/docs/cpc/disasm_notes.md`):

- `$5D10`: adresy 192 řádků obrazu
- `$6199`: masky 16 per režimu 0
- `$7106`: sada panelu – ukazatele 5 spritů (dvě postavy po dvou, lebka)
- `$7172`: sada předmětů – 20 ukazatelů
- `$934B`: sada Wallyho – 20 ukazatelů (fáze 17–19 jsou týž prázdný sprite
  `$9EC1`, do kterého si hra kreslí – CPC-M3)

★ Sprite je **proud běhů**, ne bitmapa s maskou, a délku nemá nikde
zapsanou: proudy jsou to, co kreslicí rutiny v záznamech **četly** (všech
45 spritů se kreslí celých) – `build/cpc/{sprites,rooms,panel}/reads.json`
v oblasti spritů `$7106`–`$9FFF`.

**Stav v operandech instrukcí** (`operands`) – výchozí hodnoty z programu:
vektor znaku `$04E8`, znaková sada `$617C`, rutina tabulky tisků `$5E9B`,
počty řádků `$6256`, `$6308`, `$6483`, ukládací rutina `$62DD`, počty
zrcadlení `$58A4`, `$58A6`, sloupec obdélníku `$6E41`, počet mazaných řádků
`$5EED`, konce bloku tisku `$5FEC`, `$5FF3`.

Sady spritů zvířat a zařízení (`$70D2`–`$7171`) přijdou s CPC-M4.
"""
import argparse, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402

L = S.L
AREA = (0x7106, 0xA000)         # ukazatele sad a proudy spritů
WHOLE = [
    (0x5D10, 0x5E90, 'screenRows'),         # adresy 192 řádků obrazu
    (0x6199, 0x61A9, 'penMasks'),           # masky 16 per režimu 0
    (0x7106, 0x7110, 'panelSpriteSet'),     # sada panelu: ukazatele 5 spritů
    (0x7172, 0x719A, 'objectSpriteSet'),    # sada předmětů: 20 ukazatelů
    (0x934B, 0x9373, 'wallySpriteSet'),     # sada Wallyho: 20 ukazatelů
]
# stav v operandech instrukcí (`app/cpc/roomRenderer.js`, hlavička)
OPERANDS = [('charRoutineLow', 0x04E8), ('charRoutineHigh', 0x04E9), ('charsetLow', 0x617C), ('charsetHigh', 0x617D),
            ('streamPrinterLow', 0x5E9B), ('streamPrinterHigh', 0x5E9C), ('spriteLines1', 0x6256),
            ('spriteLines2', 0x6308), ('saveRoutineLow', 0x62DD), ('saveRoutineHigh', 0x62DE),
            ('spriteLines3', 0x6483), ('swappedSprites', 0x58A4), ('swappedLines', 0x58A6),
            ('dirtyColumnLow', 0x6E41), ('dirtyColumnHigh', 0x6E42), ('clearedLines', 0x5EED),
            ('blockEndE', 0x5FEC), ('blockEndD', 0x5FF3)]
SETS = {'panel': (0x7106, 5), 'objects': (0x7172, 20), 'wally': (0x934B, 20)}


def all_reads():
    out = set()
    for name in ('rooms', 'sprites', 'panel'):
        out.update(json.load(open(os.path.join(L.BUILD, name, 'reads.json'))))
    return out


def inside(a, parts):
    return any(lo <= a < hi for lo, hi, *_ in parts)


def parts():
    M = L.memory_image()
    reads = {a for a in all_reads() if AREA[0] <= a < AREA[1] and not inside(a, WHOLE)}
    out = list(WHOLE)
    segments = S.segments(reads)
    for name, (table, count) in SETS.items():
        for k in range(count):
            p = M[table + 2 * k] | M[table + 2 * k + 1] << 8
            if not any(lo <= p < hi for lo, hi in segments):
                raise SystemExit('sprite %d sady %s ($%04X) záznamy nečetly' % (k, name, p))
    for lo, hi in segments:
        out.append((lo, hi, 'spriteStreams'))           # proudy spritů
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--dir', default=L.DATA)
    args = ap.parse_args()
    S.data_file(os.path.join(args.dir, 'sprites.json'), parts(), {'operands': S.values(OPERANDS)})


if __name__ == '__main__':
    main()
