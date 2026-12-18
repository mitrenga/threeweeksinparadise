#!/usr/bin/env python3
"""Kresba spritů originálu CPC v simulátoru → `build/cpc/sprites/sprites.json`.

    ./tools/cpc/tracesprites.py

Každá kreslicí rutina se volá sama nad stavem stroje po nahrání kazety
(`tools/cpc/simlib.py`); buffer herní plochy `$A000`–`$BFFF` i viditelná
videopaměť jsou plné vzorku (průhledné body musí být vidět). Poloha, sada
a seznamy se nastaví zápisem do dat (`pokes`), kód se nezáplatuje:

- `$6021` (16 řádků do bufferu – předměty): všech 20 spritů sady `$7172`
- `$603F` (32 řádků do bufferu) a `$628A` (32 řádků zrcadlově – kreslí
  zprava doleva): všech 20 fází Wallyho ze sady `$934B`
- `$62A8` (16 řádků zrcadlově): nad sadou předmětů – rutině je jedno, co
  kreslí; její vlastní sady přijdou s CPC-M4
- `$5880` a po něm `$628A`: Wally otočený, jak ho kreslí hra
- `$58CE` (Wally): všechny fáze, oba směry (`$2E79`), i schovaný (`$0079`)
- po každém spritu **špinavé obdélníky na obrazovku** (`$6DC7` → `$6E0C`)
  a **mazání z bufferu** (`$6D09`); tři sprity přes sebe
- `$63A7` (16 řádků rovnou do videopaměti – panel): sada panelu `$7106`
  (5 spritů) a sada předmětů, i přes hranici znakového řádku
- `$5880` (zrcadlení Wallyho – prohodí body v bajtech 14 spritů): tam
  a zpět, se směrem `$0045` 0, 1, `$FF`; start `$3BF0` s Wallym zrcadlově
- `$31BD` (osm řádků bufferu s vyměněnými pery na obrazovku): `($0094)`
  od `$09` do `$81`
- **fronta tisků do bufferu**: `$5E90` (tabulka → `$6DAB`) a `$6DCD` nad
  prvky místností
- **fronta tisků na obrazovku i do bufferu**: `$326C` a `$3285`
- `$3211` (zpoždění; nuluje počet spritů `$6EFC`), `$5ED3` (mazání)

★ Sprite je **proud běhů**: posun, pak na řádek počet bajtů, bajty a skok
(bit 0 = konec řádku); krajní bajt běhu s průhledným bodem se míchá
s pozadím. Poloha je v bajtech (bod / 4) – dva body v bajtu se neposouvají.

★ Polohy zůstávají v bufferu: sprite pod řádkem 127 píše do videopaměti
a špinavý obdélník řádku 0 čte tabulku řádků před jejím začátkem – tam hra
nekreslí.
"""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402
import tracerooms                                                 # noqa: E402

OUT = os.path.join(S.L.BUILD, 'sprites')
X, Y, SET = 0x0090, 0x0091, 0x58CC
WALLY, PHASE, MIRRORED, HIDDEN, FACING = 0x0040, 0x004B, 0x2E79, 0x0079, 0x0045
PANEL_SET, OBJECT_SET, WALLY_SET = 0x7106, 0x7172, 0x934B
PANEL_SPRITES, OBJECTS, PHASES = 5, 20, 20
SHOW, ERASE = 0x6DC7, 0x6D09
PIECES = 0x10D8
TABLE = 0xBF80          # tabulka pro `$5E90`: v bufferu, kam prvky netisknou
PCS = set()
MEM = S.L.memory_image()
BASE = None


def pattern(a):
    return (a * 37 + 11 + (a >> 8)) & 0xFF


def filled():
    """Adresy, které nástroj plní vzorkem: buffer a viditelná videopaměť."""
    return [a for a in range(S.BUFFER[0], 0x10000) if not S.hidden(a)]


