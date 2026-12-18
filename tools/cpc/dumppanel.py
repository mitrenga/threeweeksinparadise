#!/usr/bin/env python3
"""Panel z programu CPC → `data/cpc/panel.json`.

    ./tools/cpc/tracepanel.py && ./tools/cpc/dumppanel.py [--dir data/cpc]

Co panel `$393A` a nesené předměty `$4ABF` potřebují:

- proudy tiskové rutiny `$07F1` (mazání dvou spodních řádků), `$07F8` (rám
  a texty), `$4A9E` (mazání řádků jmen), `$4AAE` (`NOTHING`) a znaky, které
  tisknou – ★ znakové sady jsou i ve skrytých částech videopaměti
- `$3934`: dvě postavy (bod, řádek, sprite), `$3993`: čtyři lebky životů
- `$2BD4`: hladina v okně – 16 řádků po 32 B, kreslí se levých 16 B každého
- `$5987`: jména 20 předmětů, i s kódem `$FC n` (dvě jména podle příznaku)
- `$48DB`: tabulka slov, přes kterou `$FC` a seznamy místností čtou příznaky
- `$2B5E`: tabulka znakových sad kódu `$FB`

Tabulky se berou celé; proudy a **znaky, které se opravdu tisknou**, jsou
to, co originál četl (`build/cpc/panel/reads.json`). Sprity a tabulka řádků
jsou v `sprites.json`.
"""
import argparse, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402
import dumpsprites, tracepanel                                    # noqa: E402

L = S.L
WHOLE = [
    (0x2B5E, 0x2BD4, 'tabulka znakových sad kódu $FB'),
    (0x3934, 0x393A, 'dvě postavy panelu: bod, řádek, sprite'),
    (0x3993, 0x399B, 'čtyři lebky životů: bod, řádek'),
    (0x48DB, 0x4923, 'tabulka slov $04EA: adresy příznaků'),
    (0x4A9E, 0x4AA5, 'proud mazání řádků jmen'),
    (0x4AAE, 0x4AB6, 'NOTHING pro obě kapsy'),
    (0x5987, 0x5AB6, 'jména 20 předmětů'),
]
# stav hry, který si start zapíše sám – ne data
STATE = [(0x0000, 0x0100), (0x2E77, 0x2E9F)]


def inside(a, parts):
    return any(lo <= a < hi for lo, hi, *_ in parts)


def parts():
    reads = set(json.load(open(os.path.join(L.BUILD, 'panel', 'reads.json'))))
    sprites = dumpsprites.parts()
    reads = {a for a in reads if not inside(a, sprites) and not inside(a, STATE)
             and not dumpsprites.AREA[0] <= a < dumpsprites.AREA[1]}
    names = tracepanel.names()
    if (names[0][0], names[-1][1]) != WHOLE[-1][:2]:
        raise SystemExit('jména předmětů nejsou $%04X–$%04X' % (WHOLE[-1][0], WHOLE[-1][1] - 1))
    missing = [(lo, hi) for lo, hi, _ in WHOLE if not any(lo <= a < hi for a in reads)]
    if missing:
        raise SystemExit('panel nečetl tabulku $%04X' % missing[0][0])
    out = list(WHOLE)
    for lo, hi in S.segments({a for a in reads if not inside(a, WHOLE)}):
        out.append((lo, hi, 'znaková sada ve skryté části videopaměti' if lo >= S.SCREEN
                    else 'proudy panelu, hladina a znaky, které tisknou'))
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--dir', default=L.DATA)
    args = ap.parse_args()
    S.data_file(os.path.join(args.dir, 'panel.json'),
                'Three Weeks in Paradise (CPC): panel – proudy, hladina, jména předmětů '
                '(tools/cpc/dumppanel.py)',
                parts(),
                {'names': WHOLE[-1][0], 'objects': tracepanel.OBJECTS, 'words': 0x48DB})


if __name__ == '__main__':
    main()
