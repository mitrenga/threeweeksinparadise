#!/usr/bin/env python3
"""Kresba spritů originálu v simulátoru → `build/sprites/sprites.json`.

    ./tools/tracesprites.py

Každá kreslicí rutina se volá sama nad obrazem paměti (`tools/simlib.py`);
buffer obrazu `$5B00`, buffery atributů `$F700` / `$F900` i videopaměť jsou
plné vzorku (maska i OR musí být vidět). Poloha, sada a seznam mazání se
nastaví zápisem do dat (`pokes`), kód se nezáplatuje:

- `$E3FD` (16 × 16 s maskou – předměty): všech 24 spritů sady `$9CBD`
- `$E1D3` (16 × 16 OR), `$E25B` (24 × 32 s maskou), `$E34E` (24 × 32 OR):
  nad daty, která M2 má (sada `$9CBD` po 32 B, tabulka Wallyho `$E71C` po
  192 a po 96 B) – rutině je jedno, co kreslí; jejich vlastní sady přijdou
  s M3–M5
- `$E269` (Wally): všech 18 fází tabulky `$E71C`
- `$A624` (16 × 16 XOR rovnou do videopaměti – panel)
- po každém spritu **mazání `$E17E`**, a tři sprity přes sebe a mazání
- `$E0FE` (zrcadlení Wallyho): tam a zpět, se směrem `$F6B0` 0, 1, `$FF`
- `$C217` (barva Wallyho), `$A451` (barvy předmětu do obou stránek
  atributů), `$E500` (obraz předmětu pro panel)

Všech osm posunů v bajtu na dvou řádcích a okraje (pravý okraj přetéká do
dalšího řádku bufferu). Zaznamená se všechno, co rutina zapsala.

★ Polohy zůstávají v bufferu: sprite 24 × 32 s pravým bajtem za koncem
řádku počítá adresu osmibitově (`DEC L`) a na hranici stránky vyjede
z bufferu do tabulek za ním, barva pod řádkem 15 píše za buffery atributů –
tam originál přepisuje vlastní data a hra tam nekreslí.
"""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402

OUT = os.path.join(S.L.BUILD, 'sprites')
FILLS = [(0x4000, 0x5B00), (0x5B00, 0x6B00), (0xF700, 0xFB00)]
SET, LIST, COUNT = 0xE409, 0xB94F, 0xF6C7
OBJECTS, WALLY = 0x9CBD, 0xE71C
ERASE = 0xE17E


def pattern(a):
    return (a * 37 + 11 + (a >> 8)) & 0xFF


def word(a, v):
    return [[a, v & 255], [a + 1, v >> 8]]


PCS = set()


def run(pokes, steps):
    """Jeden případ: vzorek, zápisy nástroje, pak volání po sobě."""
    sim, mem = S.machine()
    for lo, hi in FILLS:
        for a in range(lo, hi):
            mem.poke(a, pattern(a))
    for a, v in pokes:
        mem.poke(a, v)
    out = []
    for routine, a in steps:
        mem.recent.clear()
        before = mem.screen()
        S.call(sim, mem, routine, {'A': a} if a is not None else None)
        after = mem.screen()
        out.append({'routine': '%04X' % routine, 'a': a,
                    'screen': [[i, after[i]] for i in range(6912) if after[i] != before[i]],
                    'writes': [[x, v] for x, v in S.game_writes(mem).items()]})
    PCS.update(mem.pcs)
    return {'pokes': pokes, 'steps': out}


def main():
    os.makedirs(OUT, exist_ok=True)
    cases = []
    listed = word(LIST, 0xFB00) + [[COUNT, 0]]
    shifts = lambda rows: [(x, y) for y in rows for x in range(40, 48)]

    def at_f6f7(x, y):
        return [[0xF6F7, x], [0xF6F8, y], [0xF6F9, 0]]

    def at_f6b4(x, y):
        return [[0xF6B4, x], [0xF6B5, y]]

    # 16 × 16 do bufferu
    for routine, size, count in ((0xE3FD, 64, 24), (0xE1D3, 32, 48)):
        for a in range(count):
            places = shifts((0, 77))
            if a % 4 == 0:
                places += [(0, 0), (239, 100), (240, 100), (255, 50), (43, 112)]
            for x, y in places:
                cases.append(run(word(SET, OBJECTS) + listed + at_f6f7(x, y),
                                 [(routine, a), (ERASE, None)]))
    # 24 × 32 do bufferu
    for routine, count in ((0xE25B, 18), (0xE34E, 36)):
        for a in range(count):
            places = shifts((0, 61))
            if a % 4 == 0:
                places += [(0, 0), (231, 90), (224, 90), (255, 40), (44, 96)]
            for x, y in places:
                cases.append(run(word(SET, WALLY) + listed + at_f6b4(x, y),
                                 [(routine, a), (ERASE, None)]))
    # Wally
    for phase in range(18):
        for x, y in shifts((88,)) + [(0, 0), (231, 96)]:
            cases.append(run(listed + [[0xF6AB, x], [0xF6AC, y], [0xF6B6, phase]],
                             [(0xE269, None), (ERASE, None)]))
    # tři přes sebe a mazání
    for x in range(40, 48):
        pokes = (word(SET, OBJECTS) + listed + at_f6f7(x + 5, 92)
                 + [[0xF6AB, x], [0xF6AC, 88], [0xF6B6, 3]])
        cases.append(run(pokes, [(0xE3FD, 5), (0xE269, None), (0xE1D3, 9), (0xE3FD, 7), (ERASE, None)]))
    # 16 × 16 do videopaměti
    for a in range(48):
        places = shifts((0, 77, 130))
        if a % 4 == 0:
            places += [(0, 0), (240, 100), (255, 3), (100, 176)]
        for x, y in places:
            cases.append(run(word(SET, OBJECTS) + at_f6f7(x, y), [(0xA624, a)]))
    # zrcadlení Wallyho
    for direction in (0, 1, 0xFF):
        cases.append(run([[0xF6B0, direction]], [(0xE0FE, 1), (0xE0FE, 0), (0xE0FE, 1)]))
    # barva Wallyho
    for off, hidden in ((0, 0), (1, 0), (0, 1)):
        for x, y in shifts((0, 5, 77, 91)) + [(0, 0), (232, 3), (235, 88), (255, 90)]:
            cases.append(run([[0xF6AB, x], [0xF6AC, y], [0xF6CF, off], [0xF6D9, hidden]],
                             [(0xC217, None)]))
    # barvy předmětu, obraz předmětu
    for a in range(20):
        for page in (0x58, 0xF9):
            places = [(0, 8), (44, 5), (248, 0x68), (131, 0x70), (255, 0x58)]
            if page == 0x58:
                # panel: nesené předměty
                places += [(0, 0x88), (0, 0x98), (131, 0xA8)]
            for x, y in places:
                cases.append(run([[0xA46E, page]] + at_f6f7(x, y), [(0xA451, a)]))
    for a in range(24):
        cases.append(run([], [(0xE500, a)]))
    json.dump({'fills': FILLS, 'cases': cases}, open(os.path.join(OUT, 'sprites.json'), 'w'))
    json.dump(sorted(PCS), open(os.path.join(OUT, 'pcs.json'), 'w'))
    steps = sum(len(c['steps']) for c in cases)
    print('%d pripadu, %d volani -> build/sprites/sprites.json' % (len(cases), steps))


if __name__ == '__main__':
    main()
