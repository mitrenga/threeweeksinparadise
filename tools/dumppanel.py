#!/usr/bin/env python3
"""Panel z programu → `data/zx/panel.json`.

    ./tools/tracepanel.py && ./tools/dumppanel.py [--dir data/zx]

Co panel `$C2F9` a nesené předměty `$D436` potřebují:

- proudy tiskové rutiny `$7093`, `$70AA` (rám a texty), `$C26A` (okno),
  `$D407` (mazání řádků jmen), `$D41F` (`NOTHING.`) a znaky, které tisknou
- `$C2F3`: dvě postavy (bod, řádek, sprite), `$C35F`: čtyři obličeje
- `$AA90`: hladina v okně, 16 řádků po 16 B (kreslí se levých osm)
- `$E562`: jména 20 předmětů, i s kódem `$FC n` (dvě jména podle příznaku)
- `$D23C`: tabulka slov, přes kterou `$FC` a seznamy místností čtou
  příznaky

Tabulky se berou celé; proudy a **znaky, které se opravdu tisknou**, jsou
to, co originál četl (`build/panel/reads.json`). Sprity a tabulka řádků
jsou v `sprites.json`.
"""
import argparse, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402
import dumpsprites                                                # noqa: E402

WHOLE = [
    (0xAA90, 0xAB90, 'panelLevel'),         # hladina v okně panelu: 16 řádků po 16 B
    (0xC2F3, 0xC2F9, 'panelFigures'),       # dvě postavy panelu: bod, řádek, sprite
    (0xC35F, 0xC367, 'lifeFaces'),          # čtyři obličeje životů: bod, řádek
    (0xC26A, 0xC292, 'scrollWindowStream'),  # proud okna s běžícím textem
    (0xD23C, 0xD284, 'wordTable'),          # tabulka slov $6C03: adresy příznaků
    (0xD407, 0xD416, 'nameEraseStream'),    # proud mazání řádků jmen
    (0xD41F, 0xD42D, 'nothingText'),        # NOTHING. pro obě kapsy
    (0xE562, 0xE69A, 'objectNames'),        # jména 20 předmětů
]
# stav hry, který si start zapíše sám, a příznaky – ne data
STATE = [(0xB930, 0xB959), (0xF6A6, 0xF700), (0xFF3E, 0xFFCE), (0xE526, 0xE562), (0x9C6D, 0x9CBD)]


def elsewhere(a, parts):
    return any(lo <= a < hi for lo, hi, *_ in parts)


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--dir', default=os.path.join(S.L.ROOT, 'data', 'zx'))
    args = ap.parse_args()
    reads = set(json.load(open(os.path.join(S.L.BUILD, 'panel', 'reads.json'))))
    reads = {a for a in reads
             if not elsewhere(a, dumpsprites.PARTS) and not elsewhere(a, STATE)}
    missing = [(lo, hi) for lo, hi, _ in WHOLE[:6] if not any(lo <= a < hi for a in reads)]
    if missing:
        raise SystemExit('panel necetl tabulku $%04X' % missing[0][0])
    parts = list(WHOLE)
    for lo, hi in S.segments({a for a in reads if not elsewhere(a, WHOLE)}):
        parts.append((lo, hi, 'panelStreams'))          # proudy panelu a znaky, které tisknou
    S.data_file(os.path.join(args.dir, 'panel.json'), parts)


if __name__ == '__main__':
    main()
