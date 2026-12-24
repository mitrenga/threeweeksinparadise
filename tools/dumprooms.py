#!/usr/bin/env python3
"""Místnosti z programu → `data/zx/rooms.json`.

    ./tools/tracerooms.py && ./tools/tracepanel.py && ./tools/dumprooms.py [--dir data/zx]

Co stavba místnosti `$D53F` potřebuje (`sources/docs/disasm_notes.md` §5):

- `$C977`: 31 seznamů místností, každý končí `$FF`; seznam = trojice
  (sloupec, řádek, prvek) a podmínky `$FE n v`. Místnosti 9–11 staví
  seznam 8, místnost 21 seznam 2 (`$D577`)
- `$7C87`: ukazatele na prvky – proudy tiskové rutiny `$A4E9`, tištěné do
  bufferu znakem `$E13A`
- znakové sady, na které proudy přepínají kódem `$FB`
- `$D170`: barva místnosti, 31 bajtů
- `$E526`: 20 předmětů – bod, řádek, místnost (bit 7 příznak); start hry
  z nich staví tabulku `$FF7E`
- `$E69A`, `$E6D8`: tabulky rutin místností (31 + 31 slov). ★ Rutiny samy
  jsou kód M4 / M5; převod M2 je nevolá
- **stav v operandech instrukcí** (`operands`): vektor znaku `$6C01`,
  znaková sada `$E15D` – výchozí hodnoty z programu
- `$B932`: příznak zrcadlení Wallyho, na kazetě 1

Tabulky a seznamy se berou celé, průchodem dat. Proudy prvků a **znaky,
které se z každé sady opravdu tisknou**, jsou to, co originál při stavbě
všech 31 místností (ve všech variantách příznaků a při přechodech) četl –
`build/rooms/reads.json`; průchod seznamů tu kontroluje, že v přečteném nic
nechybí. Sprity a tabulka řádků jsou v `sprites.json`, panel v `panel.json`.
"""
import argparse, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402
import dumpsprites, dumppanel, tracerooms                         # noqa: E402

LISTS, ROOMS, PIECES, COLOURS, OBJECTS = 0xC977, 31, 0x7C87, 0xD170, 0xE526
ROUTINES_AFTER, ROUTINES_BEFORE, MIRRORED = 0xE69A, 0xE6D8, 0xB932
# stav v operandech instrukcí: vektor znaku a znaková sada
OPERANDS = [('charRoutineLow', 0x6C01), ('charRoutineHigh', 0x6C02), ('charsetLow', 0xE15D), ('charsetHigh', 0xE15E)]
# stav hry, který si start zapíše sám
STATE = [(0xB933, 0xB959), (0xF6A6, 0xF700), (0xFF3E, 0xFFCE), (0xB930, 0xB932)]


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--dir', default=os.path.join(S.L.ROOT, 'data', 'zx'))
    args = ap.parse_args()
    M = S.L.memory_image()
    word = lambda a: M[a] | M[a + 1] << 8
    panel = set(json.load(open(os.path.join(S.L.BUILD, 'panel', 'reads.json'))))
    reads = set(json.load(open(os.path.join(S.L.BUILD, 'rooms', 'reads.json'))))
    inside = dumppanel.elsewhere
    reads = {a for a in reads - panel
             if not inside(a, dumpsprites.PARTS) and not inside(a, STATE)
             and not inside(a, dumppanel.WHOLE)}

    # průchod seznamů: co musí být přečtené
    rooms, used, flags, p = [], set(), {}, LISTS
    lists = []
    for index in range(ROOMS):
        start, items, conds = p, 0, []
        while M[p] != 0xFF:
            if M[p] == 0xFE:
                address = word(dumppanel.WHOLE[4][0] + 2 * M[p + 1])
                conds.append([address, M[p + 2]])
                flags.setdefault(address, []).append(index)
            else:
                used.add(M[p + 2])
                items += 1
            p += 3
        p += 1
        lists.append({'list': start, 'items': items, 'conditions': conds})
    lists_end = p
    for room in range(ROOMS):
        entry = dict(lists[tracerooms.list_of(room)])
        entry.update({'room': room, 'colour': M[COLOURS + room],
                      'before': word(ROUTINES_BEFORE + 2 * room),
                      'after': word(ROUTINES_AFTER + 2 * room)})
        rooms.append(entry)
    built = {tracerooms.list_of(room) for room in range(ROOMS)}
    need = set()
    for index in built:
        q = lists[index]['list']
        while M[q] != 0xFF:
            if M[q] != 0xFE:
                need.update((PIECES + 2 * M[q + 2], PIECES + 2 * M[q + 2] + 1))
            q += 3
    whole = [(LISTS, lists_end, 'roomLists'),                                   # seznamy 31 místností
             (PIECES, PIECES + 2 * (max(used) + 1), 'roomPieces'),              # ukazatele na prvky místností
             (COLOURS, COLOURS + ROOMS, 'roomColours'),                         # barva místnosti
             (OBJECTS, OBJECTS + 60, 'objectPlaces'),                           # 20 předmětů: bod, řádek, místnost
             (ROUTINES_AFTER, ROUTINES_AFTER + 2 * ROOMS, 'roomRoutinesAfter'),     # rutiny místností po Wallym
             (ROUTINES_BEFORE, ROUTINES_BEFORE + 2 * ROOMS, 'roomRoutinesBefore'),  # rutiny místností před Wallym
             (MIRRORED, MIRRORED + 1, 'wallyMirrored')]                         # Wally je na kazetě zrcadlově
    missing = need - reads
    if missing:
        raise SystemExit('stavba necetla %d bajtu ukazatelu na prvky, napr. $%04X'
                         % (len(missing), min(missing)))
    parts = list(whole)
    for lo, hi in S.segments({a for a in reads if not inside(a, whole)}):
        parts.append((lo, hi, 'roomStreams'))           # proudy prvků a znaky, které tisknou
    S.data_file(os.path.join(args.dir, 'rooms.json'), parts, {'operands': S.values(OPERANDS)})
    unused = sorted(set(range(ROOMS)) - built)
    print('%d mistnosti, %d seznamu se stavi (nestavi se %s), %d prvku, priznaky %s'
          % (ROOMS, len(built), unused, len(used), ['$%04X' % a for a in sorted(flags)]))


if __name__ == '__main__':
    main()
