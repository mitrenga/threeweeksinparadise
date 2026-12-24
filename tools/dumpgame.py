#!/usr/bin/env python3
"""Data hlavní smyčky z programu → `data/zx/game.json`.

    ./tools/tracephysics.py && ./tools/dumpgame.py [--dir data/zx]

Co hlavní smyčka `$BBBA` potřebuje navíc k místnostem, spritům a panelu
(`rooms.json`, `sprites.json`, `panel.json`):

- `$C60C`: dvě šablony pravidel a **skripty 31 místností** (`$C620`)
- `$D7CC`: tabulka, který seznam plošin místnost má, a seznamy `$D7ED`
  (řádek nohou, od bodu, po bod)
- `$BD28`: řádek podlahy místnosti, na který Wally při ztrátě života padá
- `$C46B`: 12 kroků skoku (body do strany, řádky, fáze)
- `$A41F`: adresy 14 řádků obrazovky běžícího textu
- `$D2A7`: devět běžících textů s délkami a 15 mezer na konec
- `$DF08`: místnosti poutníka
- `$F518`: noty hudby ve hře
- `$B930`: proměnné hry – výchozí hodnoty těch, které start `$C579`
  nenastavuje (fáze šplhání, krok poutníka …)
- sprity: šíp `$AA10`, poutník `$AF70`, duch `$B5B0`, hvězdy `$B730`,
  kresby panelu `$B850`
- proudy, které tisknou akce skriptů, a znaky, které se z nich tisknou

Od M4 navíc tabulky rutin místností (zvířata: seznamy, meze, fáze;
`WHOLE_RULES`) a texty konce hry.

Tabulky se berou celé, průchodem dat; zbytek je to, co originál při
záznamech `tracephysics.py`, `tracerules.py` a `traceentities.py` četl dřív,
než to zapsal (`build/physics/reads.json`, `build/rules/reads.json`,
`build/entities/reads.json`) a co není
v ostatních souborech. Žádný úsek
nezasahuje do instrukcí (`simlib.data_file`).
"""
import argparse, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402

WHOLE = [
    (0xA41F, 0xA43D, 'scrollTextRows'),     # adresy řádků obrazovky běžícího textu
    (0xB930, 0xB959, 'gameVariables'),      # proměnné hry: výchozí hodnoty
    (0xBD28, 0xBD49, 'roomFloors'),         # řádek podlahy místnosti (ztráta života)
    (0xC46B, 0xC48F, 'jumpSteps'),          # 12 kroků skoku: body, řádky, fáze
    (0xC60C, 0xC977, 'roomScripts'),        # šablony pravidel a skripty 31 místností
    (0xD2A7, 0xD39D, 'scrollTexts'),        # běžící texty
    (0xD7CC, 0xD821, 'roomPlatforms'),      # plošiny místností
    (0xDF08, 0xDF0D, 'wandererRooms'),      # místnosti poutníka
    (0xF518, 0xF6A6, 'gameTune'),           # noty hudby ve hře
]
# M4: tabulky rutin místností a konce hry (★ data mezi kódem; část je stav –
# polohy a ukazatele fází zvířat, které hra přepisuje)
WHOLE_RULES = [
    (0xBB20, 0xBB90, 'endTexts'),               # texty konce hry
    (0xBC3D, 0xBC6E, 'finaleText'),             # CONGRATULATIONS! a sprite závěru
    (0xCF3A, 0xCF42, 'room1Stream'),            # proud místnosti 1
    (0xD1A0, 0xD1C0, 'room5Streams'),           # tabulka proudů místnosti 5
    (0xD21E, 0xD22E, 'room29Streams'),          # tabulka proudů místnosti 29
    (0xD8E9, 0xD907, 'room12Animals'),          # zvířata místnosti 12
    (0xD92E, 0xD94C, 'shaftAnimals'),           # zvířata šachty
    (0xD9D3, 0xD9F6, 'animalsAndPhases'),       # zvířata místností 0, 3, 15 a 23, fáze
    (0xDA74, 0xDA81, 'room30FigurePhases'),     # fáze postavy místnosti 30
    (0xDAB7, 0xDAC4, 'room16Phases'),           # fáze místnosti 16
    (0xDAEB, 0xDAF6, 'room3AnimalPhases'),      # fáze zvířat místnosti 3
    (0xDB9B, 0xDBA5, 'room23Bounds'),           # meze a seznam místnosti 23
    (0xDBD3, 0xDBF1, 'room18Animals'),          # zvířata místnosti 18
    (0xDC1E, 0xDC20, 'room13AnimalPlace'),      # poloha zvířete místností 13 a 28
    (0xDC3D, 0xDC65, 'room24FallingThings'),    # padající věci místnosti 24
    (0xDCC9, 0xDCD8, 'room1AnimalPhases'),      # fáze zvířete místnosti 1
    (0xDCFA, 0xDD05, 'room26AnimalPhases'),     # fáze zvířete místnosti 26
    (0xDD7B, 0xDD84, 'room17AnimalPhases'),     # fáze zvířete místnosti 17
    (0xDDC8, 0xDDCA, 'room17Sprite'),           # sprite místnosti 17
    (0xDDED, 0xDDEF, 'room6AnimalPlace'),       # poloha zvířete místnosti 6
    (0xDE4B, 0xDE54, 'sharedAnimalPhases'),     # fáze zvířete místností 1, 29 a 30
    (0xE083, 0xE093, 'room2Things'),            # čtyři věci místnosti 2
]
OTHERS = ('rooms.json', 'sprites.json', 'panel.json')
# stav, který si hra zapíše sama, než ho čte (zápisy nástroje se nepočítají)
STATE = [(0xF6A6, 0xF700), (0xFF3E, 0xFFCE), (0x5B00, 0x6B00), (0xF700, 0xFF00)]


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--partial', action='store_true', help='záznamy nejsou všechny: nečtená tabulka nevadí')
    ap.add_argument('--dir', default=os.path.join(S.L.ROOT, 'data', 'zx'))
    args = ap.parse_args()
    reads = set(json.load(open(os.path.join(S.L.BUILD, 'physics', 'reads.json'))))
    whole = list(WHOLE)
    rules = os.path.join(S.L.BUILD, 'rules', 'reads.json')
    if os.path.exists(rules):
        # M4: celé partie se zvířaty (`tools/tracerules.py`)
        reads |= set(json.load(open(rules)))
        whole += WHOLE_RULES
    entities = os.path.join(S.L.BUILD, 'entities', 'reads.json')
    if os.path.exists(entities):
        # M5: zvířata po druzích a místa mimo dosah běžné hry (`tools/traceentities.py`)
        reads |= set(json.load(open(entities)))
    have = set()
    for name in OTHERS:
        for seg in json.load(open(os.path.join(args.dir, name)))['segments']:
            have.update(range(*S.MEMORY.range(seg)))
    inside = lambda a, parts: any(lo <= a < hi for lo, hi, *_ in parts)
    missing = [(lo, hi) for lo, hi, _ in whole if not any(lo <= a < hi for a in reads)]
    if missing and '--partial' not in sys.argv:
        raise SystemExit('hra necetla tabulku $%04X' % missing[0][0])
    rest = {a for a in reads - have if not inside(a, whole) and not inside(a, STATE)}
    parts = [(lo, hi, what) for lo, hi, what in whole]
    for lo, hi in S.segments(rest):
        parts.append((lo, hi, 'gameData'))              # sprity a proudy hry
    S.data_file(os.path.join(args.dir, 'game.json'), parts)


if __name__ == '__main__':
    main()