FILLED = filled()


def word(a, v):
    return [[a, v & 255], [a + 1, v >> 8]]


def run(pokes, steps):
    """Jeden případ: vzorek, zápisy nástroje, pak volání po sobě.
    Krok = (rutina, registry)."""
    global BASE
    m = S.machine('start')
    if BASE is None:
        for a in FILLED:
            m.poke(a, pattern(a))
        BASE = m.state()
    else:
        m.restore(BASE)
    for a, v in pokes:
        m.poke(a, v)
    out = []
    for routine, regs in steps:
        m.mem.recent.clear()
        before = m.video()
        S.call(m, routine, regs=regs)
        after = m.video()
        out.append({'routine': '%04X' % routine, 'regs': regs or {},
                    'screen': [[i, after[i]] for i in range(0x4000) if after[i] != before[i]],
                    'writes': [[x, v] for x, v in S.game_writes(m).items()]})
    PCS.update(m.pcs)
    READS.update(S.game_reads(m))
    return {'pokes': pokes, 'steps': out}


READS = set()


def at(x, y):
    return [[X, x], [Y, y]]


def items(room, count):
    """Prvních `count` položek seznamu místnosti: (sloupec, řádek, proud)."""
    p, out = tracerooms.list_address(room), []
    while MEM[p] != 0xFF and len(out) < count:
        if MEM[p] != 0xFE:
            w = PIECES + 2 * MEM[p + 2]
            out.append((MEM[p], MEM[p + 1], MEM[w] | MEM[w + 1] << 8))
        p += 3
    return out


