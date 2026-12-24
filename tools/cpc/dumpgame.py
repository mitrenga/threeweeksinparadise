#!/usr/bin/env python3
"""Data hlavní smyčky z programu CPC → `data/cpc/game.json`.

    ./tools/cpc/tracephysics.py && ./tools/cpc/dumpgame.py [--dir data/cpc]

Co hlavní smyčka `$3087` potřebuje navíc k místnostem, spritům a panelu
(`rooms.json`, `sprites.json`, `panel.json`):

- `$3C68`: dvě šablony pravidel a **skripty 31 místností** (`$3C7C`)
- `$3531`: tabulky rutin podmínek (4) a akcí (19) a proměnné interpretu
- `$4DA0`: tabulka, který seznam plošin místnost má, a seznamy `$4DC1`
  (řádek nohou, od bodu, po bod)
- `$33B3`: řádek podlahy místnosti, na který Wally při ztrátě života padá
- `$3AD3`: 12 kroků skoku (body do strany, řádky, fáze)
- `$5E74`: adresy 14 řádků obrazovky běžícího textu
- `$4945`: devět běžících textů s délkami a 15 mezer na konec
- `$55BD`: místnosti poutníka
- `$2E77`: proměnné hry – výchozí hodnoty těch, které start `$3BF0`
  nenastavuje (fáze šplhání, krok poutníka …)
- přehrávač znělky: stav `$01AC`, periody not `$0332` a tři hlasy `$0394`
- sprity (šíp `$716E`, hvězdy `$70EE`, duch `$70F4`, kresby panelu
  `$7138`), proudy, které tisknou akce skriptů, a znaky, které se z nich
  tisknou
- `variables`: ★ paměť pod programem, kterou hra čte dřív, než ji zapíše
  (časovače zvuku `$0000`–`$0003`) – po nahrání z kazety nula

Od CPC-M4 navíc data rutin místností a konců hry: seznamy zvířat a jejich
meze, posloupnosti fází, tabulky tisků, texty obrazovek konce – **celé**
(`BETWEEN`: všechno, co v těch úsecích kódu není instrukce).

Tabulky se berou celé, průchodem dat; zbytek je to, co originál při
záznamech `tracephysics.py`, `tracerules.py` (a `traceentities.py`) četl
dřív, než to zapsal (`build/cpc/{physics,rules,entities}/reads.json`),
a co není v ostatních souborech. Žádný
úsek nezasahuje do instrukcí (`simlib.data_file`).
"""
import argparse, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402
import tracephysics as T                                          # noqa: E402

WHOLE = [
    (0x2E77, 0x2E9F, 'gameVariables'),      # proměnné hry: výchozí hodnoty
    (0x33B3, 0x33D4, 'roomFloors'),         # řádek podlahy místnosti (ztráta života)
    (0x3531, 0x3562, 'scriptTables'),       # tabulky podmínek a akcí skriptů, proměnné interpretu
    (0x3AD3, 0x3AF7, 'jumpSteps'),          # 12 kroků skoku: body, řádky, fáze
    (0x3C68, 0x3FCD, 'roomScripts'),        # šablony pravidel a skripty 31 místností
    (0x4945, 0x4A3A, 'scrollTexts'),        # běžící texty
    (0x4DA0, 0x4DF5, 'roomPlatforms'),      # plošiny místností
    (0x55BD, 0x55C2, 'wandererRooms'),      # místnosti poutníka
    (0x5E74, 0x5E90, 'scrollTextRows'),     # adresy řádků obrazovky běžícího textu
]
# CPC-M4: seznamy a fáze zvířat, tabulky tisků rutin místností, texty konců –
# data ležící mezi instrukcemi těchhle úseků kódu se berou celá, ne jen co
# záznamy četly
BETWEEN = [(0x2FC3, 0x3035), (0x32DF, 0x32F2), (0x4509, 0x48DB), (0x4EBD, 0x55BD), (0x57DA, 0x5858)]
MORE = ('rules', 'entities')
OTHERS = ('rooms.json', 'sprites.json', 'panel.json')
# proměnné pod programem: stav, ne data (co se čte před zápisem, jde do `variables`)
LOW = (0x0000, 0x0100)
# matice klávesnice: plní ji `$0174`
STATE = [(0x016A, 0x0174)]


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--partial', action='store_true', help='záznamy nejsou všechny: nečtená tabulka nevadí')
    ap.add_argument('--dir', default=S.L.DATA)
    args = ap.parse_args()
    reads = set(json.load(open(os.path.join(S.L.BUILD, 'physics', 'reads.json'))))
    # CPC-M4, CPC-M5: i co četly celé partie s rutinami místností
    for more in MORE:
        path = os.path.join(S.L.BUILD, more, 'reads.json')
        if os.path.exists(path):
            reads |= set(json.load(open(path)))
    # data rutin místností a konců hry celá: mezery mezi instrukcemi
    code = S.code_bytes()
    reads |= {a for lo, hi in BETWEEN for a in range(lo, hi) if a not in code}
    have, low = set(), set()
    for name in OTHERS:
        other = json.load(open(os.path.join(args.dir, name)))
        for seg in other['segments']:
            have.update(range(*S.MEMORY.range(seg)))
        low.update(S.MEMORY.map()[item['key']] for item in other.get('variables', []))
    inside = lambda a, parts: any(lo <= a < hi for lo, hi, *_ in parts)
    missing = [(lo, hi) for lo, hi, _ in WHOLE if not any(lo <= a < hi for a in reads)]
    if missing and not args.partial:
        raise SystemExit('hra nečetla tabulku $%04X' % missing[0][0])
    start = S.machine('start')
    # `$0004` a `$0005` nečte hra, ale návrat volání nástroje (`simlib.RETURN`)
    # ★ časovače zvuku nuluje start programu `$0103` (záznamy začínají až na `$3344`)
    variables = [[a, 0 if a in T.SOUND_TIMERS else start.peek(a)] for a in sorted(reads)
                 if LOW[0] <= a < LOW[1] and a not in low and a not in (S.RETURN - 1, S.RETURN)]
    rest = {a for a in reads - have if not inside(a, WHOLE) and not inside(a, STATE)
            and not LOW[0] <= a < LOW[1]}
    parts = [(lo, hi, what) for lo, hi, what in WHOLE]
    hidden = 0
    for lo, hi in S.segments(rest):
        if lo >= S.SCREEN:
            hidden += hi - lo
            parts.append((lo, hi, 'gameCharset'))           # znaková sada ve skryté části videopaměti
        else:
            parts.append((lo, hi, 'gameData'))              # sprity, proudy a data rutin místností
    S.MEMORY.check([(S.variable_key(a), a) for a, _ in variables])
    S.data_file(os.path.join(args.dir, 'game.json'), parts,
                {'variables': [{'key': S.variable_key(a), 'value': v} for a, v in variables]})
    print('ze skryté videopaměti %d B, pod programem %s'
          % (hidden, ['$%04X=%d' % (a, v) for a, v in variables]))


if __name__ == '__main__':
    main()