def main():
    os.makedirs(OUT, exist_ok=True)
    cases = []
    xs = (40, 44, 100, 101, 102, 103)

    # 16 řádků do bufferu: předměty, a zrcadlově
    for routine in (0x6021, 0x62A8):
        for a in range(OBJECTS):
            places = [(x, y) for y in (8, 61) for x in xs]
            if a % 4 == 0:
                places += [(0, 1), (4, 100), (248, 100), (252, 50), (172, 111), (16, 2)]
            for x, y in places:
                cases.append(run(word(SET, OBJECT_SET) + at(x, y),
                                 [(routine, {'A': a}), (SHOW, None), (ERASE, None)]))
    # 32 řádků do bufferu: Wally, a zrcadlově
    for routine in (0x603F, 0x628A):
        for a in range(PHASES):
            places = [(x, y) for y in (8, 61) for x in xs]
            if a % 4 == 0:
                places += [(0, 1), (4, 90), (236, 90), (252, 40), (176, 95), (16, 2)]
            for x, y in places:
                cases.append(run(word(SET, WALLY_SET) + at(x, y),
                                 [(routine, {'A': a}), (SHOW, None), (ERASE, None)]))
    # Wally otočený: zrcadlová kresba nad daty s prohozenými body
    for a in range(PHASES):
        for x, y in [(x, 61) for x in xs[:3]] + [(0, 1), (236, 90)]:
            cases.append(run(word(SET, WALLY_SET) + at(x, y) + [[FACING, 0]],
                             [(0x5880, None), (0x628A, {'A': a}), (SHOW, None), (ERASE, None)]))
    # Wally
    for phase in range(PHASES):
        for mirrored in (1, 0):
            for hidden in ((0, 1) if phase % 5 == 0 else (0,)):
                for x, y in [(x, 88) for x in xs[:4]] + [(4, 1), (232, 95)]:
                    cases.append(run(word(WALLY, x | y << 8) + [[PHASE, phase], [MIRRORED, mirrored], [HIDDEN, hidden]],
                                     [(0x58CE, None), (SHOW, None), (ERASE, None)]))
    # tři přes sebe, obdélníky a mazání
    for x in xs:
        pokes = word(SET, OBJECT_SET) + at(x + 20, 92) + word(WALLY, x | 88 << 8) + [[PHASE, 3], [HIDDEN, 0]]
        cases.append(run(pokes, [(0x6021, {'A': 5}), (0x58CE, None), (0x62A8, {'A': 9}),
                                 (0x6021, {'A': 7}), (SHOW, None), (ERASE, None)]))
    # 16 řádků do videopaměti
    for base, count in ((PANEL_SET, PANEL_SPRITES), (OBJECT_SET, OBJECTS)):
        for a in range(count):
            places = [(x, y) for y in (0, 77, 130, 136) for x in xs]
            if a % 4 == 0:
                places += [(0, 0), (240, 100), (252, 3), (100, 176), (8, 173)]
            for x, y in places:
                cases.append(run(word(SET, base) + at(x, y), [(0x63A7, {'A': a})]))
    # zrcadlení Wallyho; start hry s Wallym zrcadlově
    for facing in (0, 1, 0xFF):
        cases.append(run([[FACING, facing]], [(0x5880, None), (0x5880, None), (0x5880, None)]))
    cases.append(run([[MIRRORED, 0]], [(0x3BF0, None)]))
    cases.append(run([], [(0x3BF0, None)]))
    # osm řádků bufferu s vyměněnými pery
    for a in [0, 9, 0x0A] + list(range(0x11, 0x82, 8)) + [0x40, 0x7F]:
        cases.append(run([[0x0094, a]], [(0x31BD, None)]))
    # fronta tisků do bufferu
    for room in range(tracerooms.ROOMS):
        for count in ((1, 8) if room % 3 == 0 else (5,)):
            entries = items(room, count)
            pokes = [[0x6DAA, 0]]
            for k, (col, row, stream) in enumerate(entries):
                pokes += [[TABLE + 4 * k, col], [TABLE + 4 * k + 1, row]] + word(TABLE + 4 * k + 2, stream)
            cases.append(run(pokes, [(0x5E90, {'HL': TABLE, 'B': len(entries), 'C': 0x0F}), (0x6DCD, None)]))
    cases.append(run([[0x6DAA, 0]], [(0x6DCD, None)]))
    # fronta tisků na obrazovku i do bufferu
    for room in range(tracerooms.ROOMS):
        entries = items(room, 1 + room % 6)
        steps = [(0x326C, {'C': 1 + (room + k) % 15, 'E': col, 'D': row, 'HL': stream})
                 for k, (col, row, stream) in enumerate(entries)]
        cases.append(run(word(0x3236, 0x3238), steps + [(0x3285, None), (0x3285, None)]))
    # kód `$F9` tiskové rutiny (šikmo vzhůru) – prvky místností ho nemají:
    # umělý proud v bufferu, sada 4 a znaky panelu
    for char, count, pen in ((0x12, 3, 5), (0x15, 1, 12)):
        stream = [0xFB, 0x04, 0xF9, count, char, 0x12, 0xFF]
        cases.append(run(word(0x3236, 0x3238) + [[TABLE + k, b] for k, b in enumerate(stream)],
                         [(0x326C, {'C': pen, 'E': 7, 'D': 9, 'HL': TABLE}), (0x3285, None)]))
    # zpoždění, mazání
    for count in (0, 5, 11, 12, 20):
        cases.append(run([[0x6EFC, count]], [(0x3211, None)]))
    cases.append(run([], [(0x5ED3, None)]))
    json.dump({'buffer': list(S.BUFFER), 'cases': cases}, open(os.path.join(OUT, 'sprites.json'), 'w'))
    json.dump(sorted(PCS), open(os.path.join(OUT, 'pcs.json'), 'w'))
    json.dump(sorted(READS), open(os.path.join(OUT, 'reads.json'), 'w'))
    steps = sum(len(c['steps']) for c in cases)
    print('%d případů, %d volání -> build/cpc/sprites/sprites.json, %d čtených adres'
          % (len(cases), steps, len(READS)))


if __name__ == '__main__':
    main()
